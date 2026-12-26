/* ---------- Warren IA: assistente analista do FlowGraph ----------
   Conceito inspirado em assistentes de análise de plataformas de gráfico,
   mas próprio deste sistema: lê SOMENTE os candles reais já carregados
   (Yahoo, delay ~15 min), o padrão detectado pelo motor da casa e as
   estratégias ativas. Fundamentos vêm do snapshot CVM e manchetes do
   Google Notícias (módulo 22, semáforo); não inventa valuation de
   analista nem probabilidade. Sem ordem real. */
/*WARREN-CORE-START*/
/* Núcleo puro e testável (sem DOM): indicadores, suporte/resistência,
   viés por evidências, cenários, plano geométrico paper e intenções. */
const WarrenCore=(()=>{
  const fin=v=>v!=null&&isFinite(v);
  const last=a=>{for(let i=a.length-1;i>=0;i--)if(fin(a[i]))return a[i];return null;};
  const at=(a,i)=>i>=0&&i<a.length&&fin(a[i])?a[i]:null;
  const f2=v=>fin(v)?v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
  const f1=v=>fin(v)?v.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1}):'—';
  const f0=v=>fin(v)?Math.round(v).toLocaleString('pt-BR'):'—';
  const pct=v=>fin(v)?(v>=0?'+':'')+f2(v)+'%':'—';
  function ema(c,p){const k=2/(p+1),out=new Array(c.length).fill(null);let e=null;
    for(let i=0;i<c.length;i++){if(!fin(c[i]))continue;
      e=e==null?c[i]:c[i]*k+e*(1-k);if(i>=p-1)out[i]=e;}return out;}
  function rsi(c,p){p=p||14;const out=new Array(c.length).fill(null);let g=0,l=0;
    for(let i=1;i<c.length;i++){const d=c[i]-c[i-1];
      if(i<=p){g+=Math.max(d,0)/p;l+=Math.max(-d,0)/p;
        if(i===p)out[i]=l===0?100:100-100/(1+g/l);}
      else{g=(g*(p-1)+Math.max(d,0))/p;l=(l*(p-1)+Math.max(-d,0))/p;
        out[i]=l===0?100:100-100/(1+g/l);}}return out;}
  function macd(c){const e12=ema(c,12),e26=ema(c,26);
    const line=c.map((_,i)=>fin(e12[i])&&fin(e26[i])?e12[i]-e26[i]:null);
    const sig=ema(line.map(v=>fin(v)?v:0),9).map((v,i)=>fin(line[i])?v:null);
    const hist=line.map((v,i)=>fin(v)&&fin(sig[i])?v-sig[i]:null);
    return{line,signal:sig,hist};}
  function atr(bars,p){p=p||14;const out=new Array(bars.length).fill(null);let a=null;
    for(let i=0;i<bars.length;i++){const b=bars[i];
      const tr=i===0?b.h-b.l:Math.max(b.h-b.l,Math.abs(b.h-bars[i-1].c),Math.abs(b.l-bars[i-1].c));
      a=a==null?tr:(a*(p-1)+tr)/p;if(i>=p-1)out[i]=a;}return out;}
  function adx(bars,p){p=p||14;const n=bars.length;
    const plus=new Array(n).fill(null),minus=new Array(n).fill(null),ad=new Array(n).fill(null);
    let trS=0,pS=0,mS=0,adxV=null;
    for(let i=1;i<n;i++){const b=bars[i],q=bars[i-1];
      const up=b.h-q.h,dn=q.l-b.l;
      const pdm=up>dn&&up>0?up:0,mdm=dn>up&&dn>0?dn:0;
      const tr=Math.max(b.h-b.l,Math.abs(b.h-q.c),Math.abs(b.l-q.c));
      if(i<=p){trS+=tr;pS+=pdm;mS+=mdm;}
      else{trS=trS-trS/p+tr;pS=pS-pS/p+pdm;mS=mS-mS/p+mdm;}
      if(i>=p&&trS>0){plus[i]=100*pS/trS;minus[i]=100*mS/trS;
        const dx=(plus[i]+minus[i])>0?100*Math.abs(plus[i]-minus[i])/(plus[i]+minus[i]):0;
        adxV=adxV==null?dx:(adxV*(p-1)+dx)/p;ad[i]=adxV;}}
    return{adx:ad,plus,minus};}
  function obv(bars){const out=new Array(bars.length).fill(0);let s=0;
    for(let i=0;i<bars.length;i++){if(i>0)s+=Math.sign(bars[i].c-bars[i-1].c)*(bars[i].v||0);out[i]=s;}
    return out;}
  function mfi(bars,p){p=p||14;const out=new Array(bars.length).fill(null);
    for(let i=p;i<bars.length;i++){let pos=0,neg=0;
      for(let j=i-p+1;j<=i;j++){const tp=(bars[j].h+bars[j].l+bars[j].c)/3;
        const ptp=(bars[j-1].h+bars[j-1].l+bars[j-1].c)/3;
        const flow=tp*(bars[j].v||0);
        if(tp>ptp)pos+=flow;else if(tp<ptp)neg+=flow;}
      out[i]=neg===0?100:100-100/(1+pos/neg);}return out;}
  function vwap(bars,tf){const out=new Array(bars.length).fill(null);
    if(tf==='1d'||tf==='1wk')return out;
    let pv=0,vv=0,day=null;
    const key=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
    bars.forEach((b,i)=>{const k=key(b.t);
      if(k!==day){day=k;pv=0;vv=0;}
      const tp=(b.h+b.l+b.c)/3;pv+=tp*(b.v||0);vv+=b.v||0;
      out[i]=vv?pv/vv:null;});return out;}
  /* suporte/resistência: pivôs fractais recentes agrupados por
     proximidade (tolerância = 0,35×ATR), ordenados por distância */
  function levels(bars,atrV){
    const n=bars.length,price=n?bars[n-1].c:null;
    if(!n||!fin(price))return{supports:[],resistances:[]};
    const start=Math.max(0,n-160),K=3,tol=Math.max((atrV||price*0.01)*0.35,price*0.0015);
    const raw=[];
    for(let i=start+K;i<n-K;i++){const b=bars[i];let hi=true,lo=true;
      for(let j=i-K;j<=i+K;j++){if(j===i)continue;
        if(bars[j].h>b.h)hi=false;if(bars[j].l<b.l)lo=false;}
      if(hi)raw.push({price:b.h,touches:1,idx:i});
      if(lo)raw.push({price:b.l,touches:1,idx:i});}
    /* extremos recentes também contam como nível */
    const win=bars.slice(start);
    raw.push({price:Math.max(...win.map(b=>b.h)),touches:1,idx:n-1});
    raw.push({price:Math.min(...win.map(b=>b.l)),touches:1,idx:n-1});
    raw.sort((a,b)=>a.price-b.price);
    const clusters=[];
    raw.forEach(r=>{const c=clusters[clusters.length-1];
      if(c&&Math.abs(r.price-c.price)<=tol){
        c.price=(c.price*c.touches+r.price)/(c.touches+1);
        c.touches++;c.idx=Math.max(c.idx,r.idx);}
      else clusters.push({...r});});
    const mk=c=>({price:c.price,touches:c.touches,
      distPct:(c.price/price-1)*100,idx:c.idx});
    return{
      supports:clusters.filter(c=>c.price<price*0.999).map(mk)
        .sort((a,b)=>b.price-a.price).slice(0,3),
      resistances:clusters.filter(c=>c.price>price*1.001).map(mk)
        .sort((a,b)=>a.price-b.price).slice(0,3)};
  }
  /* pivôs fractais confirmados (K=3), base da linha de tendência/canal
     e da perna de Fibonacci: só extremos reais dos candles carregados */
  function pivots(bars,window){
    const n=bars.length,start=Math.max(0,n-(window||160)),K=3,out=[];
    for(let i=start+K;i<n-K;i++){const b=bars[i];let hi=true,lo=true;
      for(let j=i-K;j<=i+K;j++){if(j===i)continue;
        if(bars[j].h>b.h)hi=false;if(bars[j].l<b.l)lo=false;}
      if(hi&&!lo)out.push({i,t:b.t,p:b.h,kind:'H'});
      else if(lo&&!hi)out.push({i,t:b.t,p:b.l,kind:'L'});}
    return out;
  }
  function trendContext(bars,bias,atrV){
    const piv=pivots(bars,170),n=bars.length;
    const pick=(kind,dir)=>{
      const arr=piv.filter(q=>q.kind===kind);
      for(let j=arr.length-1;j>=0;j--)for(let i=j-1;i>=0;i--){
        const a=arr[i],b=arr[j];
        if(b.i-a.i<8)continue;
        if(dir>0&&b.p>a.p+(atrV||0)*0.25)return{a,b};
        if(dir<0&&b.p<a.p-(atrV||0)*0.25)return{a,b};
      }
      return null;
    };
    let dir=bias==='comprador'?1:bias==='vendedor'?-1:0,line=null;
    if(dir>0)line=pick('L',1);
    else if(dir<0)line=pick('H',-1);
    else{ /* neutro: só desenha se houver estrutura clara de um lado */
      const up=pick('L',1),down=pick('H',-1);
      const scoreL=l=>l?Math.abs(l.b.p-l.a.p)/Math.max(1,l.b.i-l.a.i):0;
      if(up||down){line=scoreL(up)>=scoreL(down)?up:down;
        dir=line===up?1:-1;}
    }
    if(!line&&dir!==0){
      /* fallback: extremos reais de trechos (tendência limpa sem pivô
         fractal clássico) — âncoras continuam sendo candles reais */
      const seg=Math.floor(Math.min(150,n)/3),base=n-seg*3;
      const extreme=(from,to,kind)=>{
        let best=from;
        for(let i=from;i<to;i++){
          if(kind==='L'&&bars[i].l<bars[best].l)best=i;
          if(kind==='H'&&bars[i].h>bars[best].h)best=i;}
        return{i:best,t:bars[best].t,p:kind==='L'?bars[best].l:bars[best].h,kind};
      };
      const kind=dir>0?'L':'H';
      const a=extreme(base,base+seg,kind),b=extreme(base+seg*2,n,kind);
      if(b.i-a.i>=8&&(dir>0?b.p>a.p:b.p<a.p))line={a,b};
    }
    if(!line)return null;
    const {a,b}=line;
    const lineAt=i=>a.p+(b.p-a.p)*(i-a.i)/Math.max(1,b.i-a.i);
    /* canal: paralela pela pivô oposta mais recente que respeita a linha */
    const oppKind=dir>0?'H':'L';
    let opp=piv.filter(q=>q.kind===oppKind&&q.i>a.i&&
      (dir>0?q.p>lineAt(q.i):q.p<lineAt(q.i)))
      .sort((x,y)=>Math.abs(y.p-lineAt(y.i))-Math.abs(x.p-lineAt(x.i)))[0]||null;
    if(!opp){ /* extremo real do trecho como borda oposta do canal */
      let best=-1;
      for(let i=a.i+4;i<n;i++){
        const v=dir>0?bars[i].h:bars[i].l;
        if(dir>0?v>lineAt(i):v<lineAt(i)){
          if(best<0||Math.abs(v-lineAt(i))>
             Math.abs((dir>0?bars[best].h:bars[best].l)-lineAt(best)))best=i;
        }
      }
      if(best>=0)opp={i:best,t:bars[best].t,
        p:dir>0?bars[best].h:bars[best].l,kind:oppKind};
    }
    let channelC=null;
    if(opp&&Math.abs(opp.p-lineAt(opp.i))>=(atrV||0)*0.8)
      channelC={t:a.t,p:opp.p+(a.p-lineAt(opp.i)),i:a.i};
    return{dir,a:{t:a.t,p:a.p,i:a.i},b:{t:b.t,p:b.p,i:b.i},
      opp:opp?{t:opp.t,p:opp.p,i:opp.i}:null,channelC,
      projected:lineAt(n-1)};
  }
  function swingContext(bars,bias,atrV){
    const n=bars.length,start=Math.max(0,n-140);
    let hiI=start,loI=start;
    for(let i=start;i<n;i++){
      if(bars[i].h>bars[hiI].h)hiI=i;
      if(bars[i].l<bars[loI].l)loI=i;
    }
    const amp=Math.abs(bars[hiI].h-bars[loI].l);
    if(!(amp>=(atrV||0)*2.2)||Math.abs(hiI-loI)<8)return null;
    const upLeg=loI<hiI;
    const a=upLeg?{i:loI,t:bars[loI].t,p:bars[loI].l}
                 :{i:hiI,t:bars[hiI].t,p:bars[hiI].h};
    const b=upLeg?{i:hiI,t:bars[hiI].t,p:bars[hiI].h}
                 :{i:loI,t:bars[loI].t,p:bars[loI].l};
    /* só usa a perna se ela conversa com o viés (ou viés neutro) */
    if(bias==='comprador'&&!upLeg)return null;
    if(bias==='vendedor'&&upLeg)return null;
    return{dir:upLeg?1:-1,a,b,amp};
  }
  function analyze(bars,opts){
    opts=opts||{};
    const ticker=opts.ticker||'—',tfLabel=opts.tfLabel||opts.tf||'—';
    if(!bars||bars.length<30){
      return{ok:false,ticker,tfLabel,bars:bars?bars.length:0,
        bias:'sem dados',confidence:'—',
        summary:'Sem candles reais suficientes de '+ticker+' neste tempo gráfico '+
          '('+(bars?bars.length:0)+' candle(s)). Nada para analisar sem inventar dado: '+
          'troque o TF, aguarde a importação ou tente atualizar.',
        sections:[],levels:{supports:[],resistances:[]},plan:null,risks:[]};}
    const n=bars.length,lastBar=bars[n-1],price=lastBar.c;
    const closes=bars.map(b=>b.c);
    const e8=ema(closes,8),e21=ema(closes,21),e80=ema(closes,80);
    const r=rsi(closes,14),mc=macd(closes),ax=adx(bars,14),
      atrS=atr(bars,14),ob=obv(bars),mf=mfi(bars,14),vw=vwap(bars,opts.tf);
    const v8=last(e8),v21=last(e21),v80=last(e80);
    const slope21=fin(v21)&&fin(at(e21,n-6))?(v21/at(e21,n-6)-1)*100:null;
    const rsiV=last(r),hist=last(mc.hist),histPrev=at(mc.hist,n-2);
    const adxV=last(ax.adx),diP=last(ax.plus),diM=last(ax.minus);
    const atrV=last(atrS),vwapV=last(vw),mfiV=last(mf);
    const volNow=lastBar.v||0;
    const volBase=bars.slice(-21,-1).map(b=>b.v||0).filter(v=>v>0);
    const volAvg=volBase.length?volBase.reduce((a,b)=>a+b,0)/volBase.length:null;
    const relVol=volAvg?volNow/volAvg:null;
    const obvSlope=fin(ob[n-1])&&fin(ob[n-11])?ob[n-1]-ob[n-11]:null;
    const chg20=fin(closes[n-21])?(price/closes[n-21]-1)*100:null;
    const lv=levels(bars,atrV);
    const sup=lv.supports[0]||null,res=lv.resistances[0]||null;
    const sup2=lv.supports[1]||null,res2=lv.resistances[1]||null;
    const pat=opts.pattern||null;
    /* evidências direcionais: cada uma vota +1/-1/0 com peso */
    const ev=[];
    const vote=(label,dir,w)=>ev.push({label,dir,w:w||1});
    if(fin(v8)&&fin(v21)&&fin(v80)){
      if(v8>v21&&v21>v80)vote('EMAs 8>21>80 alinhadas para cima',1,2);
      else if(v8<v21&&v21<v80)vote('EMAs 8<21<80 alinhadas para baixo',-1,2);
      else vote('EMAs 8/21/80 desalinhadas (sem tendência limpa)',0,1);}
    if(fin(v21))vote(price>v21?'Preço acima da EMA21':'Preço abaixo da EMA21',price>v21?1:-1,1);
    if(fin(slope21)&&Math.abs(slope21)>0.05)
      vote('EMA21 '+(slope21>0?'subindo':'descendo')+' ('+pct(slope21)+' em 5 candles)',slope21>0?1:-1,1);
    if(fin(hist))vote('Histograma MACD '+(hist>0?'positivo':'negativo')+
      (fin(histPrev)&&(hist>histPrev)!==(hist>0)?' e virando':'') ,hist>0?1:-1,1);
    if(fin(rsiV)){
      if(rsiV>=55&&rsiV<72)vote('RSI '+f0(rsiV)+' em zona compradora',1,1);
      else if(rsiV<=45&&rsiV>28)vote('RSI '+f0(rsiV)+' em zona vendedora',-1,1);
      else if(rsiV>=72)vote('RSI '+f0(rsiV)+' sobrecomprado (risco de exaustão)',0,1);
      else if(rsiV<=28)vote('RSI '+f0(rsiV)+' sobrevendido (risco de repique)',0,1);
      else vote('RSI '+f0(rsiV)+' neutro',0,1);}
    if(fin(adxV)&&fin(diP)&&fin(diM)){
      if(adxV>=20)vote('ADX '+f0(adxV)+' com DI'+(diP>diM?'+':'−')+' dominante',diP>diM?1:-1,1);
      else vote('ADX '+f0(adxV)+' baixo (tendência fraca/lateral)',0,1);}
    if(fin(vwapV))vote(price>vwapV?'Preço acima da VWAP do dia':'Preço abaixo da VWAP do dia',price>vwapV?1:-1,1);
    if(fin(obvSlope)&&obvSlope!==0)
      vote('OBV '+(obvSlope>0?'subindo':'descendo')+' em 10 candles',obvSlope>0?1:-1,1);
    if(fin(opts.flowScore))
      vote('Flow.IA score '+f0(opts.flowScore)+'/100'+
        (opts.flowSide===-1?' (lado vendedor)':' (lado comprador)'),
        opts.flowScore>=60?(opts.flowSide===-1?-1:1):opts.flowScore<=40?(opts.flowSide===-1?1:-1):0,1);
    if(pat&&pat.projection&&pat.status!=='invalidado')
      vote('Padrão '+pat.name+' '+pat.status+' (projeção '+
        (pat.projection.dir>0?'compradora':'vendedora')+')',pat.projection.dir>0?1:-1,1);
    const score=ev.reduce((a,e)=>a+e.dir*e.w,0);
    const totalW=ev.reduce((a,e)=>a+e.w,0);
    const agree=ev.filter(e=>score!==0&&Math.sign(e.dir)===Math.sign(score))
      .reduce((a,e)=>a+e.w,0);
    const bias=score>=2?'comprador':score<=-2?'vendedor':'neutro';
    const agreePct=totalW?Math.round(100*agree/totalW):0;
    const confidence=bias==='neutro'?'baixa — evidências divididas':
      agreePct>=70&&Math.abs(score)>=5?'alta':agreePct>=55?'média':'baixa';
    const trendTxt=fin(v8)&&fin(v21)&&fin(v80)
      ?(v8>v21&&v21>v80?'alta (EMAs 8>21>80)':v8<v21&&v21<v80?'baixa (EMAs 8<21<80)':'indefinida (EMAs cruzadas)')
      :'indisponível (candles insuficientes para EMA80)';
    const summary=ticker+' · '+tfLabel+' a R$ '+f2(price)+': viés '+bias+
      ' com confiança '+confidence+'. Tendência '+trendTxt+
      (fin(chg20)?', '+pct(chg20)+' em 20 candles':'')+
      (sup?', suporte em R$ '+f2(sup.price)+' ('+pct(sup.distPct)+')':'')+
      (res?', resistência em R$ '+f2(res.price)+' ('+pct(res.distPct)+')':'')+
      '. Leitura técnica dos candles reais carregados (delay ~15 min), não recomendação.';
    /* plano geométrico paper: os MESMOS preços vão para o texto e
       para os desenhos no gráfico (entrada/stop/alvo 1/alvo 2R) */
    let plan=null;
    const atrUse=fin(atrV)&&atrV>0?atrV:price*0.01;
    const horizon=pat&&pat.projection&&pat.status!=='invalidado'
      ?Math.max(8,Math.min(60,pat.projection.horizon||20)):20;
    const mkPlan=(dir,trigger,stop,note)=>{
      const risk=Math.abs(trigger-stop);
      const target1=trigger+dir*risk,target=trigger+dir*2*risk;
      return{side:dir>0?'compra (paper)':'venda (paper)',dir,trigger,stop,
        target1,target,risk,riskPct:trigger?risk/trigger*100:null,
        triggerDistPct:(trigger/price-1)*100,
        stopDistPct:(stop/price-1)*100,
        target1DistPct:(target1/price-1)*100,
        targetDistPct:(target/price-1)*100,
        rr:risk>0?2:null,horizon,invalidation:stop,note};
    };
    if(bias==='comprador'){
      const trigger=res?res.price:price+0.5*atrUse;
      let stop=sup?sup.price-0.25*atrUse:price-1.5*atrUse;
      /* suporte longe demais não vira risco gigante: teto de 2,2×ATR */
      stop=Math.max(stop,trigger-2.2*atrUse);
      if(stop>=trigger-0.7*atrUse)stop=trigger-1.5*atrUse;
      plan=mkPlan(1,trigger,stop,
        'Gatilho no fechamento acima da resistência; stop abaixo do suporte '+
        '(estrutura + 0,25×ATR). Estudo geométrico — sem ordem real e sem garantia.');
      plan.altTrigger=sup?sup.price:null;
      plan.altTarget=sup2?sup2.price:(sup?sup.price-atrUse:null);
    }else if(bias==='vendedor'){
      const trigger=sup?sup.price:price-0.5*atrUse;
      let stop=res?res.price+0.25*atrUse:price+1.5*atrUse;
      stop=Math.min(stop,trigger+2.2*atrUse);
      if(stop<=trigger+0.7*atrUse)stop=trigger+1.5*atrUse;
      plan=mkPlan(-1,trigger,stop,
        'Gatilho no fechamento abaixo do suporte; stop acima da resistência '+
        '(estrutura + 0,25×ATR). Estudo geométrico — sem ordem real e sem garantia.');
      plan.altTrigger=res?res.price:null;
      plan.altTarget=res2?res2.price:(res?res.price+atrUse:null);
    }else{
      const longTrig=res?res.price:price+0.75*atrUse;
      const shortTrig=sup?sup.price:price-0.75*atrUse;
      const longStop=Math.min(price-0.25*atrUse,longTrig-1.25*atrUse);
      const shortStop=Math.max(price+0.25*atrUse,shortTrig+1.25*atrUse);
      plan={side:'aguardar (paper)',dir:0,trigger:null,stop:null,target1:null,
        target:null,risk:null,riskPct:null,rr:null,horizon,
        invalidation:null,
        conditionalLong:mkPlan(1,longTrig,longStop,''),
        conditionalShort:mkPlan(-1,shortTrig,shortStop,''),
        note:'Viés neutro: nenhum plano forçado dentro da faixa '+
          (sup&&res?'R$ '+f2(sup.price)+'–R$ '+f2(res.price):'atual')+
          '. Desenhei só os cenários condicionais de rompimento (compra acima '+
          'de R$ '+f2(longTrig)+' / venda abaixo de R$ '+f2(shortTrig)+').'};
    }
    if(pat&&pat.projection&&pat.status!=='invalidado'&&plan){
      plan.patternTarget=pat.projection.target;
      plan.patternTrigger=pat.projection.trigger;
      plan.patternInvalidation=pat.projection.invalidation;
      if(plan.dir)plan.invalidation=pat.projection.invalidation;
    }
    const trendLine=trendContext(bars,bias,atrUse);
    const swing=swingContext(bars,bias,atrUse);
    const scenarios=[
      {name:'Otimista',txt:res
        ?'Fechamento acima de R$ '+f2(res.price)+' ('+pct(res.distPct)+') abre caminho para '+
          (res2?'R$ '+f2(res2.price):'a próxima resistência')+
          (plan&&plan.side.startsWith('compra')?' e para o alvo geométrico de R$ '+f2(plan.target):'')+'.'
        :'Sem resistência próxima mapeada: rompimento da máxima recente estende o movimento.'},
      {name:'Base',txt:(sup&&res)
        ?'Preço segue entre R$ '+f2(sup.price)+' e R$ '+f2(res.price)+
          ' — faixa de '+f2((res.price/sup.price-1)*100)+'% onde médias e VWAP mandam mais que o rompimento.'
        :'Preço segue na estrutura atual, guiado pelas EMAs 8/21/80.'},
      {name:'Pessimista',txt:sup
        ?'Fechamento abaixo de R$ '+f2(sup.price)+' ('+pct(sup.distPct)+') invalida a leitura compradora e projeta '+
          (sup2?'R$ '+f2(sup2.price):'o próximo suporte')+'.'
        :'Sem suporte próximo mapeado: perda da mínima recente acelera a queda.'}];
    const risks=[];
    if(fin(rsiV)&&rsiV>=72)risks.push('RSI sobrecomprado ('+f0(rsiV)+'): perseguir preço aqui costuma pagar caro pelo risco.');
    if(fin(rsiV)&&rsiV<=28)risks.push('RSI sobrevendido ('+f0(rsiV)+'): vender no fundo expõe a repique violento.');
    if(fin(adxV)&&adxV<18)risks.push('ADX baixo ('+f0(adxV)+'): mercado lateral gera rompimento falso (trap) com frequência.');
    if(fin(relVol)&&relVol<0.6)risks.push('Volume do último candle fraco ('+f2(relVol)+'× a média de 20): movimento sem participação confirma pouco.');
    if(res&&Math.abs(res.distPct)<0.6)risks.push('Preço colado na resistência de R$ '+f2(res.price)+': gatilho perto demais do teto.');
    if(sup&&Math.abs(sup.distPct)<0.6)risks.push('Preço colado no suporte de R$ '+f2(sup.price)+': stop curto demais vira ruído.');
    risks.push('Dado com delay ~15 min: o candle atual pode já ter mudado no pregão real. Confirme no Profit antes de qualquer decisão.');
    risks.push('Gap de abertura atravessa stop geométrico: em paper, saída é na abertura, não no nível desenhado.');
    const sections=[];
    sections.push({id:'resumo',title:'Resumo executivo',lines:[
      summary,
      'Evidências: '+ev.filter(e=>e.dir>0).length+' compradora(s), '+
        ev.filter(e=>e.dir<0).length+' vendedora(s), '+ev.filter(e=>e.dir===0).length+
        ' neutra(s) — concordância ponderada de '+agreePct+'% com o viés. '+
        'Confiança é qualitativa (concordância das evidências), não probabilidade.']});
    sections.push({id:'tendencia',title:'Tendência e estrutura',lines:[
      'Estrutura: '+trendTxt+'.',
      'EMA8 R$ '+f2(v8)+' · EMA21 R$ '+f2(v21)+' · EMA80 R$ '+f2(v80)+
        ' · preço R$ '+f2(price)+' ('+(fin(v21)?pct((price/v21-1)*100)+' vs EMA21':'—')+').',
      fin(slope21)?'Inclinação da EMA21: '+pct(slope21)+' em 5 candles.':'Inclinação da EMA21 indisponível.',
      fin(vwapV)?'VWAP do dia em R$ '+f2(vwapV)+' — preço '+(price>vwapV?'acima (compradores no controle intradiário)':'abaixo (vendedores no controle intradiário)')+'.'
        :'VWAP não se aplica a este TF (diário/semanal): referência é a EMA21.',
      fin(chg20)?'Variação em 20 candles: '+pct(chg20)+'.':'']});
    sections.push({id:'momentum',title:'Momentum',lines:[
      'RSI(14) '+f0(rsiV)+(fin(rsiV)?(rsiV>=70?' — sobrecomprado':rsiV<=30?' — sobrevendido':rsiV>=55?' — zona compradora':rsiV<=45?' — zona vendedora':' — neutro'):'')+'.',
      'MACD histograma '+(fin(hist)?f2(hist)+' ('+(hist>0?'positivo':'negativo')+
        (fin(histPrev)?', '+(hist>histPrev?'crescendo':'encolhendo'):'')+')':'indisponível')+'.',
      'ADX(14) '+f0(adxV)+(fin(adxV)?(adxV>=25?' — tendência forte':adxV>=20?' — tendência presente':' — tendência fraca/lateral'):'')+
        (fin(diP)&&fin(diM)?' · DI+ '+f0(diP)+' vs DI− '+f0(diM)+'.':'.'),
      'ATR(14) R$ '+f2(atrV)+(fin(atrV)?' ('+f2(atrV/price*100)+'% do preço) — régua do stop geométrico.':'.')]});
    sections.push({id:'volume',title:'Volume e fluxo',lines:[
      'Volume do último candle: '+f0(volNow)+' papéis'+
        (fin(relVol)?' ('+f2(relVol)+'× a média dos 20 anteriores)':'')+'.',
      'OBV '+(fin(obvSlope)?(obvSlope>0?'subindo':'descendo')+' em 10 candles — fluxo acumulado '+
        (obvSlope>0?'entrando':'saindo')+'.':'indisponível.'),
      'MFI(14) '+f0(mfiV)+(fin(mfiV)?(mfiV>=80?' — fluxo sobrecomprado':mfiV<=20?' — fluxo sobrevendido':''):'')+'.',
      fin(opts.flowScore)?'Flow.IA score '+f0(opts.flowScore)+'/100 ('+
        (opts.flowSide===-1?'lado vendedor':'lado comprador')+
        ') — score próprio do sistema; intradiário ele foi negativo no backtest, diário foi o TF indicado.'
        :'Flow.IA score não calculado neste contexto.']});
    sections.push({id:'niveis',title:'Suporte e resistência',lines:[
      ...(lv.resistances.length?lv.resistances.map((l,i)=>
        'Resistência '+(i+1)+': R$ '+f2(l.price)+' ('+pct(l.distPct)+', '+l.touches+' toque(s) de pivô).')
        :['Nenhuma resistência de pivô acima do preço na janela de 160 candles.']),
      ...(lv.supports.length?lv.supports.map((l,i)=>
        'Suporte '+(i+1)+': R$ '+f2(l.price)+' ('+pct(l.distPct)+', '+l.touches+' toque(s) de pivô).')
        :['Nenhum suporte de pivô abaixo do preço na janela de 160 candles.']),
      'Níveis derivados dos pivôs reais dos candles carregados — não são preços-alvo de analista.']});
    sections.push({id:'padrao',title:'Padrão gráfico',lines:pat&&pat.projection?[
      pat.name+' — '+pat.status+', relevância '+f0(pat.relevance)+
        ' (qualidade geométrica '+f0(pat.score)+', não probabilidade).',
      'Gatilho R$ '+f2(pat.projection.trigger)+' · alvo geométrico R$ '+f2(pat.projection.target)+
        ' · invalidação R$ '+f2(pat.projection.invalidation)+
        ' · horizonte ≈ '+f0(pat.projection.horizon)+' candles.',
      pat.projection.missing||'',
      'Projeção geométrica do desenho — não é garantia nem previsão certa.']
      :['Nenhum padrão passou no critério geométrico neste TF/janela. Sem padrão forçado: a leitura fica com tendência, momentum e níveis.']});
    if(opts.strategies&&opts.strategies.length)
      sections.push({id:'estrategias',title:'Estratégias no gráfico',lines:opts.strategies});
    sections.push({id:'cenarios',title:'Cenários condicionados',lines:
      scenarios.map(s=>s.name+': '+s.txt)});
    sections.push({id:'plano',title:'Plano geométrico (estudo/paper)',lines:plan?[
      'Lado: '+plan.side+' · horizonte geométrico ≈ '+plan.horizon+' candles.',
      plan.trigger!=null?'Entrada/gatilho: R$ '+f2(plan.trigger)+
        ' ('+pct(plan.triggerDistPct)+' do preço atual).':'',
      plan.stop!=null?'Stop geométrico: R$ '+f2(plan.stop)+
        (fin(plan.risk)?' (risco de R$ '+f2(plan.risk)+' por papel, '+
          f2(plan.riskPct)+'% da entrada)':'')+'.':'',
      plan.target1!=null?'Alvo 1 (1R): R$ '+f2(plan.target1)+
        ' ('+pct(plan.target1DistPct)+').':'',
      plan.target!=null?'Alvo 2 (2R): R$ '+f2(plan.target)+
        ' ('+pct(plan.targetDistPct)+').':'',
      plan.conditionalLong?'Condicional comprador: gatilho R$ '+
        f2(plan.conditionalLong.trigger)+' · stop R$ '+f2(plan.conditionalLong.stop)+
        ' · alvo 1 R$ '+f2(plan.conditionalLong.target1)+
        ' · alvo 2 R$ '+f2(plan.conditionalLong.target)+'.':'',
      plan.conditionalShort?'Condicional vendedor: gatilho R$ '+
        f2(plan.conditionalShort.trigger)+' · stop R$ '+f2(plan.conditionalShort.stop)+
        ' · alvo 1 R$ '+f2(plan.conditionalShort.target1)+
        ' · alvo 2 R$ '+f2(plan.conditionalShort.target)+'.':'',
      plan.invalidation!=null&&plan.invalidation!==plan.stop
        ?'Invalidação da leitura/padrão: R$ '+f2(plan.invalidation)+'.':'',
      plan.patternTarget!=null?'Alvo do padrão: R$ '+f2(plan.patternTarget)+
        ' com invalidação em R$ '+f2(plan.patternInvalidation)+'.':'',
      'Os preços-chave estão desenhados no gráfico como objetos editáveis do Warren IA (modo simples mostra só o mais relevante; Completa mostra todos).',
      plan.note]:['Sem plano: dados insuficientes.']});
    sections.push({id:'riscos',title:'Riscos e invalidação',lines:[
      ...risks,
      bias==='comprador'&&sup?'A leitura compradora invalida com fechamento abaixo de R$ '+f2(sup.price)+'.':
      bias==='vendedor'&&res?'A leitura vendedora invalida com fechamento acima de R$ '+f2(res.price)+'.':
      'A leitura neutra invalida com fechamento fora da faixa atual com volume.']});
    return{ok:true,ticker,tf:opts.tf,tfLabel,price,bias,confidence,score,agreePct,
      evidence:ev,summary,sections,levels:lv,plan,scenarios,risks,
      metrics:{ema8:v8,ema21:v21,ema80:v80,rsi:rsiV,macdHist:hist,adx:adxV,
        diPlus:diP,diMinus:diM,atr:atrV,vwap:vwapV,mfi:mfiV,relVol,chg20,
        flowScore:fin(opts.flowScore)?opts.flowScore:null},
      pattern:pat,trendLine,swing,lastTime:lastBar.t,bars:n,
      contextKey:[ticker,opts.tf||tfLabel,lastBar.t,n].join('|')};
  }
  const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  function intentOf(q){
    const s=norm(q);
    if(/(fundament|balanco|lucro|dividendo|valuation|preco[- ]alvo|analista|noticia|resultado trimestral|p\/l|roe|divida|receita)/.test(s))
      return'fundamento';
    if(/(compar|tempo[s]? grafic|multi|15m|30m|60m|diario|semanal|outro tf)/.test(s))return'multitf';
    if(/(suporte|resistencia|nivel|niveis|onde.*(para|segura|trava))/.test(s))return'niveis';
    if(/(padrao|figura|ombro|triangulo|cunha|bandeira|xicara|topo duplo|fundo duplo)/.test(s))return'padrao';
    if(/(plano|stop|alvo|gatilho|entrada|risco|paper|operar|trade)/.test(s))return'plano';
    if(/(comprar|vender|vale a pena|devo|agora|entrar|posicao)/.test(s))return'comprar';
    if(/(tendencia|alta|baixa|lateral|direcao|estrutura|media)/.test(s))return'tendencia';
    if(/(volume|fluxo|obv|mfi|flow)/.test(s))return'volume';
    if(/(momentum|rsi|macd|adx|forca|esticado|sobrecomprado|sobrevendido)/.test(s))return'momentum';
    if(/(cenario|otimista|pessimista|e se|romper|perder)/.test(s))return'cenarios';
    if(/(risco|invalid|perigo|errado)/.test(s))return'riscos';
    if(/(estrategia|sinal|armada|coloracao)/.test(s))return'estrategias';
    if(/(analis|grafico|resumo|visao geral|leitura|o que (voce|vc) (ve|acha))/.test(s))
      return'analise';
    return'desconhecida';
  }
  function sectionLines(a,id){const s=(a.sections||[]).find(x=>x.id===id);
    return s?s.lines.filter(Boolean):[];}
  function answer(q,a){
    const intent=intentOf(q);
    if(!a||!a.ok)return{intent,title:'Warren IA',
      lines:[a?a.summary:'Sem análise disponível agora.']};
    if(intent==='fundamento')return{intent,title:'Fundamentos e eventos',
      lines:['Fundamentos da CVM (dados abertos) e manchetes recentes '+
        'estão no bloco do semáforo acima da conversa; pergunte de novo '+
        'se ele ainda estiver carregando.',
        'Não tenho preço-alvo de analista — o valor justo citado é '+
        'estimativa grosseira (Graham), rotulada como tal.',
        a.summary]};
    if(intent==='comprar')return{intent,title:'Vale operar agora?',
      lines:['Não dou recomendação de compra/venda — entrego a leitura técnica para você decidir e validar em paper.',
        a.summary,
        ...sectionLines(a,'plano'),
        'Se for testar, que seja em paper, com a regra congelada e stop definido antes da entrada.']};
    if(intent==='desconhecida')return{intent,title:'Não entendi a pergunta',
      lines:['Não entendi — eu leio os candles reais carregados e respondo sobre '+
        'tendência, suporte/resistência, padrão, plano paper (gatilho/stop/alvos), '+
        'volume/fluxo, momentum (RSI/MACD/ADX), cenários, riscos, estratégias no '+
        'gráfico e comparação entre tempos gráficos.',
        'Toque numa pergunta rápida abaixo ou reformule, ex.: “onde estão suporte e resistência?”',
        'Resumo rápido enquanto isso: '+a.summary]};
    const map={tendencia:['tendencia','Tendência e estrutura'],
      niveis:['niveis','Suporte e resistência'],padrao:['padrao','Padrão gráfico'],
      plano:['plano','Plano geométrico (estudo/paper)'],volume:['volume','Volume e fluxo'],
      momentum:['momentum','Momentum'],cenarios:['cenarios','Cenários condicionados'],
      riscos:['riscos','Riscos e invalidação'],estrategias:['estrategias','Estratégias no gráfico']};
    if(map[intent]){const[id,title]=map[intent];
      const lines=sectionLines(a,id);
      return{intent,title,lines:lines.length?lines:
        ['Nada ativo para mostrar aqui neste papel/TF. '+a.summary]};}
    return{intent:'analise',title:'Análise de '+a.ticker+' · '+a.tfLabel,
      lines:a.sections.flatMap(s=>['— '+s.title,...s.lines.filter(Boolean)])};
  }
  function multiTf(entries){
    return entries.map(e=>{
      if(!e.bars||e.bars.length<30)
        return{tf:e.tf,label:e.label,ok:false,
          line:e.label+': indisponível (sem candles reais carregados neste TF).'};
      const a=analyze(e.bars,{ticker:e.ticker,tf:e.tf,tfLabel:e.label});
      return{tf:e.tf,label:e.label,ok:true,bias:a.bias,confidence:a.confidence,
        line:e.label+': viés '+a.bias+' (confiança '+a.confidence+') · R$ '+f2(a.price)+
          ' · RSI '+f0(a.metrics.rsi)+' · ADX '+f0(a.metrics.adx)+
          (a.levels.supports[0]?' · suporte R$ '+f2(a.levels.supports[0].price):'')+
          (a.levels.resistances[0]?' · resistência R$ '+f2(a.levels.resistances[0].price):'')+'.'};
    });
  }

  /* ---------- desenhos da análise (objetos reais do gráfico) ----------
     Gera desenhos compatíveis com as ferramentas existentes (hline,
     rect, trend/channel, padrão, fib, path, setas), agrupados por
     origem Warren IA. Preços são EXATAMENTE os citados no texto. */
  const WARREN_COLORS={entry:'#22D3EE',stop:'#FF3B5C',target:'#16C784',
    target1:'#6EE7B7',support:'#38BDF8',resistance:'#F59E0B',
    trend:'#A78BFA',pattern:'#FF7A00',fib:'#FACC15',alt:'#94A3B8',
    invalidation:'#C084FC'};
  const isWarrenDrawing=d=>!!d&&(d.origin==='warren'||d.warren===true);
  /* ---------- seleção por relevância (densidade simples) ----------
     O gráfico mostra só o que decide a análise; o resto continua no
     texto do painel e na densidade completa. Cada candidato é
     pontuado por força, proximidade do preço, recência e confluência;
     níveis coincidentes são FUNDIDOS numa etiqueta só (entrada que é
     a resistência não vira duas linhas), e há teto duro de objetos e
     etiquetas para o modo simples nunca poluir, nem no celular. */
  const SIMPLE_MAX_OBJECTS=9,SIMPLE_MAX_LABELS=6;
  function drawSelection(a,bars){
    if(!a||!a.ok||!bars||bars.length<2)
      return{chosen:[],skipped:[],merged:[],explanation:'',
        maxObjects:SIMPLE_MAX_OBJECTS,maxLabels:SIMPLE_MAX_LABELS};
    const n=bars.length,price=a.price;
    const atrUse=a.metrics&&fin(a.metrics.atr)&&a.metrics.atr>0
      ?a.metrics.atr:price*0.01;
    const distAtr=v=>Math.abs(v-price)/atrUse;
    const near=(x,y,tol)=>fin(x)&&fin(y)&&Math.abs(x-y)<=(tol||0.35)*atrUse;
    const chosen=[],skipped=[],merged=[];
    const plan=a.plan&&a.plan.dir?a.plan:null;
    const sup=a.levels.supports[0]||null,res=a.levels.resistances[0]||null;
    /* âncoras do plano/gatilhos: nível que coincide funde na etiqueta */
    const anchors=[];
    if(plan)anchors.push(
      {role:'plan-entry',price:plan.trigger,name:'entrada'},
      {role:'plan-stop',price:plan.stop,name:'stop'},
      {role:'plan-target2',price:plan.target,name:'alvo 2R'});
    else if(a.plan&&a.plan.conditionalLong)anchors.push(
      {role:'cond-long-entry',price:a.plan.conditionalLong.trigger,name:'gatilho de compra'},
      {role:'cond-short-entry',price:a.plan.conditionalShort.trigger,name:'gatilho de venda'});
    const anchorNear=v=>anchors.find(an=>near(v,an.price))||null;
    /* plano/gatilhos: o que decide, sempre entra */
    if(plan)chosen.push({kind:'plan',score:100,objects:4,labels:3,
      why:'há viés '+a.bias+' — entrada, stop e alvo 2R são a decisão'});
    else if(a.plan)chosen.push({kind:'triggers',score:95,objects:2,labels:2,
      why:'viés neutro — só os gatilhos de rompimento, sem plano forçado'});
    /* padrão: só se forte o bastante para mandar na leitura */
    const pat=a.pattern;
    const patRel=pat&&pat.projection&&pat.status!=='invalidado'
      ?(fin(pat.relevance)?pat.relevance:pat.score||0):null;
    let patternChosen=false,patternMergedTarget=false;
    if(patRel!=null){
      if(patRel>=58){
        patternChosen=true;
        patternMergedTarget=!!(plan&&near(pat.projection.target,plan.target,0.5));
        chosen.push({kind:'pattern',score:Math.round(40+patRel*0.55),
          objects:patternMergedTarget?2:3,labels:2,
          why:'padrão '+pat.name+' com relevância '+f0(patRel)+
            (patternMergedTarget?' e alvo em confluência com o alvo 2R':'')});
      }else skipped.push({kind:'pattern',score:Math.round(patRel),
        why:'padrão '+pat.name+' fraco (relevância '+f0(patRel)+') — fica no painel'});
    }
    /* suporte/resistência-chave: força = toques + proximidade + recência */
    const levelScore=l=>Math.round(30+Math.min(24,(l.touches||1)*6)+
      26*Math.exp(-distAtr(l.price)/2)+10*Math.min(1,(l.idx||0)/Math.max(1,n-1)));
    [['support',sup,'suporte'],['resistance',res,'resistência']].forEach(
      ([kind,lvl,nome])=>{
        if(!lvl)return;
        const an=anchorNear(lvl.price);
        if(an){merged.push({kind,into:an.role,
          why:nome+' coincide com '+an.name+' — uma linha só'});return;}
        chosen.push({kind,score:levelScore(lvl),objects:1,labels:1,
          why:nome+'-chave a '+pct(lvl.distPct)+' ('+lvl.touches+' toque(s))'});
      });
    /* tendência/canal: só se for o elemento dominante da estrutura */
    let trendChosen=false;
    if(a.trendLine){
      const tl=a.trendLine;
      const ampAtr=Math.abs(tl.b.p-tl.a.p)/atrUse;
      const projDist=distAtr(tl.projected);
      const aligns=!plan||tl.dir===plan.dir;
      const score=Math.round(28+Math.min(38,ampAtr*13)+
        26*Math.exp(-projDist/1.5));
      if(aligns&&ampAtr>=2.1&&projDist<=1.7&&score>=66){
        trendChosen=true;
        chosen.push({kind:'trend',score,objects:1,labels:1,
          why:'linha de tendência dominante ('+f1(ampAtr)+'×ATR, colada no preço)'});
      }else skipped.push({kind:'trend',score,
        why:'tendência sem dominância clara — EMAs do painel contam a história'});
    }
    /* Fibonacci: só o nível em confluência real, fundido na etiqueta */
    let fibMerged=null;
    if(a.swing){
      const sw=a.swing,amp=sw.b.p-sw.a.p;
      const fibLevels=[0.382,0.5,0.618].map(v=>({v,
        price:sw.b.p-amp*v,
        label:'Fib '+f1(v*100).replace(',0','')+'%'}));
      const targets=[...anchors.map(an=>({price:an.price,into:an.role})),
        ...(sup?[{price:sup.price,into:'support-line'}]:[]),
        ...(res?[{price:res.price,into:'resistance-line'}]:[])];
      for(const fl of fibLevels){
        const hit=targets.find(t=>near(fl.price,t.price,0.3));
        if(hit){fibMerged={...fl,into:hit.into};break;}
      }
      if(fibMerged)merged.push({kind:'fib',into:fibMerged.into,
        why:fibMerged.label+' em confluência com nível-chave — fundido na etiqueta'});
      else skipped.push({kind:'fib',score:0,
        why:'Fibonacci sem confluência com nível/plano — grade inteira só polui'});
    }
    /* zonas risco/recompensa: ajudam, mas cedem lugar ao padrão */
    if(plan){
      if(patternChosen)skipped.push({kind:'zones',score:45,
        why:'zonas risco/recompensa cederam lugar à projeção do padrão'});
      else chosen.push({kind:'zones',score:52,objects:2,labels:0,
        why:'zonas de risco/recompensa mostram o 2R de relance'});
      skipped.push({kind:'target1',score:30,
        why:'alvo 1 (1R) fica no painel — no gráfico manda o alvo 2R'});
    }
    if(plan&&fin(plan.invalidation)&&
       Math.abs(plan.invalidation-plan.stop)>0.8*atrUse)
      chosen.push({kind:'invalidation',score:48,objects:1,labels:1,
        why:'invalidação longe do stop — merece linha própria'});
    /* teto duro: corta os opcionais de menor score até caber */
    const optional=['invalidation','trend','zones','support','resistance'];
    const totals=()=>chosen.reduce((s,c)=>({o:s.o+c.objects,l:s.l+c.labels}),
      {o:0,l:0});
    let guard=0;
    while((totals().o>SIMPLE_MAX_OBJECTS||totals().l>SIMPLE_MAX_LABELS)&&
          guard++<12){
      const cand=chosen.filter(c=>optional.includes(c.kind))
        .sort((x,y)=>x.score-y.score)[0];
      if(!cand)break;
      chosen.splice(chosen.indexOf(cand),1);
      if(cand.kind==='trend')trendChosen=false;
      skipped.push({kind:cand.kind,score:cand.score,
        why:cand.kind+' cortado pelo teto de limpeza do modo simples'});
    }
    const has=k=>chosen.some(c=>c.kind===k);
    const parts=chosen.slice().sort((x,y)=>y.score-x.score)
      .map(c=>c.why);
    const explanation='Desenhei só o essencial ('+
      totals().o+' objetos): '+parts.join('; ')+'.'+
      (merged.length?' Fundi '+merged.map(m=>m.why).join('; ')+'.':'')+
      ' O resto da análise está no texto acima; a densidade Completa '+
      'mostra todos os desenhos.';
    return{chosen,skipped,merged,explanation,has,patternChosen,
      patternMergedTarget,trendChosen,fibMerged,
      objects:totals().o,labels:totals().l,
      maxObjects:SIMPLE_MAX_OBJECTS,maxLabels:SIMPLE_MAX_LABELS};
  }
  function buildDrawings(a,bars,opts){
    opts=opts||{};
    if(!a||!a.ok||!bars||bars.length<2)return[];
    const density=opts.density==='completa'?'completa':'simples';
    const createdAt=opts.createdAt||Date.now();
    const group=opts.group||('warren:'+a.contextKey);
    const n=bars.length,last=bars[n-1],price=a.price;
    const dts=[];for(let i=Math.max(1,n-12);i<n;i++)dts.push(bars[i].t-bars[i-1].t);
    dts.sort((x,y)=>x-y);
    const dt=dts.length?dts[Math.floor(dts.length/2)]:3600;
    const horizon=a.plan&&a.plan.horizon?a.plan.horizon:20;
    const tAt=i=>i<n?bars[Math.max(0,i)].t:last.t+(i-(n-1))*dt;
    const futureT=tAt(n-1+horizon);
    const atrUse=a.metrics&&fin(a.metrics.atr)&&a.metrics.atr>0
      ?a.metrics.atr:price*0.01;
    const out=[];
    const add=(role,type,pts,label,color,extra)=>{
      const d={id:group+':'+role,type,pts:pts.map(q=>({t:q.t,p:q.p})),
        origin:'warren',warren:true,warrenGroup:group,
        warrenRole:role,warrenLabel:label,warrenTicker:a.ticker,
        warrenTf:a.tf||a.tfLabel,warrenAt:createdAt,
        warrenAnalysisKey:a.contextKey,warrenHorizon:horizon,
        color:color||WARREN_COLORS.alt,labelOffset:{x:0,y:0},...(extra||{})};
      out.push(d);return d;
    };
    const distPct=v=>(v/price-1)*100;
    /* densidade simples: só os vencedores da seleção por relevância,
       etiquetas curtas e níveis coincidentes fundidos */
    if(density==='simples'){
      const sel=drawSelection(a,bars);
      const sup=a.levels.supports[0]||null,res=a.levels.resistances[0]||null;
      const mergedInto=role=>sel.merged.filter(m=>m.into===role);
      const suffix=role=>{
        const ms=mergedInto(role);if(!ms.length)return'';
        const names=ms.map(m=>m.kind==='support'?'suporte':
          m.kind==='resistance'?'resistência':
          m.kind==='fib'?(sel.fibMerged?sel.fibMerged.label:'Fib'):m.kind);
        return ' = '+names.join(' + ');
      };
      const clean=d=>{d.warrenClean=1;d.warrenExplain=sel.explanation;return d;};
      const plan=a.plan&&a.plan.dir?a.plan:null;
      if(sel.has('support')&&sup)
        clean(add('support-line','hline',[{t:last.t,p:sup.price}],
          'Suporte '+f2(sup.price)+suffix('support-line'),
          WARREN_COLORS.support,{dash:[6,4],labelAt:'left',lineWidth:1.8}));
      if(sel.has('resistance')&&res)
        clean(add('resistance-line','hline',[{t:last.t,p:res.price}],
          'Resistência '+f2(res.price)+suffix('resistance-line'),
          WARREN_COLORS.resistance,{dash:[6,4],labelAt:'left',lineWidth:1.8}));
      if(sel.has('trend')&&a.trendLine)
        clean(add('trend-line','ray',
          [{t:a.trendLine.a.t,p:a.trendLine.a.p},
           {t:a.trendLine.b.t,p:a.trendLine.b.p}],
          'Tendência '+(a.trendLine.dir>0?'de alta':'de baixa'),
          WARREN_COLORS.trend,{labelAt:'mid'}));
      const pat=a.pattern;
      if(sel.patternChosen&&pat&&pat.projection){
        const pr=pat.projection;
        if(pat.type&&pat.pts&&pat.pts.length>=2)
          clean(add('pattern',pat.type,pat.pts,pat.name,
            WARREN_COLORS.pattern,{labelAt:'start',
              detected:{score:pat.score,status:pat.status,
                ticker:a.ticker,tf:a.tf}}));
        const pathPts=(pr.confirmPath||[]).map(q=>({t:tAt(q.i),p:q.p}));
        if(pathPts.length>=2)
          clean(add('pattern-projection','path',pathPts,
            'Projeção → '+f2(pr.target),WARREN_COLORS.pattern,
            {dash:[7,5],labelAt:'end',warrenNoLabel:true}));
        if(!sel.patternMergedTarget){
          const band=Math.max(pr.targetBand||atrUse*0.35,price*0.002);
          clean(add('pattern-target-zone','rect',
            [{t:tAt(Math.max(n-1,pr.trigIdx||n-1)),p:pr.target+band},
             {t:tAt(pr.endIdx||n-1+horizon),p:pr.target-band}],
            'Alvo do padrão '+f2(pr.target),
            pr.dir>0?WARREN_COLORS.target:WARREN_COLORS.stop,
            {fill:pr.dir>0?'rgba(22,199,132,0.10)':'rgba(255,59,92,0.10)',
             dash:[6,4],labelAt:'right'}));
        }
      }
      if(plan){
        if(sel.has('zones')){
          clean(add('plan-risk-zone','rect',
            [{t:last.t,p:plan.trigger},{t:futureT,p:plan.stop}],
            'Risco',WARREN_COLORS.stop,
            {fill:'rgba(255,59,92,0.12)',dash:[6,4],labelAt:'right',
             warrenNoLabel:true}));
          clean(add('plan-reward-zone','rect',
            [{t:last.t,p:plan.trigger},{t:futureT,p:plan.target}],
            'Recompensa 2R',WARREN_COLORS.target,
            {fill:'rgba(22,199,132,0.10)',dash:[6,4],labelAt:'right',
             warrenNoLabel:true}));
        }
        clean(add('plan-entry','hline',[{t:last.t,p:plan.trigger}],
          (plan.dir>0?'Entrada ':'Entrada venda ')+f2(plan.trigger)+
            suffix('plan-entry'),
          WARREN_COLORS.entry,{labelAt:'right',lineWidth:2.2}));
        clean(add('plan-stop','hline',[{t:last.t,p:plan.stop}],
          'Stop '+f2(plan.stop)+' · -1R'+suffix('plan-stop'),
          WARREN_COLORS.stop,{labelAt:'right',lineWidth:2}));
        clean(add('plan-target2','hline',[{t:last.t,p:plan.target}],
          'Alvo 2R '+f2(plan.target)+
            (sel.patternMergedTarget?' = alvo do padrão':'')+
            suffix('plan-target2'),
          WARREN_COLORS.target,{labelAt:'right',lineWidth:2.2}));
        clean(add('plan-marker',plan.dir>0?'arrow_up':'arrow_down',
          [{t:tAt(n-1+Math.max(2,Math.round(horizon*0.25))),p:plan.trigger}],
          'Entrada '+f2(plan.trigger),WARREN_COLORS.entry,
          {warrenNoLabel:true}));
        if(sel.has('invalidation'))
          clean(add('invalidation','hline',[{t:last.t,p:plan.invalidation}],
            'Invalidação '+f2(plan.invalidation),
            WARREN_COLORS.invalidation,{dash:[3,4],labelAt:'left'}));
      }else if(a.plan&&a.plan.conditionalLong){
        const cl=a.plan.conditionalLong,cs=a.plan.conditionalShort;
        clean(add('cond-long-entry','hline',[{t:last.t,p:cl.trigger}],
          'Compra se fechar > '+f2(cl.trigger)+suffix('cond-long-entry'),
          WARREN_COLORS.target,{dash:[7,5],labelAt:'right',lineWidth:2}));
        clean(add('cond-short-entry','hline',[{t:last.t,p:cs.trigger}],
          'Venda se fechar < '+f2(cs.trigger)+suffix('cond-short-entry'),
          WARREN_COLORS.stop,{dash:[7,5],labelAt:'right',lineWidth:2}));
      }
      return out;
    }
    /* suporte/resistência: zona (rect) no nível principal + linha
       tracejada no segundo nível na densidade completa */
    const zone=(lvl,kind,idx)=>{
      if(!lvl)return;
      const band=Math.max(atrUse*0.18,price*0.0015);
      const startT=bars[Math.max(0,Math.min(n-1,lvl.idx||n-60))].t;
      const label=(kind==='support'?'Suporte':'Resistência')+
        (idx?' '+(idx+1):'')+' R$ '+f2(lvl.price)+' ('+pct(lvl.distPct)+')';
      if(idx===0){
        add(kind+'-zone','rect',
          [{t:startT,p:lvl.price+band},{t:futureT,p:lvl.price-band}],
          label,WARREN_COLORS[kind],
          {fill:kind==='support'?'rgba(56,189,248,0.10)':'rgba(245,158,11,0.10)',
           dash:[6,4],labelAt:'left'});
        add(kind+'-line','hline',[{t:last.t,p:lvl.price}],label,
          WARREN_COLORS[kind],{dash:[2,4],labelAt:'left',warrenNoLabel:true});
      }else if(density==='completa'){
        add(kind+'2-line','hline',[{t:last.t,p:lvl.price}],label,
          WARREN_COLORS[kind],{dash:[2,5],labelAt:'left'});
      }
    };
    zone(a.levels.supports[0],'support',0);
    zone(a.levels.resistances[0],'resistance',0);
    if(density==='completa'){
      zone(a.levels.supports[1],'support',1);
      zone(a.levels.resistances[1],'resistance',1);
    }
    /* tendência/canal ancorados em pivôs reais */
    if(a.trendLine){
      const tl=a.trendLine;
      const label=(tl.channelC?'Canal':'Tendência')+' '+
        (tl.dir>0?'de alta':'de baixa')+' (pivôs reais)';
      if(tl.channelC&&density==='completa')
        add('trend-channel','channel',
          [{t:tl.a.t,p:tl.a.p},{t:tl.b.t,p:tl.b.p},
           {t:tl.channelC.t,p:tl.channelC.p}],
          label,WARREN_COLORS.trend,{labelAt:'mid'});
      else
        add('trend-line','ray',[{t:tl.a.t,p:tl.a.p},{t:tl.b.t,p:tl.b.p}],
          label,WARREN_COLORS.trend,{labelAt:'mid'});
    }
    /* Fibonacci da perna relevante, níveis enxutos p/ não poluir */
    if(a.swing){
      const sw=a.swing;
      const fibLevels=(vals)=>vals.map((v,i)=>({v,on:true,
        color:['#F43F5E','#FF7A00','#FACC15','#16C784','#38BDF8'][i%5]}));
      add('fib-retracement','fib',
        [{t:sw.a.t,p:sw.a.p},{t:sw.b.t,p:sw.b.p}],
        'Fib retração da perna',WARREN_COLORS.fib,
        {config:{levels:fibLevels([0.382,0.5,0.618]),
          showPrice:true,showPct:true,extend:true},labelAt:'start'});
      if(density==='completa')
        add('fib-extension','fib_ext',
          [{t:sw.a.t,p:sw.a.p},{t:sw.b.t,p:sw.b.p}],
          'Fib extensão da perna',WARREN_COLORS.fib,
          {config:{levels:fibLevels([1,1.272,1.618]),
            showPrice:true,showPct:true,extend:true},labelAt:'end'});
    }
    /* padrão identificado: formação editável + projeção futura */
    const pat=a.pattern;
    if(pat&&pat.projection&&pat.status!=='invalidado'){
      const pr=pat.projection;
      if(pat.type&&pat.pts&&pat.pts.length>=2)
        add('pattern',pat.type,pat.pts,
          'Padrão: '+pat.name+' ('+pat.status+')',WARREN_COLORS.pattern,
          {labelAt:'start',detected:{score:pat.score,status:pat.status,
            ticker:a.ticker,tf:a.tf}});
      const pathPts=(pr.confirmPath||[]).map(q=>({t:tAt(q.i),p:q.p}));
      if(pathPts.length>=2)
        add('pattern-projection','path',pathPts,
          'Projeção do padrão → R$ '+f2(pr.target),WARREN_COLORS.pattern,
          {dash:[7,5],labelAt:'end',warrenNoLabel:density!=='completa'});
      const band=Math.max(pr.targetBand||atrUse*0.35,price*0.002);
      add('pattern-target-zone','rect',
        [{t:tAt(Math.max(n-1,pr.trigIdx||n-1)),p:pr.target+band},
         {t:tAt(pr.endIdx||n-1+horizon),p:pr.target-band}],
        'Zona do alvo do padrão R$ '+f2(pr.target),
        pr.dir>0?WARREN_COLORS.target:WARREN_COLORS.stop,
        {fill:pr.dir>0?'rgba(22,199,132,0.10)':'rgba(255,59,92,0.10)',
         dash:[6,4],labelAt:'right',warrenNoLabel:true});
      if(density==='completa'&&pr.failPath&&pr.failPath.length>=2)
        add('pattern-fail-path','path',
          pr.failPath.map(q=>({t:tAt(q.i),p:q.p})),
          'Cenário de falha → R$ '+f2(pr.failEnd),WARREN_COLORS.alt,
          {dash:[5,5],labelAt:'end'});
    }
    /* plano paper: zonas risco/recompensa + linhas + marcador */
    const planDraw=(pl,prefix,conditional)=>{
      if(!pl||pl.trigger==null||pl.stop==null)return;
      const dir=pl.dir>0?1:-1;
      const dash=conditional?[7,5]:null;
      const tag=conditional?(dir>0?'Condicional compra':'Condicional venda')
        :(dir>0?'Entrada':'Entrada venda');
      add(prefix+'risk-zone','rect',
        [{t:last.t,p:pl.trigger},{t:futureT,p:pl.stop}],
        'Risco '+f2(pl.riskPct)+'% · R$ '+f2(pl.risk),
        WARREN_COLORS.stop,
        {fill:'rgba(255,59,92,0.13)',dash:[6,4],labelAt:'right',
         warrenNoLabel:conditional||density!=='completa'});
      add(prefix+'reward-zone','rect',
        [{t:last.t,p:pl.trigger},{t:futureT,p:pl.target}],
        'Recompensa 2R · '+pct(pl.targetDistPct),
        WARREN_COLORS.target,
        {fill:'rgba(22,199,132,0.11)',dash:[6,4],labelAt:'right',
         warrenNoLabel:conditional||density!=='completa'});
      add(prefix+'entry','hline',[{t:last.t,p:pl.trigger}],
        tag+' R$ '+f2(pl.trigger)+' ('+pct(pl.triggerDistPct)+')',
        WARREN_COLORS.entry,{dash,labelAt:'right',lineWidth:2.2});
      add(prefix+'stop','hline',[{t:last.t,p:pl.stop}],
        'Stop R$ '+f2(pl.stop)+' ('+pct(pl.stopDistPct)+' · -1R)',
        WARREN_COLORS.stop,{dash,labelAt:'right',lineWidth:2});
      add(prefix+'target1','hline',[{t:last.t,p:pl.target1}],
        'Alvo 1 R$ '+f2(pl.target1)+' ('+pct(pl.target1DistPct)+' · 1R)',
        WARREN_COLORS.target1,{dash:[8,4],labelAt:'right'});
      add(prefix+'target2','hline',[{t:last.t,p:pl.target}],
        'Alvo 2 R$ '+f2(pl.target)+' ('+pct(pl.targetDistPct)+' · 2R)',
        WARREN_COLORS.target,{dash,labelAt:'right',lineWidth:2.2});
      add(prefix+'marker',dir>0?'arrow_up':'arrow_down',
        [{t:tAt(n-1+Math.max(2,Math.round(horizon*0.25))),p:pl.trigger}],
        tag+' R$ '+f2(pl.trigger),WARREN_COLORS.entry,
        {warrenNoLabel:true});
    };
    if(a.plan&&a.plan.dir)planDraw(a.plan,'plan-',false);
    else if(a.plan){
      planDraw(a.plan.conditionalLong,'cond-long-',true);
      planDraw(a.plan.conditionalShort,'cond-short-',true);
    }
    /* invalidação distinta do stop + cenário alternativo */
    if(a.plan&&a.plan.dir&&fin(a.plan.invalidation)&&
       Math.abs(a.plan.invalidation-a.plan.stop)>price*0.0005)
      add('invalidation','hline',[{t:last.t,p:a.plan.invalidation}],
        'Invalidação R$ '+f2(a.plan.invalidation)+
          ' ('+pct(distPct(a.plan.invalidation))+')',
        WARREN_COLORS.invalidation,{dash:[3,4],labelAt:'left'});
    if(a.plan&&a.plan.dir&&fin(a.plan.altTrigger)&&fin(a.plan.altTarget)&&
       density==='completa')
      add('alt-scenario','path',
        [{t:last.t,p:price},
         {t:tAt(n-1+Math.max(3,Math.round(horizon*0.4))),p:a.plan.altTrigger},
         {t:futureT,p:a.plan.altTarget}],
        'Cenário alternativo → R$ '+f2(a.plan.altTarget),
        WARREN_COLORS.alt,{dash:[5,5],labelAt:'end'});
    return out;
  }
  /* grupo Warren: substituir/limpar/ocultar/fixar sem tocar no manual */
  function replaceWarrenGroup(drawings,newDrawings){
    return[...(drawings||[]).filter(d=>!isWarrenDrawing(d)),
      ...(newDrawings||[])];
  }
  function clearWarrenGroup(drawings){
    return(drawings||[]).filter(d=>!isWarrenDrawing(d));
  }
  function toggleWarrenGroup(drawings){
    const group=(drawings||[]).filter(isWarrenDrawing);
    const hide=group.length&&!group.every(d=>d.warrenHidden);
    return(drawings||[]).map(d=>isWarrenDrawing(d)
      ?{...d,warrenHidden:!!hide}:d);
  }
  function fixWarrenGroup(drawings){
    return(drawings||[]).map(d=>{
      if(!isWarrenDrawing(d))return d;
      const out={...d,fixedFromWarren:true};
      delete out.origin;delete out.warren;delete out.warrenGroup;
      delete out.warrenHidden;delete out.warrenAnalysisKey;
      return out;
    });
  }

  return{analyze,answer,intentOf,multiTf,levels,buildDrawings,drawSelection,isWarrenDrawing,replaceWarrenGroup,clearWarrenGroup,toggleWarrenGroup,fixWarrenGroup,WARREN_COLORS,_ema:ema,_rsi:rsi};
})();
/*WARREN-CORE-END*/

/* ---------- UI do Warren IA (painel chat no sidePanel) ---------- */
const WARREN_QUICK=['Analise este gráfico','Está em tendência?',
  'Onde estão suporte e resistência?','Qual o padrão?','Vale comprar agora?',
  'Fundamentos e eventos?','Monte um plano paper','Compare os tempos gráficos'];
const warrenState={msgs:{},key:'',analysis:null,draft:'',drafts:{},busy:false,
  loaded:false,density:'simples',clearedKey:'',clearedKeys:{},
  drawPrefsLoaded:false};
function warrenClearedFor(ctxKey){
  const parts=String(ctxKey||'').split('|');
  return warrenState.clearedKeys[parts[0]+'|'+parts[1]]===ctxKey||
    warrenState.clearedKey===ctxKey;
}
function warrenMarkCleared(ctxKey){
  if(!ctxKey)return;
  const parts=String(ctxKey).split('|');
  warrenState.clearedKeys[parts[0]+'|'+parts[1]]=ctxKey;
  warrenState.clearedKey=ctxKey;
}
function warrenUnmarkCleared(ctxKey){
  const parts=String(ctxKey||'').split('|');
  delete warrenState.clearedKeys[parts[0]+'|'+parts[1]];
  if(warrenState.clearedKey===ctxKey)warrenState.clearedKey='';
}
function warrenLoadMsgs(){
  if(warrenState.loaded)return;warrenState.loaded=true;
  const clean=arr=>(Array.isArray(arr)?arr:[])
    .filter(m=>m&&typeof m==='object'&&
      (Array.isArray(m.lines)||typeof m.text==='string')).slice(-40);
  const merge=(a,b)=>{const seen=new Set(),out=[];
    [...clean(a),...clean(b)].forEach(m=>{const k=JSON.stringify(m);
      if(!seen.has(k)){seen.add(k);out.push(m);}});return out.slice(-40);};
  try{const o=JSON.parse(localStorage.getItem('flowia:warren:msgs')||'{}');
    if(o&&typeof o==='object'&&!Array.isArray(o))
      Object.keys(o).forEach(k=>{warrenState.msgs[k]=clean(o[k]);});}catch(e){}
  /* v42: histórico por papel em flowgraph:warren-chat:msgs:<PAPEL>
     (inclui o migrado do protótipo); união sem duplicar com o legado */
  try{const prefix='flowgraph:warren-chat:msgs:';
    for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);
      if(!k||k.indexOf(prefix)!==0)continue;
      const ticker=k.slice(prefix.length);
      try{warrenState.msgs[ticker]=merge(warrenState.msgs[ticker],
        JSON.parse(localStorage.getItem(k)||'[]'));}catch(e){}}}catch(e){}
}
function warrenSaveMsgs(){
  /* LRU: conversa atual vai para o fim; mantém 12 papéis × 40 msgs */
  const cur=state.ticker;
  if(warrenState.msgs[cur]){const v=warrenState.msgs[cur];
    delete warrenState.msgs[cur];warrenState.msgs[cur]=v;}
  const out={};
  Object.keys(warrenState.msgs).slice(-12).forEach(k=>{
    out[k]=(Array.isArray(warrenState.msgs[k])?warrenState.msgs[k]:[])
      .filter(m=>m&&typeof m==='object').slice(-40);});
  warrenState.msgs=out;
  Object.keys(out).forEach(k=>safeSet('flowgraph:warren-chat:msgs:'+k,
    out[k],'a conversa do Warren'));
  try{const prefix='flowgraph:warren-chat:msgs:';
    const stale=[];
    for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);
      if(k&&k.indexOf(prefix)===0&&!(k.slice(prefix.length) in out))
        stale.push(k);}
    stale.forEach(k=>localStorage.removeItem(k));
    localStorage.removeItem('flowia:warren:msgs');}catch(e){}
}
function warrenCtxKey(){return state.ticker+'|'+state.tf+'|'+
  (state.bars.length?state.bars[state.bars.length-1].t:0)+'|'+state.bars.length;}
function warrenFlowScore(){
  try{
    if(typeof LabEngine==='undefined'||typeof LabStrategies==='undefined'||
       !LabStrategies.flowScoreSeries||state.bars.length<90)return{};
    const ctx=LabEngine.buildContext(state.bars);
    const s=LabStrategies.flowScoreSeries(ctx,{direcao:'ambos',volPeriodo:20,
      obvJanela:10,mfiPeriodo:14});
    const last=s&&s[s.length-1];
    return last&&last.score!=null?{flowScore:last.score,flowSide:last.side||1}:{};
  }catch(e){return{};}
}
function warrenStrategyLines(){
  const lines=[];
  state.stratInstances.filter(x=>x.visible).forEach(inst=>{
    const def=stratDef(inst.stratId);if(!def)return;
    const r=state.stratResults[inst.uid];
    const trades=r&&r.trades?r.trades:[];
    const open=trades.filter(t=>t.open);
    const lastT=trades[trades.length-1];
    lines.push(def.name+' — '+(inst.mode==='exec'
      ?(inst.armed?'execução paper ARMADA (sem ordem real)':'execução paper desarmada')
      :'coloração')+
      (open.length?'; posição paper aberta desde '+fmtDate(state.bars[open[0].entryIdx].t,state.tf):'')+
      (lastT&&!open.length?'; último sinal em '+fmtDate(state.bars[lastT.entryIdx].t,state.tf):'')+'.');
  });
  const log=(state.stratLog||[]).filter(x=>x.ticker===state.ticker).slice(-3);
  log.forEach(x=>lines.push('Log paper: '+x.text));
  return lines;
}
function warrenAnalyze(){
  let pattern=null;
  try{const scan=state.bars.length?detectPatterns(state.bars):null;
    pattern=scan&&scan.patterns.length?scan.patterns[0]:null;}catch(e){}
  const a=WarrenCore.analyze(state.bars,{ticker:state.ticker,tf:state.tf,
    tfLabel:tfLabelOf(state.tf),pattern,
    strategies:warrenStrategyLines(),...warrenFlowScore()});
  warrenState.analysis=a;warrenState.key=warrenCtxKey();
  return a;
}
function warrenLoadDrawPrefs(){
  if(warrenState.drawPrefsLoaded)return;warrenState.drawPrefsLoaded=true;
  try{const o=JSON.parse(localStorage.getItem('flowia:warren:drawprefs')||'{}');
    if(o.density==='completa'||o.density==='simples')warrenState.density=o.density;
    if(o.clearedKey)warrenState.clearedKey=o.clearedKey;
    if(o.clearedKeys&&typeof o.clearedKeys==='object')
      Object.entries(o.clearedKeys).slice(-40).forEach(([k,v])=>{
        if(typeof v==='string')warrenState.clearedKeys[k]=v;});
    if(o.drafts&&typeof o.drafts==='object')
      Object.entries(o.drafts).slice(-12).forEach(([k,v])=>{
        if(typeof v==='string')warrenState.drafts[k]=v.slice(0,240);});
  }catch(e){}
}
function warrenSaveDrawPrefs(){
  safeSet('flowia:warren:drawprefs',{density:warrenState.density,
    clearedKey:warrenState.clearedKey,clearedKeys:warrenState.clearedKeys,
    drafts:warrenState.drafts},'as preferências do Warren');
}
function warrenGroupDrawings(){
  return state.drawings.filter(d=>WarrenCore.isWarrenDrawing(d));
}
function warrenDrawSummary(drawings,explanation){
  if(!drawings||!drawings.length)return'';
  const explain=explanation||
    (drawings.find(d=>d.warrenExplain)||{}).warrenExplain;
  if(explain)return explain+' Clique/toque num desenho para selecionar, '+
    'arraste pelas alças e Delete apaga só ele; seus desenhos manuais '+
    'não foram tocados.';
  const roles=drawings.map(d=>d.warrenRole||'');
  const parts=[];
  if(roles.some(r=>/support|resistance/.test(r)))parts.push('suporte/resistência');
  if(roles.some(r=>/trend/.test(r)))parts.push('tendência/canal');
  if(roles.some(r=>/pattern/.test(r)))parts.push('padrão e projeção');
  if(roles.some(r=>/fib/.test(r)))parts.push('Fibonacci');
  if(roles.some(r=>/plan-entry|cond-.*-entry/.test(r)))
    parts.push('entrada, stop, alvo 1 e alvo 2R com zonas de risco/recompensa');
  return 'Desenhei no gráfico ('+drawings.length+' objetos editáveis do Warren IA): '+
    parts.join(', ')+'. Clique/toque num desenho para selecionar, arraste pelas '+
    'alças para ajustar e Delete apaga só ele; seus desenhos manuais não foram tocados.';
}
/* Aplica o grupo de desenhos da análise. Reanalisar substitui só o
   grupo Warren anterior deste papel+TF; desenho manual nunca é apagado.
   Mesmo contexto já desenhado = restaura como está (preserva edições). */
function warrenApplyDrawings(a,opts){
  opts=opts||{};warrenLoadDrawPrefs();
  if(!a||!a.ok||!state.bars.length)return null;
  const existing=warrenGroupDrawings();
  const sameContext=existing.length&&existing.every(d=>
    d.warrenAnalysisKey===a.contextKey)&&
    (warrenState.density!=='simples'||
     existing.every(d=>d.warrenClean));
  if(sameContext&&!opts.force)
    return{drawings:existing,restored:true,summary:warrenDrawSummary(existing)};
  if(!opts.force&&warrenClearedFor(a.contextKey))
    return{drawings:[],cleared:true,summary:''};
  let fresh=WarrenCore.buildDrawings(a,state.bars,{
    density:warrenState.density,createdAt:Date.now()});
  /* desenho fixado como do usuário ocupa o mesmo papel (role) e
     preços: redesenhar não cria cópia por cima dele */
  const fixedRoles=new Set(state.drawings
    .filter(d=>d.fixedFromWarren&&d.warrenRole&&
      d.warrenTicker===a.ticker&&d.warrenTf===(a.tf||a.tfLabel))
    .map(d=>d.warrenRole));
  if(fixedRoles.size)
    fresh=fresh.filter(d=>!fixedRoles.has(d.warrenRole));
  if(!fresh.length)
    return{drawings:[],fixed:true,
      summary:'Os desenhos desta análise já estão fixados como seus — nada duplicado.'};
  if(opts.undo!==false)pushUndo();
  state.drawings=WarrenCore.replaceWarrenGroup(state.drawings,fresh);
  state.hideDrawings=false;
  warrenUnmarkCleared(a.contextKey);warrenSaveDrawPrefs();
  /* projeção do painel Padrões duplicaria a do grupo Warren */
  if(fresh.some(d=>d.warrenRole==='pattern')&&state.patternSel>=0){
    state.patternSel=-1;
    if(state.selEl&&state.selEl.kind==='pattern')state.selEl=null;
  }
  if(state.selEl&&state.selEl.kind==='drawing'&&
     !state.drawings[state.selEl.index]){state.selEl=null;state.selDraw=-1;}
  saveDrawings();draw();
  if(opts.select){
    const idx=state.drawings.findIndex(d=>WarrenCore.isWarrenDrawing(d)&&
      /^(plan|cond-long)-entry$/.test(d.warrenRole||''));
    if(idx>=0)selectElement({kind:'drawing',index:idx},
      {controls:false,draw:true});
  }
  const sel=warrenState.density==='simples'
    ?WarrenCore.drawSelection(a,state.bars):null;
  return{drawings:fresh,restored:false,
    summary:warrenDrawSummary(fresh,sel?sel.explanation:'')};
}
function warrenSyncDrawButtons(){
  const group=warrenGroupDrawings();
  const hidden=group.length&&group.every(d=>d.warrenHidden);
  const tg=$('warrenToggleDraw'),cl=$('warrenClearDraw'),fx=$('warrenFixDraw'),
    chip=$('warrenDrawChip');
  if(tg){tg.textContent=hidden?'Mostrar desenhos do Warren':'Ocultar desenhos do Warren';
    tg.disabled=!group.length;}
  if(cl)cl.disabled=!group.length;
  if(fx)fx.disabled=!group.length;
  if(chip)chip.textContent=group.length
    ?group.length+' desenho(s) do Warren no gráfico'+(hidden?' (ocultos)':'')
    :'sem desenhos do Warren neste gráfico';
}
function warrenToggleDrawings(){
  const group=warrenGroupDrawings();if(!group.length)return;
  pushUndo();
  state.drawings=WarrenCore.toggleWarrenGroup(state.drawings);
  saveDrawings();draw();warrenSyncDrawButtons();
  const hidden=warrenGroupDrawings().every(d=>d.warrenHidden);
  warrenPush('assistant','Desenhos do Warren',[hidden
    ?'Ocultei o grupo do Warren IA. Seus desenhos manuais continuam visíveis.'
    :'Mostrei o grupo do Warren IA de novo.']);
}
function warrenClearDrawings(){
  const group=warrenGroupDrawings();if(!group.length)return;
  pushUndo();
  state.drawings=WarrenCore.clearWarrenGroup(state.drawings);
  if(state.selEl&&state.selEl.kind==='drawing'){state.selEl=null;state.selDraw=-1;}
  warrenMarkCleared(warrenState.analysis?warrenState.analysis.contextKey:'');
  warrenSaveDrawPrefs();saveDrawings();syncSelTrash();draw();
  warrenSyncDrawButtons();
  warrenPush('assistant','Desenhos do Warren',[
    'Limpei só os '+group.length+' desenho(s) do Warren IA deste papel/TF. '+
    'Desenhos manuais foram preservados. Ctrl+Z desfaz.']);
}
function warrenFixDrawings(){
  const group=warrenGroupDrawings();if(!group.length)return;
  pushUndo();
  state.drawings=WarrenCore.fixWarrenGroup(state.drawings);
  warrenMarkCleared(warrenState.analysis?warrenState.analysis.contextKey:'');
  warrenSaveDrawPrefs();saveDrawings();draw();warrenSyncDrawButtons();
  warrenPush('assistant','Desenhos fixados',[
    'Fixei os '+group.length+' desenho(s) como seus: reanalisar não vai '+
    'substituí-los. Eles continuam selecionáveis, arrastáveis e apagáveis.']);
}
function warrenMsgHtml(m,idx){
  const who=m.role==='user'?'Você':'Warren IA';
  const title=m.title&&m.role!=='user'
    ?'<p class="warren-msg-title">'+escHtml(m.title)+'</p>':'';
  const body=(m.lines||[m.text||'']).filter(Boolean)
    .map(l=>'<p>'+escHtml(l)+'</p>').join('');
  const ev=(m.evidence||[]).map((e,j)=>
    '<button type="button" class="warren-ev" data-msg="'+idx+
    '" data-ev="'+j+'">'+escHtml(e.label)+'</button>').join('');
  const copy=m.role!=='user'&&idx!=null
    ?'<button type="button" class="warren-copy-msg" data-copy="'+idx+
      '">Copiar resposta</button>':'';
  return '<div class="warren-msg '+m.role+'"><div class="warren-who">'+who+
    (m.ctx?' <span>'+escHtml(m.ctx)+'</span>':'')+'</div>'+title+body+
    (ev?'<div class="warren-evs">'+ev+'</div>':'')+copy+'</div>';
}
function warrenPush(role,title,lines,evidence){
  warrenLoadMsgs();
  const t=state.ticker;
  warrenState.msgs[t]=warrenState.msgs[t]||[];
  const msg={role,title:title||'',lines:lines||[],
    ctx:t+' · '+tfLabelOf(state.tf),at:Date.now()};
  if(evidence&&evidence.length)msg.evidence=evidence;
  warrenState.msgs[t].push(msg);
  warrenState.msgs[t]=warrenState.msgs[t].slice(-40);
  warrenSaveMsgs();
  const box=$('warrenMsgs');
  if(box){box.insertAdjacentHTML('beforeend',
      warrenMsgHtml(msg,warrenState.msgs[t].length-1));
    box.scrollTop=box.scrollHeight;}
  return msg;
}
function warrenAnalysisLines(a){
  if(!a.ok)return[a.summary];
  return a.sections.flatMap(s=>['— '+s.title,...s.lines.filter(Boolean)]);
}
function warrenEnsureAnalysis(force){
  const key=warrenCtxKey();
  if(force||warrenState.key!==key||!warrenState.analysis){
    const a=warrenAnalyze();
    const drawn=warrenApplyDrawings(a,{force:!!force});
    warrenPush('assistant','🆕 Nova análise ('+new Date().toLocaleTimeString('pt-BR')+')',
      [...warrenAnalysisLines(a),drawn?drawn.summary:''].filter(Boolean));
    return a;
  }
  return warrenState.analysis;
}
function warrenBarsForTf(tf){
  if(tf===state.tf)return state.bars;
  const live=state.liveCache[state.ticker+'|'+tf];
  if(live&&live.length)return live;
  const rows=state.data&&state.data.series?state.data.series[tf==='1wk'?'1d':tf]:null;
  if(rows&&rows.length){
    const bars=rows.map(r=>{const b={t:r[0],o:r[1],h:r[2],l:r[3],c:r[4],v:r[5]||0};
      if(isFinite(r[6]))b.n=r[6];return b;});
    return tf==='1wk'?toWeekly(rows):bars;
  }
  const cached=loadImportedCache(state.ticker,tf);
  return cached?cached.bars:[];
}
async function warrenCompareTfs(){
  const entries=TFS.map(([tf,label])=>({tf,label,ticker:state.ticker,
    bars:warrenBarsForTf(tf)}));
  const missing=entries.filter(e=>!e.bars||e.bars.length<30);
  if(missing.length&&!inSnapshot(state.ticker)){
    warrenPush('assistant','Comparando tempos gráficos',
      ['Importando candles reais dos TFs que faltam (Yahoo, delay ~15 min)…']);
    try{await importAllTfs(state.ticker);}catch(e){}
    entries.forEach(e=>{e.bars=warrenBarsForTf(e.tf);});
  }
  const rows=WarrenCore.multiTf(entries);
  const ok=rows.filter(r=>r.ok);
  const buys=ok.filter(r=>r.bias==='comprador').length;
  const sells=ok.filter(r=>r.bias==='vendedor').length;
  warrenPush('assistant','Comparação multi-TF',[
    ...rows.map(r=>r.line),
    ok.length?'Síntese: '+buys+' TF(s) comprador(es), '+sells+' vendedor(es), '+
      (ok.length-buys-sells)+' neutro(s) em '+ok.length+' TF(s) com dado real. '+
      (buys>sells?'Estrutura maior e menor apontam mais para compra.':
       sells>buys?'Estrutura maior e menor apontam mais para venda.':
       'Tempos gráficos divididos — contexto sem consenso.')
      :'Nenhum TF com candles suficientes para comparar.']);
}
function warrenSyncBusy(){
  const btn=$('warrenSend'),input=$('warrenInput');
  if(btn){btn.disabled=warrenState.busy;
    btn.textContent=warrenState.busy?'Analisando…':'Enviar';}
  if(input)input.setAttribute('aria-busy',String(warrenState.busy));
  document.querySelectorAll('[data-warren-q]').forEach(b=>{
    b.disabled=warrenState.busy;});
}
async function warrenAsk(q){
  q=String(q||'').trim();if(!q)return;
  if(warrenState.busy){
    showToast('Warren IA ainda está analisando — aguarde a resposta.');return;}
  warrenState.busy=true;warrenSyncBusy();
  try{
    warrenPush('user','',[q]);
    if(typeof WarrenChatCore!=='undefined'&&
       typeof warrenChatAnswer==='function'){
      const ans=await warrenChatAnswer(q);
      warrenPush('assistant',ans.title,ans.lines,ans.evidence||[]);
      if(typeof warrenChatRenderSuggestions==='function')
        warrenChatRenderSuggestions();
      return;
    }
    const a=warrenState.key===warrenCtxKey()&&warrenState.analysis
      ?warrenState.analysis:warrenAnalyze();
    const intent=WarrenCore.intentOf(q);
    if(intent==='multitf'){await warrenCompareTfs();return;}
    const ans=WarrenCore.answer(q,a);
    let lines=ans.lines;
    if(['fundamento','comprar','analise','plano'].includes(intent)&&
       typeof fundLoad==='function'){
      try{
        const price=state.bars.length?state.bars[state.bars.length-1].c:null;
        const fd=await fundLoad(state.ticker,price);
        lines=intent==='fundamento'?fundLines(fd)
          :[...lines,'— Fundamentos e eventos (semáforo)',...fundLines(fd)];
      }catch(e){/* semáforo é contexto; falha não quebra a análise */}
    }
    if(['analise','plano','comprar','niveis','padrao'].includes(intent)){
      const drawn=warrenApplyDrawings(a,{force:intent==='analise'||intent==='plano'});
      if(drawn&&drawn.summary)lines=[...lines,drawn.summary];
      warrenSyncDrawButtons();
    }
    warrenPush('assistant',ans.title,lines);
  }finally{warrenState.busy=false;warrenSyncBusy();}
}
function warrenApplyIndicators(){
  const wanted=[['ema',8],['ema',21],['ema',80],['vwap',null],['rsi',14],['macd',null]];
  let added=0;
  wanted.forEach(([type,period])=>{
    const exists=state.indInstances.some(x=>x.type===type&&
      (period==null||(x.params&&x.params.period===period)));
    if(exists)return;
    const inst=makeInd(type);
    if(period!=null&&inst.params)inst.params.period=period;
    inst.color=nextIndColor(type,inst.params,state.indInstances);
    state.indInstances.push(inst);added++;
  });
  if(added){saveIndInstances();computeIndicators();draw();
    const legend=$('legend');if(legend)buildControls();}
  warrenPush('assistant','Indicadores sugeridos',[added
    ?'Apliquei '+added+' indicador(es) da leitura: EMA8/21/80, VWAP, RSI e MACD (os que faltavam). Dá para configurar/remover em Indicadores.'
    :'EMA8/21/80, VWAP, RSI e MACD já estão no gráfico — nada duplicado.']);
}
function warrenHighlightLevels(){
  const a=warrenState.key===warrenCtxKey()&&warrenState.analysis
    ?warrenState.analysis:warrenAnalyze();
  const drawn=warrenApplyDrawings(a,{force:true,select:true});
  warrenSyncDrawButtons();
  warrenPush('assistant','Desenhos no gráfico',[drawn&&drawn.summary
    ?drawn.summary
    :'Sem candles/níveis suficientes para desenhar agora — nada foi inventado.']);
}
function openWarren(){
  closeMenus();if(typeof closePopovers==='function')closePopovers();
  if(typeof hideResults==='function')hideResults();
  closeMenus();
  if(state.panel==='warren'){closePanel();return;}
  state.panel='warren';buildControls();
  const input=$('warrenInput');
  if(input&&innerWidth>900)input.focus();
}
function renderWarrenPanel(panel){
  panel.classList.add('warren-panel');
  warrenLoadMsgs();warrenLoadDrawPrefs();
  const key=warrenCtxKey();
  const rendered=panel.dataset.warrenKey;
  /* mesmo contexto já renderizado: não reconstruir (preserva foco/draft) */
  if(rendered===key&&$('warrenMsgs'))return;
  const a=warrenState.key===key&&warrenState.analysis
    ?warrenState.analysis:warrenAnalyze();
  const msgs=warrenState.msgs[state.ticker]||[];
  const lastCtx=msgs.length?msgs[msgs.length-1].ctx:'';
  const needAnalysis=!msgs.length||lastCtx!==state.ticker+' · '+tfLabelOf(state.tf)||
    warrenState.key!==key;
  panel.dataset.warrenKey=key;
  /* abrir/trocar papel ou TF com Warren ativo: desenha a análise no
     gráfico (grupo salvo do mesmo contexto é restaurado como está) */
  const drawn=warrenApplyDrawings(a,{});
  const biasCls=a.bias==='comprador'?'buy':a.bias==='vendedor'?'sell':'flat';
  panel.innerHTML=
    '<button class="panel-close" id="panelClose" aria-label="Fechar Warren IA">✕</button>'+
    '<h2>✨ Warren IA</h2>'+
    '<div class="sub">assistente do FlowGraph — conversa sobre os dados já '+
    'calculados neste aparelho (candles reais Yahoo, delay ~15 min), com '+
    'motor local, <b>sem IA de nuvem e sem tokens</b>: viés com evidências, '+
    'seu desenho, sua posição, backtest salvo e paper, com o semáforo de fundamentos (CVM) abaixo. Pergunta sem dado: '+
    '“não tenho esse dado”. Desenho só entra quando você pede. Sem ordem real.</div>'+
    '<div class="warren-ctx" role="status">'+
      '<span class="warren-chip"><b>'+escHtml(state.ticker)+'</b> · '+tfLabelOf(state.tf)+'</span>'+
      (a.ok?'<span class="warren-chip '+biasCls+'">Viés '+a.bias+' · confiança '+a.confidence+'</span>'+
        '<span class="warren-chip">R$ '+fmt(a.price)+'</span>'
        :'<span class="warren-chip flat">sem dados suficientes</span>')+
      '<span class="warren-chip">último candle '+
        (state.bars.length?fmtFull(state.bars[state.bars.length-1].t):'—')+'</span>'+
      '<span class="warren-chip" id="warrenDrawChip"></span>'+
    '</div>'+
    '<div class="warren-actions">'+
      '<button class="pbtn" id="warrenRefresh">↻ Atualizar análise</button>'+
      '<button class="pbtn" id="warrenCopy">Copiar resumo</button>'+
      '<button class="pbtn" id="warrenInd">Aplicar indicadores</button>'+
      '<button class="pbtn" id="warrenDraw">✏️ Desenhar no gráfico</button>'+
      '<button class="pbtn" id="warrenToggleDraw">Ocultar desenhos do Warren</button>'+
      '<button class="pbtn" id="warrenFixDraw">Fixar como meus desenhos</button>'+
      '<button class="pbtn danger" id="warrenClearDraw">Limpar desenhos do Warren</button>'+
      '<label class="warren-density">Densidade '+
        '<select id="warrenDensity" aria-label="Densidade dos desenhos do Warren">'+
        '<option value="simples"'+(warrenState.density==='simples'?' selected':'')+'>Simples (recomendado)</option>'+
        '<option value="completa"'+(warrenState.density==='completa'?' selected':'')+'>Completa (tudo)</option>'+
        '</select></label>'+
      '<button class="pbtn danger" id="warrenClear">Limpar conversa</button>'+
    '</div>'+
    '<div id="warrenFund"></div>'+
    '<div id="warrenMsgs" class="warren-msgs" role="log" aria-live="polite" '+
      'aria-label="Conversa com o Warren IA">'+
      msgs.map((m,i)=>warrenMsgHtml(m,i)).join('')+'</div>'+
    '<div class="warren-quick" aria-label="Perguntas rápidas">'+
      (typeof warrenChatSuggestions==='function'
        ?warrenChatSuggestions():WARREN_QUICK)
        .map(q=>'<button class="warren-q" data-warren-q="'+escHtml(q)+'">'+
        escHtml(q)+'</button>').join('')+'</div>'+
    '<form id="warrenForm" class="warren-form">'+
      '<label class="warren-sr" for="warrenInput">Pergunte ao Warren IA</label>'+
      '<input id="warrenInput" type="text" maxlength="240" autocomplete="off" '+
        'placeholder="Pergunte: por que esse viés? compara com VALE3…">'+
      '<button type="submit" id="warrenSend">Enviar</button></form>'+
    '<div class="warren-foot">Fontes: candles Yahoo (delay ~15 min) · '+
      'fundamentos CVM · manchetes Google Notícias · '+
      state.bars.length+' candles neste TF · projeção geométrica não é garantia · '+
      'validação é paper com regra congelada.</div>';
  const input=$('warrenInput');
  if(input){input.value=warrenState.drafts[state.ticker]||'';
    input.addEventListener('input',()=>{
      warrenState.drafts[state.ticker]=input.value;
      warrenState.draft=input.value;warrenSaveDrawPrefs();});}
  warrenSyncBusy();
  if(typeof fundMountWarren==='function')fundMountWarren(panel);
  const box=$('warrenMsgs');
  if(needAnalysis){
    warrenPush('assistant','Análise de '+state.ticker+' · '+tfLabelOf(state.tf),
      [...warrenAnalysisLines(a),drawn?drawn.summary:''].filter(Boolean));
  }else if(box)box.scrollTop=box.scrollHeight;
  warrenSyncDrawButtons();
  if(typeof warrenChatBindPanel==='function')warrenChatBindPanel(panel);
  else panel.querySelectorAll('[data-warren-q]').forEach(b=>
    b.onclick=()=>warrenAsk(b.dataset.warrenQ));
  const form=$('warrenForm');
  if(form)form.onsubmit=e=>{e.preventDefault();
    const q=input?input.value:'';
    warrenState.draft='';delete warrenState.drafts[state.ticker];
    warrenSaveDrawPrefs();
    if(input)input.value='';warrenAsk(q);};
  const rf=$('warrenRefresh');
  if(rf)rf.onclick=()=>{warrenState.key='';delete panel.dataset.warrenKey;
    const na=warrenAnalyze();panel.dataset.warrenKey=warrenCtxKey();
    const rd=warrenApplyDrawings(na,{force:true});
    warrenPush('assistant','Análise atualizada',
      [...warrenAnalysisLines(na),rd?rd.summary:''].filter(Boolean));
    buildControls();};
  const cp=$('warrenCopy');
  if(cp)cp.onclick=async()=>{
    const txt='Warren IA — '+state.ticker+' · '+tfLabelOf(state.tf)+'\n'+
      warrenAnalysisLines(warrenState.analysis||a).join('\n');
    try{await navigator.clipboard.writeText(txt);
      cp.textContent='Resumo copiado ✓';}
    catch(e){cp.textContent='Não foi possível copiar';}
    setTimeout(()=>{cp.textContent='Copiar resumo';},2200);};
  const wi=$('warrenInd');if(wi)wi.onclick=()=>warrenApplyIndicators();
  const wd=$('warrenDraw');if(wd)wd.onclick=()=>warrenHighlightLevels();
  const wt=$('warrenToggleDraw');if(wt)wt.onclick=()=>warrenToggleDrawings();
  const wf=$('warrenFixDraw');if(wf)wf.onclick=()=>warrenFixDrawings();
  const wcd=$('warrenClearDraw');if(wcd)wcd.onclick=()=>warrenClearDrawings();
  const wden=$('warrenDensity');
  if(wden)wden.onchange=()=>{warrenState.density=wden.value;
    warrenSaveDrawPrefs();warrenHighlightLevels();};
  const wc=$('warrenClear');
  if(wc)wc.onclick=()=>{warrenState.msgs[state.ticker]=[];warrenSaveMsgs();
    if(typeof warrenChatEvidence!=='undefined')warrenChatEvidence=null;
    if(typeof draw==='function')draw();
    delete panel.dataset.warrenKey;buildControls();};
}
