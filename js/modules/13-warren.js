/* ---------- Warren IA: assistente analista do Flow.IA Terminal ----------
   Conceito inspirado em assistentes de análise de plataformas de gráfico,
   mas próprio deste sistema: lê SOMENTE os candles reais já carregados
   (Yahoo, delay ~15 min), o padrão detectado pelo motor da casa e as
   estratégias ativas. Não acessa base/API de terceiros, não inventa
   fundamento, notícia, valuation nem probabilidade. Sem ordem real. */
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
    /* plano geométrico paper */
    let plan=null;
    const atrUse=fin(atrV)&&atrV>0?atrV:price*0.01;
    if(bias==='comprador'){
      const trigger=res?res.price:price+0.5*atrUse;
      let stop=sup?sup.price-0.25*atrUse:price-1.5*atrUse;
      if(stop>=trigger-0.3*atrUse)stop=trigger-1.5*atrUse;
      const risk=trigger-stop,target=trigger+2*risk;
      plan={side:'compra (paper)',trigger,stop,target,risk,
        rr:risk>0?(target-trigger)/risk:null,
        note:'Gatilho no fechamento acima da resistência; stop abaixo do suporte. '+
          'Estudo geométrico — sem ordem real e sem garantia.'};
    }else if(bias==='vendedor'){
      const trigger=sup?sup.price:price-0.5*atrUse;
      let stop=res?res.price+0.25*atrUse:price+1.5*atrUse;
      if(stop<=trigger+0.3*atrUse)stop=trigger+1.5*atrUse;
      const risk=stop-trigger,target=trigger-2*risk;
      plan={side:'venda (paper)',trigger,stop,target,risk,
        rr:risk>0?(trigger-target)/risk:null,
        note:'Gatilho no fechamento abaixo do suporte; stop acima da resistência. '+
          'Estudo geométrico — sem ordem real e sem garantia.'};
    }else{
      plan={side:'aguardar (paper)',trigger:res?res.price:null,stop:sup?sup.price:null,
        target:null,risk:null,rr:null,
        note:'Viés neutro: plano só nasce com fechamento fora da faixa '+
          (sup&&res?'R$ '+f2(sup.price)+'–R$ '+f2(res.price):'atual')+
          '. Dentro da faixa, o risco/retorno geométrico é ruim.'};
    }
    if(pat&&pat.projection&&pat.status!=='invalidado'&&plan&&plan.target!=null){
      plan.patternTarget=pat.projection.target;
      plan.patternTrigger=pat.projection.trigger;
      plan.patternInvalidation=pat.projection.invalidation;
    }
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
      'Lado: '+plan.side+'.',
      plan.trigger!=null?'Gatilho: R$ '+f2(plan.trigger)+'.':'',
      plan.stop!=null?'Stop geométrico: R$ '+f2(plan.stop)+
        (fin(plan.risk)?' (risco de R$ '+f2(plan.risk)+' por papel)':'')+'.':'',
      plan.target!=null?'Alvo: R$ '+f2(plan.target)+
        (fin(plan.rr)?' ('+f2(plan.rr)+'R)':'')+'.':'',
      plan.patternTarget!=null?'Alvo do padrão: R$ '+f2(plan.patternTarget)+
        ' com invalidação em R$ '+f2(plan.patternInvalidation)+'.':'',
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
      pattern:pat,lastTime:lastBar.t,bars:n};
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
    return'analise';
  }
  function sectionLines(a,id){const s=(a.sections||[]).find(x=>x.id===id);
    return s?s.lines.filter(Boolean):[];}
  function answer(q,a){
    const intent=intentOf(q);
    if(!a||!a.ok)return{intent,title:'Warren IA',
      lines:[a?a.summary:'Sem análise disponível agora.']};
    if(intent==='fundamento')return{intent,title:'Base não conectada',
      lines:['Não tenho base fundamentalista, notícias nem preço-alvo de analista conectada neste terminal — não vou inventar esses números.',
        'O que eu leio de verdade são os candles reais carregados (delay ~15 min): tendência, momentum, volume/fluxo, níveis e padrão.',
        a.summary]};
    if(intent==='comprar')return{intent,title:'Vale operar agora?',
      lines:['Não dou recomendação de compra/venda — entrego a leitura técnica para você decidir e validar em paper.',
        a.summary,
        ...sectionLines(a,'plano'),
        'Se for testar, que seja em paper, com a regra congelada e stop definido antes da entrada.']};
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
  return{analyze,answer,intentOf,multiTf,levels,_ema:ema,_rsi:rsi};
})();
/*WARREN-CORE-END*/

/* ---------- UI do Warren IA (painel chat no sidePanel) ---------- */
const WARREN_QUICK=['Analise este gráfico','Está em tendência?',
  'Onde estão suporte e resistência?','Qual o padrão?','Vale comprar agora?',
  'Monte um plano paper','Compare os tempos gráficos'];
const warrenState={msgs:{},key:'',analysis:null,draft:'',busy:false,loaded:false};
function warrenLoadMsgs(){
  if(warrenState.loaded)return;warrenState.loaded=true;
  try{const o=JSON.parse(localStorage.getItem('flowia:warren:msgs')||'{}');
    if(o&&typeof o==='object')warrenState.msgs=o;}catch(e){}
}
function warrenSaveMsgs(){
  try{const out={};
    Object.keys(warrenState.msgs).slice(-12).forEach(k=>{
      out[k]=(warrenState.msgs[k]||[]).slice(-30);});
    localStorage.setItem('flowia:warren:msgs',JSON.stringify(out));}catch(e){}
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
function warrenMsgHtml(m){
  const who=m.role==='user'?'Você':'Warren IA';
  const body=(m.lines||[m.text||'']).filter(Boolean)
    .map(l=>'<p>'+escHtml(l)+'</p>').join('');
  return '<div class="warren-msg '+m.role+'"><div class="warren-who">'+who+
    (m.ctx?' <span>'+escHtml(m.ctx)+'</span>':'')+'</div>'+body+'</div>';
}
function warrenPush(role,title,lines){
  warrenLoadMsgs();
  const t=state.ticker;
  warrenState.msgs[t]=warrenState.msgs[t]||[];
  const msg={role,title:title||'',lines:lines||[],
    ctx:t+' · '+tfLabelOf(state.tf),at:Date.now()};
  warrenState.msgs[t].push(msg);
  warrenState.msgs[t]=warrenState.msgs[t].slice(-40);
  warrenSaveMsgs();
  const box=$('warrenMsgs');
  if(box){box.insertAdjacentHTML('beforeend',warrenMsgHtml(msg));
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
    warrenPush('assistant','Análise atualizada',warrenAnalysisLines(a));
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
async function warrenAsk(q){
  q=String(q||'').trim();if(!q||warrenState.busy)return;
  warrenState.busy=true;
  try{
    warrenPush('user','',[q]);
    const a=warrenState.key===warrenCtxKey()&&warrenState.analysis
      ?warrenState.analysis:warrenAnalyze();
    const intent=WarrenCore.intentOf(q);
    if(intent==='multitf'){await warrenCompareTfs();return;}
    const ans=WarrenCore.answer(q,a);
    warrenPush('assistant',ans.title,ans.lines);
  }finally{warrenState.busy=false;}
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
  const a=warrenState.analysis||warrenAnalyze();
  if(!a.ok||!state.bars.length){
    warrenPush('assistant','Destacar níveis',['Sem candles/níveis para destacar agora.']);return;}
  pushUndo();
  const t=state.bars[state.bars.length-1].t;
  let n=0;
  const add=(price,label)=>{
    if(price==null||!isFinite(price))return;
    if(state.drawings.some(d=>d.type==='hline'&&d.pts[0]&&
       Math.abs(d.pts[0].p-price)<price*0.0005))return;
    state.drawings.push({type:'hline',pts:[{t,p:price}],text:label,
      warren:true});n++;};
  if(a.levels.supports[0])add(a.levels.supports[0].price,'Suporte Warren IA');
  if(a.levels.resistances[0])add(a.levels.resistances[0].price,'Resistência Warren IA');
  if(a.pattern&&a.pattern.projection){
    add(a.pattern.projection.trigger,'Gatilho do padrão');
    add(a.pattern.projection.target,'Alvo geométrico');
    add(a.pattern.projection.invalidation,'Invalidação');
  }
  if(n){saveDrawings();state.hideDrawings=false;draw();}
  else state.undoStack.pop();
  warrenPush('assistant','Níveis no gráfico',[n
    ?'Destaquei '+n+' linha(s) horizontal(is) editável(is): suporte, resistência'+
      (a.pattern?' e gatilho/alvo/invalidação do padrão':'')+
      '. Clique numa linha e Delete apaga; Ctrl+Z desfaz.'
    :'Esses níveis já estão desenhados no gráfico.']);
}
function openWarren(){
  closeMenus();
  if(state.panel==='warren'){closePanel();return;}
  state.panel='warren';buildControls();
  const input=$('warrenInput');
  if(input&&innerWidth>900)input.focus();
}
function renderWarrenPanel(panel){
  panel.classList.add('warren-panel');
  warrenLoadMsgs();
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
  const biasCls=a.bias==='comprador'?'buy':a.bias==='vendedor'?'sell':'flat';
  panel.innerHTML=
    '<button class="panel-close" id="panelClose" aria-label="Fechar Warren IA">✕</button>'+
    '<h2>✨ Warren IA</h2>'+
    '<div class="sub">assistente do Flow.IA Terminal — lê os candles reais carregados '+
    '(Yahoo, delay ~15 min), o padrão detectado e suas estratégias. '+
    'Sem base fundamentalista/notícias e sem ordem real.</div>'+
    '<div class="warren-ctx" role="status">'+
      '<span class="warren-chip"><b>'+escHtml(state.ticker)+'</b> · '+tfLabelOf(state.tf)+'</span>'+
      (a.ok?'<span class="warren-chip '+biasCls+'">Viés '+a.bias+' · confiança '+a.confidence+'</span>'+
        '<span class="warren-chip">R$ '+fmt(a.price)+'</span>'
        :'<span class="warren-chip flat">sem dados suficientes</span>')+
      '<span class="warren-chip">último candle '+
        (state.bars.length?fmtFull(state.bars[state.bars.length-1].t):'—')+'</span>'+
    '</div>'+
    '<div class="warren-actions">'+
      '<button class="pbtn" id="warrenRefresh">↻ Atualizar análise</button>'+
      '<button class="pbtn" id="warrenCopy">Copiar resumo</button>'+
      '<button class="pbtn" id="warrenInd">Aplicar indicadores</button>'+
      '<button class="pbtn" id="warrenLevels">Destacar níveis</button>'+
      '<button class="pbtn danger" id="warrenClear">Limpar conversa</button>'+
    '</div>'+
    '<div id="warrenMsgs" class="warren-msgs" role="log" aria-live="polite" '+
      'aria-label="Conversa com o Warren IA">'+
      msgs.map(warrenMsgHtml).join('')+'</div>'+
    '<div class="warren-quick" aria-label="Perguntas rápidas">'+
      WARREN_QUICK.map(q=>'<button class="warren-q" data-warren-q="'+escHtml(q)+'">'+
        escHtml(q)+'</button>').join('')+'</div>'+
    '<form id="warrenForm" class="warren-form">'+
      '<label class="warren-sr" for="warrenInput">Pergunte ao Warren IA</label>'+
      '<input id="warrenInput" type="text" maxlength="240" autocomplete="off" '+
        'placeholder="Pergunte sobre '+escHtml(state.ticker)+' '+tfLabelOf(state.tf)+'…">'+
      '<button type="submit" id="warrenSend">Enviar</button></form>'+
    '<div class="warren-foot">Fonte: candles reais Yahoo (delay ~15 min) · '+
      state.bars.length+' candles neste TF · projeção geométrica não é garantia · '+
      'validação é paper com regra congelada.</div>';
  const input=$('warrenInput');
  if(input){input.value=warrenState.draft||'';
    input.addEventListener('input',()=>{warrenState.draft=input.value;});}
  const box=$('warrenMsgs');
  if(needAnalysis){
    warrenPush('assistant','Análise de '+state.ticker+' · '+tfLabelOf(state.tf),
      warrenAnalysisLines(a));
  }else if(box)box.scrollTop=box.scrollHeight;
  panel.querySelectorAll('[data-warren-q]').forEach(b=>
    b.onclick=()=>warrenAsk(b.dataset.warrenQ));
  const form=$('warrenForm');
  if(form)form.onsubmit=e=>{e.preventDefault();
    const q=input?input.value:'';warrenState.draft='';
    if(input)input.value='';warrenAsk(q);};
  const rf=$('warrenRefresh');
  if(rf)rf.onclick=()=>{warrenState.key='';delete panel.dataset.warrenKey;
    const na=warrenAnalyze();panel.dataset.warrenKey=warrenCtxKey();
    warrenPush('assistant','Análise atualizada',warrenAnalysisLines(na));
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
  const wl=$('warrenLevels');if(wl)wl.onclick=()=>warrenHighlightLevels();
  const wc=$('warrenClear');
  if(wc)wc.onclick=()=>{warrenState.msgs[state.ticker]=[];warrenSaveMsgs();
    delete panel.dataset.warrenKey;buildControls();};
}
