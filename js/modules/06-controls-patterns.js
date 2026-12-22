/* ---------- controles ---------- */
function activeIndCount(){return state.indInstances.filter(x=>x.visible).length;}
function railBtn(id,label,opts={}){
  return '<div class="railbtn-wrap"><button class="toolbtn'+(opts.on?' on':'')+(opts.danger?' danger':'')+(opts.cls?' '+opts.cls:'')+'" '+
    (opts.attrs||'')+' title="'+label+'" aria-label="'+label+'"'+(opts.pressed!=null?' aria-pressed="'+opts.pressed+'"':'')+
    (opts.disabled?' disabled':'')+'>'+icon(id)+'<span class="tlabel">'+label+'</span></button>'+
    (opts.badge?'<span class="count-badge">'+opts.badge+'</span>':'')+'</div>';
}
/*PATTERN-DETECT-START*/
/* Identificação automática de padrões (comportamento tipo Investing):
   analisa só os candles carregados, com pivôs confirmados por k candles à
   direita. Um padrão só é considerado existente a partir da confirmação do
   último pivô (sem look-ahead); rompimento/invalidação só contam em
   fechamentos posteriores a essa confirmação. A nota é qualidade geométrica
   do desenho, nunca probabilidade de lucro. */
const PATTERN_NAMES={
  pat_hs:'Ombro-cabeça-ombro',pat_ihs:'Ombro-cabeça-ombro invertido',
  pat_double_top:'Topo duplo',pat_double_bottom:'Fundo duplo',
  pat_tri_asc:'Triângulo ascendente',pat_tri_desc:'Triângulo descendente',
  pat_tri_sym:'Triângulo simétrico',pat_wedge_up:'Cunha de alta',
  pat_wedge_down:'Cunha de baixa',pat_flag:'Bandeira',pat_pennant:'Flâmula',
  pat_rect:'Retângulo / consolidação',pat_channel:'Canal',
  pat_cup:'Xícara com alça',pat_cup_inv:'Xícara com alça invertida'};

/* Projeção geométrica a partir dos últimos candles: gatilho, alvo,
   invalidação, horizonte e caminho futuro (índices além do último candle).
   É desenho do padrão projetado, não garantia nem probabilidade. */
function patternProjection(p,bars,atr){
  const n=bars.length,last=bars[n-1],lastIdx=n-1,lastClose=last?last.c:p.boundary;
  const P=p.pts,pr=P.map(q=>q.p);
  const lineAtI=(a,b,i)=>b.i===a.i?a.p:a.p+(b.p-a.p)*(i-a.i)/(b.i-a.i);
  let dir=p.dir,trigger=p.boundary,target=p.target,invalidation=null,height=null;
  if(p.type==='pat_hs'){invalidation=Math.max(pr[0],pr[2]);height=Math.abs(trigger-target);}
  else if(p.type==='pat_ihs'){invalidation=Math.min(pr[0],pr[2]);height=Math.abs(target-trigger);}
  else if(p.type==='pat_double_top'){invalidation=Math.max(pr[1],pr[3])+0.2*(atr||0);height=Math.abs(trigger-target);}
  else if(p.type==='pat_double_bottom'){invalidation=Math.min(pr[1],pr[3])-0.2*(atr||0);height=Math.abs(target-trigger);}
  else if(p.type==='pat_tri_asc'){invalidation=pr[2];height=Math.abs(target-trigger);}
  else if(p.type==='pat_tri_desc'){invalidation=pr[2];height=Math.abs(trigger-target);}
  else if(p.type==='pat_flag'||p.type==='pat_pennant'){invalidation=pr[3];height=Math.abs(target-trigger);}
  else if(p.type==='pat_cup'||p.type==='pat_cup_inv'){invalidation=pr[3];height=Math.abs(target-trigger);}
  else if(p.type==='pat_channel'){
    height=Math.abs(pr[2]-pr[0]);invalidation=pr[1];
    if(target==null)target=trigger+dir*height;
  }else if(p.type==='pat_rect'){
    const top=Math.max(pr[0],pr[1]),bot=Math.min(pr[0],pr[1]);height=top-bot;
    dir=lastClose>=(top+bot)/2?1:-1;
    trigger=dir>0?top:bot;invalidation=dir>0?bot:top;target=trigger+dir*height;
  }else{ /* triângulo simétrico e cunhas: duas linhas convergentes */
    let topA,topB,botA,botB;
    if(p.type==='pat_wedge_up'){botA=P[0];topA=P[1];botB=P[2];topB=P[3];dir=-1;}
    else if(p.type==='pat_wedge_down'){topA=P[0];botA=P[1];topB=P[2];botB=P[3];dir=1;}
    else{topA=P[0];botA=P[1];topB=P[2];botB=P[3];
      const mid=(lineAtI(topA,topB,lastIdx)+lineAtI(botA,botB,lastIdx))/2;
      dir=lastClose>=mid?1:-1;}
    const topNow=lineAtI(topA,topB,lastIdx),botNow=lineAtI(botA,botB,lastIdx);
    height=Math.abs(topA.p-botA.p);
    trigger=dir>0?topNow:botNow;invalidation=dir>0?botNow:topNow;
    target=trigger+dir*height;
  }
  if(!(height>0))height=Math.abs((target!=null?target:trigger)-trigger)||atr||Math.abs(trigger)*0.02;
  if(target==null)target=trigger+dir*height;
  if(invalidation==null)invalidation=trigger-dir*height*0.5;
  const duration=Math.max(6,p.endIdx-p.startIdx+1);
  const distTarget=Math.abs(target-lastClose);
  const horizon=Math.max(8,Math.min(80,Math.round(Math.max(duration*0.4,
    atr>0?distTarget/(0.35*atr):duration*0.4))));
  const trigIdx=lastIdx+Math.max(2,Math.round(horizon*0.25));
  const midIdx=lastIdx+Math.max(3,Math.round(horizon*0.62));
  const endIdx=lastIdx+horizon;
  const broken=p.status==='rompido';
  const confirmPath=[
    {i:lastIdx,p:lastClose,kind:'agora'},
    {i:trigIdx,p:broken?lastClose+(target-lastClose)*0.28:trigger,kind:'gatilho'},
    {i:midIdx,p:trigger+(target-trigger)*0.62-dir*height*0.06,kind:'caminho'},
    {i:endIdx,p:target,kind:'alvo'}];
  const failEnd=invalidation-dir*height*0.45;
  const failPath=[
    {i:lastIdx,p:lastClose,kind:'agora'},
    {i:lastIdx+Math.max(2,Math.round(horizon*0.35)),p:invalidation,kind:'invalidação'},
    {i:lastIdx+Math.max(4,Math.round(horizon*0.7)),p:failEnd,kind:'falha'}];
  const pct=v=>lastClose?(v/lastClose-1)*100:null;
  const reward=Math.abs(target-trigger),risk=Math.abs(trigger-invalidation);
  const missing=p.status==='invalidado'
    ?'Padrão já invalidado pelo fechamento além de R$ '+fmtProj(invalidation)+' — projeção só como referência do que falhou.'
    :broken
      ?'Gatilho já rompido; para a projeção andar, o preço precisa seguir até o alvo sem voltar além da invalidação.'
      :'Falta fechar '+(dir>0?'acima':'abaixo')+' do gatilho de R$ '+fmtProj(trigger)+
        ' ('+fmtProj(Math.abs(pct(trigger)))+'% do preço atual) para confirmar a projeção.';
  return{dir,trigger,target,invalidation,height,horizon,lastIdx,lastClose,
    trigIdx,midIdx,endIdx,confirmPath,failPath,failEnd,missing,
    distTriggerPct:pct(trigger),distTargetPct:pct(target),
    distInvalidationPct:pct(invalidation),
    rewardRisk:risk>0?reward/risk:null,
    targetBand:Math.max(height*0.08,(atr||0)*0.35)};
}
function fmtProj(v){return v==null||!isFinite(v)?'—':
  v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});}
/* Relevância para destacar UM padrão (como o Investing): qualidade
   geométrica + recência + proximidade do preço ao nível-chave + status.
   Invalidado nunca é o destaque se houver formando/rompido. */
function rankPatterns(patterns,bars,atr){
  const n=bars.length,lastClose=n?bars[n-1].c:0;
  patterns.forEach(p=>{
    p.projection=patternProjection(p,bars,atr);
    const age=Math.max(0,n-1-p.endIdx);
    const distKey=atr>0?Math.abs(lastClose-p.projection.trigger)/atr:3;
    const statusBonus=p.status==='formando'?18:p.status==='rompido'?11:-40;
    p.relevance=Math.round(Math.max(0,Math.min(100,
      p.score*0.42+22*Math.exp(-age/45)+18*Math.exp(-distKey/2)+statusBonus)));
  });
  patterns.sort((a,b)=>{
    const ta=a.status==='invalidado'?0:1,tb=b.status==='invalidado'?0:1;
    return tb-ta||b.relevance-a.relevance||b.score-a.score;});
  return patterns;
}
function detectPatterns(bars,opts){
  opts=opts||{};
  const n=bars.length,K=opts.pivotK||3,WIN=opts.window||240;
  const start=Math.max(0,n-WIN);
  const empty={patterns:[],windowStart:start,windowEnd:n-1,pivotK:K,atr:0};
  if(n<40)return empty;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const trs=[];for(let i=Math.max(1,start);i<n;i++){const b=bars[i],p=bars[i-1];
    trs.push(Math.max(b.h-b.l,Math.abs(b.h-p.c),Math.abs(b.l-p.c)));}
  const atr=trs.length?trs.reduce((a,b)=>a+b,0)/trs.length:0;
  if(!(atr>0))return empty;
  empty.atr=atr;
  const pt=i=>({t:bars[i].t,p:bars[i].c,i});
  const ptP=(i,p)=>({t:bars[i].t,p,i});
  /* pivôs fractais confirmados: extremo contra K candles de cada lado */
  const raw=[];
  for(let i=start+K;i<n-K;i++){
    let isH=true,isL=true;
    for(let j=i-K;j<=i+K;j++){if(j===i)continue;
      if(bars[j].h>bars[i].h)isH=false;
      if(bars[j].l<bars[i].l)isL=false;}
    if(isH&&!isL)raw.push({i,kind:'H',p:bars[i].h});
    else if(isL&&!isH)raw.push({i,kind:'L',p:bars[i].l});
  }
  /* alternância mantendo o extremo mais forte */
  let piv=[];
  raw.forEach(q=>{const last=piv[piv.length-1];
    if(last&&last.kind===q.kind){
      if((q.kind==='H'&&q.p>last.p)||(q.kind==='L'&&q.p<last.p))piv[piv.length-1]=q;
    }else piv.push(q);});
  /* remove oscilações menores que 0,3 ATR (ruído) */
  let changed=true;
  while(changed&&piv.length>2){changed=false;
    for(let i=1;i<piv.length;i++){
      if(Math.abs(piv[i].p-piv[i-1].p)<0.3*atr){
        piv.splice(i-1,2);changed=true;break;}}}
  /* realterna após a limpeza */
  const alt=[];piv.forEach(q=>{const last=alt[alt.length-1];
    if(last&&last.kind===q.kind){
      if((q.kind==='H'&&q.p>last.p)||(q.kind==='L'&&q.p<last.p))alt[alt.length-1]=q;
    }else alt.push(q);});
  piv=alt;
  const out=[];
  const recency=endIdx=>15*Math.exp(-Math.max(0,n-1-endIdx)/70);
  const lineAt=(a,b,i)=>b.i===a.i?a.p:a.p+(b.p-a.p)*(i-a.i)/(b.i-a.i);
  function statusOf(dir,boundaryAt,invalAt,confirmedIdx){
    for(let i=Math.max(confirmedIdx+1,0);i<n;i++){
      const c=bars[i].c;
      if(dir>0){if(c>boundaryAt(i)+0.08*atr)return'rompido';
        if(invalAt&&c<invalAt(i)-0.08*atr)return'invalidado';}
      else if(dir<0){if(c<boundaryAt(i)-0.08*atr)return'rompido';
        if(invalAt&&c>invalAt(i)+0.08*atr)return'invalidado';}
      else{const bb=boundaryAt(i);
        if(c>bb[0]+0.08*atr||c<bb[1]-0.08*atr)return'rompido';}
    }
    return'formando';
  }
  function add(type,pts,score,dir,boundaryLabel,boundary,target,confirmedIdx,reason,statusFn){
    const startIdx=Math.min(...pts.map(p=>p.i)),endIdx=Math.max(...pts.map(p=>p.i));
    if(endIdx-startIdx<6||n-1-endIdx>150)return;
    score=Math.round(clamp(score+recency(endIdx),0,100));
    if(score<58)return;
    const status=statusFn?statusFn():statusOf(dir,()=>boundary,null,confirmedIdx);
    out.push({type,name:PATTERN_NAMES[type],pts:pts.map(p=>({t:p.t,p:p.p,i:p.i})),
      score,dir,boundaryLabel,boundary,target,status,startIdx,endIdx,
      confirmedIdx,reason});
  }
  const seq=(i,kinds)=>{const s=piv.slice(i,i+kinds.length);
    return s.length===kinds.length&&s.every((q,j)=>q.kind===kinds[j])?s:null;};
  /* ---- ombro-cabeça-ombro e invertido, xícara (5 pivôs) ---- */
  for(let i=0;i<piv.length;i++){
    let s=seq(i,'HLHLH'.split(''));
    if(s){
      const[ls,n1,head,n2,rs]=s;
      const neckHead=lineAt(n1,n2,head.i),height=head.p-neckHead;
      const shoulderDiff=Math.abs(ls.p-rs.p);
      if(height>=1.2*atr&&head.p>Math.max(ls.p,rs.p)+0.45*atr&&
         shoulderDiff<=0.4*height&&ls.p>n1.p&&rs.p>n2.p&&rs.i-ls.i>=14){
        const neckEnd=lineAt(n1,n2,rs.i),target=neckEnd-height;
        const score=46+18*(1-shoulderDiff/(0.4*height))+
          10*clamp(height/(3*atr),0,1)+
          8*(1-clamp(Math.abs((head.i-ls.i)-(rs.i-head.i))/Math.max(1,rs.i-ls.i),0,1));
        add('pat_hs',[ptP(ls.i,ls.p),ptP(head.i,head.p),ptP(rs.i,rs.p),
          ptP(n1.i,n1.p),ptP(n2.i,n2.p)],score,-1,'Pescoço',neckEnd,target,
          rs.i+K,'cabeça acima dos ombros, ombros parecidos',
          ()=>statusOf(-1,x=>lineAt(n1,n2,x),()=>Math.max(ls.p,rs.p),rs.i+K));
      }
    }
    s=seq(i,'LHLHL'.split(''));
    if(s){
      const[ls,n1,head,n2,rs]=s;
      const neckHead=lineAt(n1,n2,head.i),depth=neckHead-head.p;
      const shoulderDiff=Math.abs(ls.p-rs.p);
      if(depth>=1.2*atr&&head.p<Math.min(ls.p,rs.p)-0.45*atr&&
         shoulderDiff<=0.4*depth&&ls.p<n1.p&&rs.p<n2.p&&rs.i-ls.i>=14){
        const neckEnd=lineAt(n1,n2,rs.i),target=neckEnd+depth;
        const score=46+18*(1-shoulderDiff/(0.4*depth))+
          10*clamp(depth/(3*atr),0,1)+
          8*(1-clamp(Math.abs((head.i-ls.i)-(rs.i-head.i))/Math.max(1,rs.i-ls.i),0,1));
        add('pat_ihs',[ptP(ls.i,ls.p),ptP(head.i,head.p),ptP(rs.i,rs.p),
          ptP(n1.i,n1.p),ptP(n2.i,n2.p)],score,1,'Pescoço',neckEnd,target,
          rs.i+K,'cabeça abaixo dos ombros, ombros parecidos',
          ()=>statusOf(1,x=>lineAt(n1,n2,x),()=>Math.min(ls.p,rs.p),rs.i+K));
      }
    }
    /* xícara com alça invertida: borda, topo arredondado, borda, alça, fim */
    s=seq(i,'LHLHL'.split(''));
    if(s){
      const[rimL,top,rimR,handle,endH]=s;
      const rim=(rimL.p+rimR.p)/2,height=top.p-rim;
      const handleHeight=handle.p-rimR.p,dur=endH.i-rimL.i;
      if(dur>=35&&height>=2*atr&&Math.abs(rimL.p-rimR.p)<=0.3*height&&
         handleHeight>0&&handleHeight<=0.42*height&&endH.p<=rim+0.25*height&&
         top.i-rimL.i>=10&&rimR.i-top.i>=10){
        const mid0=rimL.i+Math.floor((rimR.i-rimL.i)*0.3),
          mid1=rimL.i+Math.ceil((rimR.i-rimL.i)*0.7);
        let sum=0,cnt=0;for(let j=mid0;j<=mid1;j++){sum+=bars[j].c;cnt++;}
        const rounded=cnt?clamp((sum/cnt-rim)/height,0,1):0;
        if(rounded>=0.45){
          const score=54+16*rounded+12*(1-Math.abs(rimL.p-rimR.p)/(0.3*height))+
            10*(1-handleHeight/(0.42*height));
          add('pat_cup_inv',[ptP(rimL.i,rimL.p),ptP(top.i,top.p),ptP(rimR.i,rimR.p),
            ptP(handle.i,handle.p),ptP(endH.i,endH.p)],score,-1,'Borda',rim,
            rim-height,endH.i+K,'bordas parecidas, topo arredondado, alça rasa',
            ()=>statusOf(-1,()=>rim,()=>handle.p,endH.i+K));
        }
      }
    }
    /* xícara com alça aproximada: borda, fundo, borda, alça, fim da alça */
    s=seq(i,'HLHLH'.split(''));
    if(s){
      const[rimL,bot,rimR,handle,endH]=s;
      const rim=(rimL.p+rimR.p)/2,depth=rim-bot.p;
      const handleDepth=rimR.p-handle.p,dur=endH.i-rimL.i;
      if(dur>=35&&depth>=2*atr&&Math.abs(rimL.p-rimR.p)<=0.3*depth&&
         handleDepth>0&&handleDepth<=0.42*depth&&endH.p>=rim-0.25*depth&&
         bot.i-rimL.i>=10&&rimR.i-bot.i>=10){
        /* fundo arredondado: miolo da xícara fica bem abaixo da borda */
        const mid0=rimL.i+Math.floor((rimR.i-rimL.i)*0.3),
          mid1=rimL.i+Math.ceil((rimR.i-rimL.i)*0.7);
        let sum=0,cnt=0;for(let j=mid0;j<=mid1;j++){sum+=bars[j].c;cnt++;}
        const rounded=cnt?clamp((rim-sum/cnt)/depth,0,1):0;
        if(rounded>=0.45){
          const score=54+16*rounded+12*(1-Math.abs(rimL.p-rimR.p)/(0.3*depth))+
            10*(1-handleDepth/(0.42*depth));
          add('pat_cup',[ptP(rimL.i,rimL.p),ptP(bot.i,bot.p),ptP(rimR.i,rimR.p),
            ptP(handle.i,handle.p),ptP(endH.i,endH.p)],score,1,'Borda',rim,
            rim+depth,endH.i+K,'bordas parecidas, fundo arredondado, alça rasa',
            ()=>statusOf(1,()=>rim,()=>handle.p,endH.i+K));
        }
      }
    }
  }
  /* ---- topo/fundo duplo (3 pivôs) ---- */
  for(let i=0;i<piv.length;i++){
    let s=seq(i,['H','L','H']);
    if(s){const[t1,valley,t2]=s,height=(t1.p+t2.p)/2-valley.p;
      if(height>=1.1*atr&&Math.abs(t1.p-t2.p)<=0.35*height&&t2.i-t1.i>=8){
        const before=piv[i-1]&&piv[i-1].kind==='L'?piv[i-1]:{i:t1.i,p:valley.p};
        const score=48+18*(1-Math.abs(t1.p-t2.p)/(0.35*height))+
          10*clamp(height/(3*atr),0,1);
        add('pat_double_top',[ptP(before.i,before.p),ptP(t1.i,t1.p),
          ptP(valley.i,valley.p),ptP(t2.i,t2.p)],score,-1,'Suporte',valley.p,
          valley.p-height,t2.i+K,'dois topos na mesma altura',
          ()=>statusOf(-1,()=>valley.p,()=>Math.max(t1.p,t2.p)+0.2*atr,t2.i+K));
      }}
    s=seq(i,['L','H','L']);
    if(s){const[b1,peak,b2]=s,height=peak.p-(b1.p+b2.p)/2;
      if(height>=1.1*atr&&Math.abs(b1.p-b2.p)<=0.35*height&&b2.i-b1.i>=8){
        const before=piv[i-1]&&piv[i-1].kind==='H'?piv[i-1]:{i:b1.i,p:peak.p};
        const score=48+18*(1-Math.abs(b1.p-b2.p)/(0.35*height))+
          10*clamp(height/(3*atr),0,1);
        add('pat_double_bottom',[ptP(before.i,before.p),ptP(b1.i,b1.p),
          ptP(peak.i,peak.p),ptP(b2.i,b2.p)],score,1,'Resistência',peak.p,
          peak.p+height,b2.i+K,'dois fundos na mesma altura',
          ()=>statusOf(1,()=>peak.p,()=>Math.min(b1.p,b2.p)-0.2*atr,b2.i+K));
      }}
  }
  /* ---- triângulos e cunhas (2 topos + 2 fundos) ---- */
  for(let i=0;i+3<piv.length;i++){
    const s=piv.slice(i,i+4);
    const highs=s.filter(q=>q.kind==='H'),lows=s.filter(q=>q.kind==='L');
    if(highs.length!==2||lows.length!==2)continue;
    const[h1,h2]=highs,[l1,l2]=lows;
    const x0=Math.max(h1.i,l1.i),x1=Math.min(h2.i,l2.i);
    if(x1-x0<6)continue;
    const topSlope=(h2.p-h1.p)/(h2.i-h1.i)/atr;   /* ATR por candle */
    const botSlope=(l2.p-l1.p)/(l2.i-l1.i)/atr;
    const w0=lineAt(h1,h2,x0)-lineAt(l1,l2,x0);
    const w1=lineAt(h1,h2,x1)-lineAt(l1,l2,x1);
    if(w0<1.2*atr||w1<=0||w1>0.92*w0)continue;   /* precisa convergir */
    const shrink=1-w1/w0,mid=(lineAt(h1,h2,x1)+lineAt(l1,l2,x1))/2;
    const base=44+22*clamp(shrink/0.6,0,1)+10*clamp(w0/(4*atr),0,1);
    const flat=v=>Math.abs(v)<=0.035,up=v=>v>0.035,down=v=>v<-0.035;
    const endI=Math.max(h2.i,l2.i);
    if(flat(topSlope)&&up(botSlope)){
      const res=(h1.p+h2.p)/2;
      add('pat_tri_asc',[ptP(l1.i,l1.p),ptP(h1.i,h1.p),ptP(l2.i,l2.p),ptP(h2.i,h2.p)],
        base+8*(1-Math.abs(topSlope)/0.035),1,'Resistência',res,res+w0,endI+K,
        'resistência horizontal, fundos subindo',
        ()=>statusOf(1,()=>res,x=>lineAt(l1,l2,x),endI+K));
    }else if(flat(botSlope)&&down(topSlope)){
      const sup=(l1.p+l2.p)/2;
      add('pat_tri_desc',[ptP(h1.i,h1.p),ptP(l1.i,l1.p),ptP(h2.i,h2.p),ptP(l2.i,l2.p)],
        base+8*(1-Math.abs(botSlope)/0.035),-1,'Suporte',sup,sup-w0,endI+K,
        'suporte horizontal, topos caindo',
        ()=>statusOf(-1,()=>sup,x=>lineAt(h1,h2,x),endI+K));
    }else if(down(topSlope)&&up(botSlope)){
      add('pat_tri_sym',[ptP(h1.i,h1.p),ptP(l1.i,l1.p),ptP(h2.i,h2.p),ptP(l2.i,l2.p)],
        base,0,'Linhas do triângulo',mid,null,endI+K,
        'topos caindo e fundos subindo, amplitude fechando',
        ()=>statusOf(0,x=>[lineAt(h1,h2,x),lineAt(l1,l2,x)],null,endI+K));
    }else if(up(topSlope)&&up(botSlope)&&botSlope>topSlope){
      add('pat_wedge_up',[ptP(l1.i,l1.p),ptP(h1.i,h1.p),ptP(l2.i,l2.p),ptP(h2.i,h2.p)],
        base,0,'Linhas da cunha',mid,null,endI+K,
        'subida convergente (fundos sobem mais que os topos)',
        ()=>statusOf(0,x=>[lineAt(h1,h2,x),lineAt(l1,l2,x)],null,endI+K));
    }else if(down(topSlope)&&down(botSlope)&&topSlope<botSlope){
      add('pat_wedge_down',[ptP(h1.i,h1.p),ptP(l1.i,l1.p),ptP(h2.i,h2.p),ptP(l2.i,l2.p)],
        base,0,'Linhas da cunha',mid,null,endI+K,
        'queda convergente (topos caem mais que os fundos)',
        ()=>statusOf(0,x=>[lineAt(h1,h2,x),lineAt(l1,l2,x)],null,endI+K));
    }
  }
  /* ---- bandeira / flâmula: mastro forte + pausa curta ---- */
  for(let e=start+10;e<n-5;e++){
    for(const poleLen of[6,10,15,22]){
      const s0=e-poleLen;if(s0<start)continue;
      const move=bars[e].c-bars[s0].c;
      if(Math.abs(move)<4*atr)continue;
      let path=0;for(let j=s0+1;j<=e;j++)path+=Math.abs(bars[j].c-bars[j-1].c);
      if(path===0||Math.abs(move)/path<0.72)continue;
      const dir=move>0?1:-1;
      for(const consLen of[6,10,16,24]){
        const c1=e+consLen;if(c1>=n)continue;
        let hi=-Infinity,lo=Infinity,hiA=-Infinity,loA=Infinity,hiB=-Infinity,loB=Infinity;
        const half=e+Math.floor(consLen/2);
        for(let j=e;j<=c1;j++){hi=Math.max(hi,bars[j].h);lo=Math.min(lo,bars[j].l);
          if(j<=half){hiA=Math.max(hiA,bars[j].h);loA=Math.min(loA,bars[j].l);}
          else{hiB=Math.max(hiB,bars[j].h);loB=Math.min(loB,bars[j].l);}}
        const range=hi-lo,retrace=dir>0?(bars[e].c-lo)/move:(hi-bars[e].c)/(-move);
        if(range>0.45*Math.abs(move)||retrace<0.05||retrace>0.5)continue;
        const narrowing=(hiB-loB)<0.75*(hiA-loA);
        const type=narrowing?'pat_pennant':'pat_flag';
        const boundary=dir>0?hi:lo,target=bars[c1].c+move;
        const lowStart=dir>0?lo:hi;
        const score=46+14*clamp(Math.abs(move)/(5*atr),0,1)+
          12*(1-range/(0.45*Math.abs(move)))+8*(1-retrace/0.5);
        add(type,[ptP(s0,bars[s0].c),ptP(e,bars[e].c),ptP(e,lowStart),
          ptP(c1,dir>0?lo:hi)],score,dir,dir>0?'Topo da pausa':'Fundo da pausa',
          boundary,target,c1,dir>0?'mastro de alta e pausa curta':'mastro de baixa e pausa curta',
          ()=>statusOf(dir,()=>boundary,()=>dir>0?lo:hi,c1));
      }
    }
  }
  /* ---- retângulo e canal: janelas recentes com regressão ---- */
  const quantile=(arr,q)=>{const a=[...arr].sort((x,y)=>x-y);
    return a[clamp(Math.floor(q*(a.length-1)),0,a.length-1)];};
  for(const len of[25,35,50,70,100,140]){
    for(const back of[0,8]){
      const e=n-1-back,s0=e-len+1;if(s0<start)continue;
      let sx=0,sy=0,sxx=0,sxy=0;
      for(let j=s0;j<=e;j++){const x=j-s0,y=bars[j].c;sx+=x;sy+=y;sxx+=x*x;sxy+=x*y;}
      const den=len*sxx-sx*sx;if(!den)continue;
      const slope=(len*sxy-sx*sy)/den,inter=(sy-slope*sx)/len;
      const resid=[],highs=[],lows=[];
      for(let j=s0;j<=e;j++){resid.push(bars[j].c-(inter+slope*(j-s0)));
        highs.push(bars[j].h);lows.push(bars[j].l);}
      const sd=Math.sqrt(resid.reduce((a,v)=>a+v*v,0)/len);
      const top=quantile(highs,0.92),bot=quantile(lows,0.08),range=top-bot;
      if(range<1.3*atr)continue;
      const touchesTop=highs.filter(v=>v>=top-0.18*range).length;
      const touchesBot=lows.filter(v=>v<=bot+0.18*range).length;
      const drift=Math.abs(slope)*len;
      if(drift<0.35*range&&sd<0.3*range&&touchesTop>=2&&touchesBot>=2){
        const score=46+14*(1-drift/(0.35*range))+12*(1-sd/(0.3*range))+
          6*clamp(Math.min(touchesTop,touchesBot)/5,0,1);
        add('pat_rect',[ptP(s0,bot),ptP(e,top)],score,0,'Faixa',((top+bot)/2),null,e,
          'preço preso entre suporte e resistência',
          ()=>statusOf(0,()=>[top,bot],null,e));
      }
      if(drift>=1.6*atr&&sd<0.24*range&&touchesTop>=2&&touchesBot>=2){
        const dir=slope>0?1:-1;
        const offHi=quantile(bars.slice(s0,e+1).map((b,j)=>b.h-(inter+slope*j)),0.9);
        const offLo=quantile(bars.slice(s0,e+1).map((b,j)=>b.l-(inter+slope*j)),0.1);
        const baseAt=j=>inter+slope*(j-s0)+(dir>0?offLo:offHi);
        const otherAt=j=>inter+slope*(j-s0)+(dir>0?offHi:offLo);
        const score=46+14*(1-sd/(0.24*range))+10*clamp(drift/(4*atr),0,1)+
          6*clamp(Math.min(touchesTop,touchesBot)/5,0,1);
        add('pat_channel',[ptP(s0,baseAt(s0)),ptP(e,baseAt(e)),ptP(s0,otherAt(s0))],
          score,dir,dir>0?'Canal de alta':'Canal de baixa',otherAt(e),null,e,
          dir>0?'topos e fundos subindo em canal':'topos e fundos caindo em canal',
          ()=>statusOf(0,x=>[Math.max(baseAt(x),otherAt(x)),Math.min(baseAt(x),otherAt(x))],null,e));
      }
    }
  }
  /* dedupe: mesmo tipo com sobreposição forte fica só o melhor */
  out.sort((a,b)=>b.score-a.score);
  const kept=[];
  for(const cand of out){
    if(kept.filter(k=>k.type===cand.type).length>=2)continue;
    const dup=kept.some(k=>{
      const ov=Math.max(0,Math.min(k.endIdx,cand.endIdx)-Math.max(k.startIdx,cand.startIdx));
      const uni=Math.max(k.endIdx,cand.endIdx)-Math.min(k.startIdx,cand.startIdx);
      const ratio=uni>0?ov/uni:0;
      return k.type===cand.type?ratio>0.45:ratio>0.78;});
    if(!dup)kept.push(cand);
    if(kept.length>=10)break;
  }
  rankPatterns(kept,bars,atr);
  return{patterns:kept,windowStart:start,windowEnd:n-1,pivotK:K,atr,pivots:piv};
}
/*PATTERN-DETECT-END*/

