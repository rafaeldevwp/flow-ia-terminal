/* ---------- estratégias: pool, coloração e execução paper armada ---------- */
/*STRAT-START*/
const STRAT_COLORS=['#FFD166','#FF7A00','#16C784','#F472B6','#38BDF8','#A78BFA','#F43F5E','#A3E635'];
const CLASSIC_STRATS=[
 {id:'classic_ema_cross',name:'Cruzamento de médias (EMA rápida/lenta)',author:'Clássica Profit',status:'experimental',mode:'swing',timeframes:['60m','1d','15m'],
  description:'Compra quando a EMA rápida cruza a lenta para cima; venda no cruzamento contrário (se permitido). Stop em ATR, alvo em R.',
  params:[{key:'rapida',label:'EMA rápida',type:'number',def:9,step:1},{key:'lenta',label:'EMA lenta',type:'number',def:21,step:1},
   {key:'permitirVenda',label:'Permitir venda',type:'bool',def:true},{key:'stopAtr',label:'Stop (× ATR)',type:'number',def:1.5,step:0.1},
   {key:'targetR',label:'Alvo (R)',type:'number',def:2,step:0.1},{key:'maxBars',label:'Saída por tempo (candles)',type:'number',def:30,step:1}],
  signal:(ctx,i,p)=>{const a=ctx.ema(Math.max(2,Math.round(p.rapida))),b=ctx.ema(Math.max(3,Math.round(p.lenta)));
    if(i<1||a[i]==null||b[i]==null||a[i-1]==null||b[i-1]==null)return null;
    if(a[i]>b[i]&&a[i-1]<=b[i-1])return{side:1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'EMA ↑'};
    if(p.permitirVenda&&a[i]<b[i]&&a[i-1]>=b[i-1])return{side:-1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'EMA ↓'};
    return null;}},
 {id:'classic_ifr2',name:'IFR2 clássico (sobrevenda)',author:'Clássica Profit',status:'experimental',mode:'swing',timeframes:['1d','60m'],
  description:'Compra com IFR(2) abaixo do limiar em tendência (acima da MMA200, opcional). Saída por alvo/tempo.',
  params:[{key:'limiar',label:'Limiar IFR2',type:'number',def:5,step:1},{key:'tendencia',label:'Exigir acima da MMA200',type:'bool',def:true},
   {key:'stopAtr',label:'Stop (× ATR)',type:'number',def:1.5,step:0.1},{key:'targetR',label:'Alvo (R)',type:'number',def:1.5,step:0.1},
   {key:'maxBars',label:'Saída por tempo (candles)',type:'number',def:10,step:1}],
  signal:(ctx,i,p)=>{const r=ctx.rsi(2)[i];if(r==null||r>=p.limiar)return null;
    if(p.tendencia){const m=ctx.sma(200)[i];if(m==null||ctx.bars[i].c<=m)return null;}
    return{side:1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'IFR2'};}},
 {id:'classic_macd',name:'MACD — cruzamento da linha de sinal',author:'Clássica Profit',status:'experimental',mode:'swing',timeframes:['60m','1d'],
  description:'Compra no cruzamento do MACD acima do sinal; venda no cruzamento contrário (se permitido).',
  params:[{key:'permitirVenda',label:'Permitir venda',type:'bool',def:true},{key:'stopAtr',label:'Stop (× ATR)',type:'number',def:1.5,step:0.1},
   {key:'targetR',label:'Alvo (R)',type:'number',def:2,step:0.1},{key:'maxBars',label:'Saída por tempo (candles)',type:'number',def:30,step:1}],
  signal:(ctx,i,p)=>{const m=ctx.macd(12,26,9);
    if(i<1||m.line[i]==null||m.signal[i]==null||m.line[i-1]==null||m.signal[i-1]==null)return null;
    if(m.line[i]>m.signal[i]&&m.line[i-1]<=m.signal[i-1])return{side:1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'MACD ↑'};
    if(p.permitirVenda&&m.line[i]<m.signal[i]&&m.line[i-1]>=m.signal[i-1])return{side:-1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'MACD ↓'};
    return null;}},
 {id:'classic_bollinger',name:'Bollinger — reversão à média',author:'Clássica Profit',status:'experimental',mode:'swing',timeframes:['60m','1d'],
  description:'Compra fechando de volta acima da banda inferior; venda de volta abaixo da superior (se permitido).',
  params:[{key:'periodo',label:'Período',type:'number',def:20,step:1},{key:'desvios',label:'Desvios',type:'number',def:2,step:0.1},
   {key:'permitirVenda',label:'Permitir venda',type:'bool',def:true},{key:'stopAtr',label:'Stop (× ATR)',type:'number',def:1.5,step:0.1},
   {key:'targetR',label:'Alvo (R)',type:'number',def:1.5,step:0.1},{key:'maxBars',label:'Saída por tempo (candles)',type:'number',def:20,step:1}],
  signal:(ctx,i,p)=>{const bb=ctx.bollinger(Math.max(5,Math.round(p.periodo)),p.desvios),b=ctx.bars[i],b1=ctx.bars[i-1];
    if(!b1||bb.lower[i]==null||bb.upper[i]==null||bb.lower[i-1]==null||bb.upper[i-1]==null)return null;
    if(b1.c<=bb.lower[i-1]&&b.c>bb.lower[i])return{side:1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'BB reversão ↑'};
    if(p.permitirVenda&&b1.c>=bb.upper[i-1]&&b.c<bb.upper[i])return{side:-1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'BB reversão ↓'};
    return null;}},
 {id:'classic_donchian',name:'Donchian — rompimento de canal',author:'Clássica Profit',status:'experimental',mode:'swing',timeframes:['60m','1d'],
  description:'Compra no fechamento acima da máxima de N candles anteriores; venda abaixo da mínima (se permitido).',
  params:[{key:'periodo',label:'Período do canal',type:'number',def:20,step:1},{key:'permitirVenda',label:'Permitir venda',type:'bool',def:true},
   {key:'stopAtr',label:'Stop (× ATR)',type:'number',def:2,step:0.1},{key:'targetR',label:'Alvo (R)',type:'number',def:2,step:0.1},
   {key:'maxBars',label:'Saída por tempo (candles)',type:'number',def:30,step:1}],
  signal:(ctx,i,p)=>{const n=Math.max(5,Math.round(p.periodo)),hi=ctx.highestPrev(n)[i],lo=ctx.lowestPrev(n)[i],b=ctx.bars[i];
    if(hi==null||lo==null)return null;
    if(b.c>hi)return{side:1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'Donchian ↑'};
    if(p.permitirVenda&&b.c<lo)return{side:-1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'Donchian ↓'};
    return null;}},
 {id:'classic_stoch',name:'Estocástico — cruzamento em sobrevenda/sobrecompra',author:'Clássica Profit',status:'experimental',mode:'ambos',timeframes:['60m','15m','1d'],
  description:'Compra no cruzamento %K>%D vindo de sobrevenda; venda no cruzamento contrário vindo de sobrecompra (se permitido).',
  params:[{key:'sobrevenda',label:'Sobrevenda',type:'number',def:20,step:1},{key:'sobrecompra',label:'Sobrecompra',type:'number',def:80,step:1},
   {key:'permitirVenda',label:'Permitir venda',type:'bool',def:true},{key:'stopAtr',label:'Stop (× ATR)',type:'number',def:1.5,step:0.1},
   {key:'targetR',label:'Alvo (R)',type:'number',def:2,step:0.1},{key:'maxBars',label:'Saída por tempo (candles)',type:'number',def:30,step:1}],
  signal:(ctx,i,p)=>{const st=ctx.stoch();
    if(i<1||st.k[i]==null||st.d[i]==null||st.k[i-1]==null||st.d[i-1]==null)return null;
    if(st.k[i]>st.d[i]&&st.k[i-1]<=st.d[i-1]&&st.k[i-1]<=p.sobrevenda)return{side:1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'Estoc. ↑'};
    if(p.permitirVenda&&st.k[i]<st.d[i]&&st.k[i-1]>=st.d[i-1]&&st.k[i-1]>=p.sobrecompra)return{side:-1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'Estoc. ↓'};
    return null;}},
 {id:'classic_rsi',name:'RSI — saída de sobrevenda/sobrecompra',author:'Clássica Profit',status:'experimental',mode:'swing',timeframes:['60m','1d'],
  description:'Compra quando o RSI cruza para cima saindo da sobrevenda; venda ao sair da sobrecompra (se permitido).',
  params:[{key:'periodo',label:'Período RSI',type:'number',def:14,step:1},{key:'sobrevenda',label:'Sobrevenda',type:'number',def:30,step:1},
   {key:'sobrecompra',label:'Sobrecompra',type:'number',def:70,step:1},{key:'permitirVenda',label:'Permitir venda',type:'bool',def:true},
   {key:'stopAtr',label:'Stop (× ATR)',type:'number',def:1.5,step:0.1},{key:'targetR',label:'Alvo (R)',type:'number',def:2,step:0.1},
   {key:'maxBars',label:'Saída por tempo (candles)',type:'number',def:30,step:1}],
  signal:(ctx,i,p)=>{const r=ctx.rsi(Math.max(2,Math.round(p.periodo)));
    if(i<1||r[i]==null||r[i-1]==null)return null;
    if(r[i-1]<=p.sobrevenda&&r[i]>p.sobrevenda)return{side:1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'RSI ↑'};
    if(p.permitirVenda&&r[i-1]>=p.sobrecompra&&r[i]<p.sobrecompra)return{side:-1,stopAtr:p.stopAtr,targetR:p.targetR,maxBars:p.maxBars,note:'RSI ↓'};
    return null;}}
];
function allStrategies(){
  const pool=(typeof LabStrategies!=='undefined'&&LabStrategies.STRATEGIES)?LabStrategies.STRATEGIES:[];
  return pool.map(s=>({...s,group:'Pool do Laboratório'})).concat(
    CLASSIC_STRATS.map(s=>({...s,group:'Clássicas do Profit'})));
}
const stratDef=id=>allStrategies().find(s=>s.id===id)||null;
function defaultStratParams(def){const o={};(def.params||[]).forEach(p=>o[p.key]=p.def);return o;}
let stratUid=1;
function makeStrat(stratId){
  const def=stratDef(stratId);
  return{uid:'s'+(stratUid++),stratId,params:defaultStratParams(def),mode:'color',
    color:STRAT_COLORS[state.stratInstances.length%STRAT_COLORS.length],
    visible:true,armed:false,sound:true,costPct:0.10};
}
function loadStratInstances(){
  try{const raw=JSON.parse(localStorage.getItem('grafico-pro:estrategias')||'null');
    if(Array.isArray(raw))state.stratInstances=raw.filter(x=>x&&stratDef(x.stratId)).map(x=>{
      const def=stratDef(x.stratId);
      return{...makeStrat(x.stratId),...x,params:{...defaultStratParams(def),...(x.params||{})}};});
    state.stratInstances.forEach(x=>{const n=parseInt(String(x.uid).slice(1));if(n>=stratUid)stratUid=n+1;});
  }catch(e){state.stratInstances=[];}
  try{const l=JSON.parse(localStorage.getItem('grafico-pro:estrategias-log')||'[]');state.stratLog=Array.isArray(l)?l.filter(x=>x&&x.ticker).slice(0,100):[];}catch(e){state.stratLog=[];}
  try{const s=JSON.parse(localStorage.getItem('grafico-pro:estrategias-vistos')||'{}');state.stratSeen=s&&typeof s==='object'?s:{};}catch(e){state.stratSeen={};}
}
function saveStratInstances(){safeSet('grafico-pro:estrategias',state.stratInstances,'as estratégias');}
function saveStratLog(){const seen=Object.fromEntries(Object.entries(state.stratSeen).slice(-300));
  safeSet('grafico-pro:estrategias-log',state.stratLog.slice(0,100),'o log paper');
  safeSet('grafico-pro:estrategias-vistos',seen,'os sinais vistos');}
const activeStratCount=()=>state.stratInstances.filter(x=>x.visible).length;
function tfLabelOf(tf){return (TFS.find(x=>x[0]===tf)||[tf,tf])[1];}
function stratTfOk(def){return !def.timeframes||def.timeframes.includes(state.tf);}
function computeStrategies(){
  state.stratResults={};
  if(!state.bars.length||typeof LabEngine==='undefined')return;
  let context=null;
  try{context=LabEngine.buildContext(state.bars);}catch(e){}
  state.stratInstances.forEach(inst=>{
    const def=stratDef(inst.stratId);if(!def)return;
    try{
      const r=LabEngine.runBacktest(state.bars,def,{params:inst.params,
        costPct:inst.costPct==null?0.10:inst.costPct,context});
      r.trades.forEach(t=>{t.open=(t.reason==='fim'&&t.exitIdx===state.bars.length-1);});
      if(inst.stratId==='flowia'&&LabStrategies.flowScoreSeries)
        r.flow=LabStrategies.flowScoreSeries(context,inst.params);
      state.stratResults[inst.uid]=r;
    }catch(e){state.stratResults[inst.uid]={trades:[],metrics:{ops:0,netR:0,winRate:0}};}
  });
  checkArmedSignals();
}
function flowBandColor(f){
  if(!f||f.score==null)return null;
  const sc=f.score;
  if(f.side===-1)return sc>=80?'#FF1744':sc>=70?'#F43F5E':sc>=55?'#FB923C':sc>=45?'#FACC15':'#64748B';
  return sc>=80?'#00E676':sc>=70?'#16C784':sc>=55?'#A3E635':sc>=45?'#FACC15':'#64748B';
}
function flowBandLabel(sc){
  return sc==null?'sem score':sc>=80?'fluxo forte':sc>=70?'fluxo comprador/vendedor':
    sc>=55?'fluxo moderado':sc>=45?'fluxo neutro':'fluxo fraco';
}
function stratCovers(inst,i){
  if(!inst||!inst.visible)return false;
  const r=state.stratResults[inst.uid];if(!r)return false;
  if(inst.stratId==='flowia'&&inst.mode==='color'&&r.flow)
    return !!(r.flow[i]&&r.flow[i].score!=null);
  return (r.trades||[]).some(t=>i>=t.entryIdx&&i<=t.exitIdx);
}
function stratColorAt(i){
  let col=null;
  state.stratInstances.forEach(inst=>{
    if(!inst.visible)return;
    const r=state.stratResults[inst.uid];if(!r)return;
    if(inst.stratId==='flowia'&&inst.mode==='color'&&r.flow){
      const c=flowBandColor(r.flow[i]);if(c)col=c;return;
    }
    r.trades.forEach(t=>{if(i>=t.entryIdx&&i<=t.exitIdx)col=inst.color;});
  });
  return col;
}
function drawStrategyMarks(start,end,X,Y,bw){
  state.stratInstances.forEach(inst=>{
    if(!inst.visible)return;
    const r=state.stratResults[inst.uid];if(!r)return;
    r.trades.forEach(t=>{
      const tri=(idx,price,up,label)=>{
        if(idx<start||idx>=end)return;
        const x=X(idx),y=Y(price)+(up?12:-12);
        ctx.fillStyle=inst.color;ctx.beginPath();
        if(up){ctx.moveTo(x,y-6);ctx.lineTo(x-5,y+3);ctx.lineTo(x+5,y+3);}
        else{ctx.moveTo(x,y+6);ctx.lineTo(x-5,y-3);ctx.lineTo(x+5,y-3);}
        ctx.closePath();ctx.fill();
        ctx.font='700 9px Inter,sans-serif';ctx.textAlign='center';
        ctx.fillText(label,x,y+(up?13:-8));};
      tri(t.entryIdx,t.side===1?state.bars[t.entryIdx].l:state.bars[t.entryIdx].h,t.side===1,t.side===1?'C':'V');
      if(!t.open)tri(t.exitIdx,t.side===1?state.bars[t.exitIdx].h:state.bars[t.exitIdx].l,t.side!==1,'×');
      if(inst.mode==='exec'&&inst.armed&&t.open){
        ctx.save();ctx.setLineDash([5,4]);ctx.lineWidth=1.2;
        [[t.stop,'#FF3B5C','stop'],[t.target,'#16C784','alvo']].forEach(([v,c,lb])=>{
          if(v==null)return;const y=Y(v);
          ctx.strokeStyle=c;ctx.beginPath();ctx.moveTo(X(t.entryIdx),y);
          ctx.lineTo(geom.plotW,y);ctx.stroke();
          ctx.fillStyle=c;ctx.font='700 10px JetBrains Mono,monospace';ctx.textAlign='right';
          ctx.fillText(lb+' '+fmt(v),geom.plotW-4,y-4);});
        ctx.restore();ctx.lineWidth=1;
      }
    });
  });
}
function beepStrat(){
  try{const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    const ac=new AC(),o=ac.createOscillator(),g=ac.createGain();
    o.frequency.value=880;o.type='sine';g.gain.value=0.12;
    o.connect(g);g.connect(ac.destination);o.start();
    g.gain.exponentialRampToValueAtTime(0.0001,ac.currentTime+0.35);
    o.stop(ac.currentTime+0.4);}catch(e){}
}
let stratToastTimer=null;
function showStratToast(html){
  const t=$('stratToast');if(!t)return;
  t.innerHTML=html;t.hidden=false;
  clearTimeout(stratToastTimer);
  stratToastTimer=setTimeout(()=>{t.hidden=true;},9000);
  t.onclick=()=>{t.hidden=true;};
}
function checkArmedSignals(){
  if(!state.bars.length)return;
  state.stratInstances.forEach(inst=>{
    if(!inst.armed||inst.mode!=='exec')return;
    const r=state.stratResults[inst.uid];if(!r||!r.trades.length)return;
    const t=r.trades[r.trades.length-1];
    if(t.signalIdx<state.bars.length-3)return; /* só sinal recente dos dados atuais */
    const key=[state.ticker,state.tf,inst.uid,t.signalTime].join('|');
    if(state.stratSeen[key])return;
    state.stratSeen[key]=Date.now();
    const def=stratDef(inst.stratId);
    const ev={at:Date.now(),ticker:state.ticker,tf:state.tf,strat:def?def.name:inst.stratId,
      side:t.side,signalTime:t.signalTime,entry:t.entry,stop:t.stop,target:t.target,note:t.note||''};
    state.stratLog.unshift(ev);state.stratLog=state.stratLog.slice(0,100);
    saveStratLog();
    showStratToast('<b>⚡ Sinal paper — '+(t.side===1?'COMPRA':'VENDA')+' '+state.ticker+' '+tfLabelOf(state.tf)+'</b><br>'+
      escHtml(ev.strat)+(t.note?' · '+escHtml(t.note):'')+'<br>Entrada ref. R$ '+fmt(t.entry)+
      ' · stop '+(t.stop==null?'—':'R$ '+fmt(t.stop))+' · alvo '+(t.target==null?'—':'R$ '+fmt(t.target))+
      '<br><span style="color:#B7F4D8">Execução paper armada, dados com delay ~15 min. Sem ordem real.</span>');
    if(inst.sound)beepStrat();
  });
}
function stratStatusChip(def){
  const map={aprovada:'APROVADA',promissora:'PROMISSORA',experimental:'EXPERIMENTAL',reprovada:'REPROVADA'};
  return map[def.status]||String(def.status||'').toUpperCase();
}
function renderStratPanel(panel){
  const groups={};
  allStrategies().forEach(def=>{(groups[def.group]=groups[def.group]||[]).push(def);});
  const armed=state.stratInstances.filter(x=>x.armed);
  const paperRows=[];
  state.stratInstances.filter(x=>x.mode==='exec').forEach(inst=>{
    const def=stratDef(inst.stratId),r=state.stratResults[inst.uid];
    (r?r.trades.slice(-4):[]).forEach(t=>paperRows.push({inst,def,t}));
  });
  paperRows.sort((a,b)=>b.t.entryTime-a.t.entryTime);
  panel.innerHTML='<button class="panel-close" id="panelClose" aria-label="Fechar estratégias">✕</button>'+
    '<h2>Estratégias</h2><div class="sub">Como os indicadores: adicione do pool, ⚙ configura modo e parâmetros. '+
    '<b>Coloração</b> só colore os candles. <b>Execução</b> fica armada e registra o sinal em paper.</div>'+
    (armed.length?'<div class="warn-box" style="border-color:#14532D;background:#052E16;color:#B7F4D8">● <b>'+armed.length+
      ' estratégia(s) ARMADA(S)</b> em execução paper. Dados com delay ~15 min, atualizados automaticamente: não é streaming e <b>não envia ordem real</b>.</div>'
      :'<div class="warn-box">Dados com delay ~15 min, atualizados automaticamente: a execução paper avalia a cada atualização, não é streaming e <b>não envia ordem real</b>.</div>')+
    '<div class="group">Ativas no gráfico</div>'+
    (state.stratInstances.length?state.stratInstances.map(inst=>{
      const def=stratDef(inst.stratId),r=state.stratResults[inst.uid];
      const m=r?r.metrics:null;
      return '<div class="ind-active'+(inst.visible?'':' off')+(isSel('strategy',inst.uid)?' sel':'')+'" data-strat-row="'+inst.uid+'" role="button" tabindex="0" aria-pressed="'+isSel('strategy',inst.uid)+'" title="Clique para selecionar · Delete exclui">'+
      '<span class="dot" style="width:10px;height:10px;border-radius:3px;background:'+inst.color+';flex:0 0 auto"></span>'+
      '<span class="nm">'+escHtml(def?def.name:inst.stratId)+
      '<span class="strat-meta">'+(m?m.ops+' ops · '+fmt(m.netR)+'R líq. · custo '+fmt(inst.costPct,2)+'%':'—')+
      (inst.stratId==='flowia'&&r&&r.flow&&r.flow.length&&r.flow[r.flow.length-1]&&r.flow[r.flow.length-1].score!=null?
        ' · score agora '+Math.round(r.flow[r.flow.length-1].score)+'/100 ('+flowBandLabel(r.flow[r.flow.length-1].score)+')':'')+
      (def&&!stratTfOk(def)?' · ⚠ TF indicado '+(def.timeframes||[]).map(tfLabelOf).join('/'):'')+'</span></span>'+
      '<span class="mode-chip '+(inst.armed?'armed':inst.mode==='exec'?'exec':'')+'">'+
        (inst.armed?'● ARMADA':inst.mode==='exec'?'EXECUÇÃO':'COLORAÇÃO')+'</span>'+
      '<button class="mini" data-strat-arm="'+inst.uid+'" title="'+(inst.armed?'Desarmar':'Armar execução paper')+'" aria-label="'+(inst.armed?'Desarmar':'Armar')+'">'+(inst.armed?'⏸':'▶')+'</button>'+
      '<button class="mini" data-strat-cfg="'+inst.uid+'" title="Configurar" aria-label="Configurar estratégia">⚙</button>'+
      '<button class="mini" data-strat-eye="'+inst.uid+'" title="'+(inst.visible?'Ocultar':'Mostrar')+'" aria-label="Alternar visibilidade">'+(inst.visible?'👁':'—')+'</button>'+
      '<button class="mini" data-strat-del="'+inst.uid+'" title="Remover" aria-label="Remover estratégia">✕</button></div>';}).join('')
      :'<div class="empty">Nenhuma estratégia ativa. Adicione do pool abaixo.</div>')+
    (armed.length?'<div class="panel-actions"><button class="pbtn danger" id="stratDisarmAll">Desarmar todas</button></div>':'')+
    Object.entries(groups).map(([g,items])=>'<div class="group">Adicionar · '+g+'</div>'+
      items.map(def=>'<button class="ind-item" data-strat-add="'+def.id+'">'+
        '<span class="dot"></span><span>'+escHtml(def.name)+
        '<span class="strat-meta">'+stratStatusChip(def)+' · TF '+(def.timeframes||[]).map(tfLabelOf).join('/')+
        (stratTfOk(def)?'':' · ⚠ fora do TF atual')+'</span></span>'+
        '<span class="st">+ Adicionar</span></button>').join('')).join('')+
    '<div class="group">Operações paper (execução) · '+state.ticker+' '+tfLabelOf(state.tf)+'</div>'+
    (paperRows.length?paperRows.slice(0,8).map(({inst,def,t})=>
      '<div class="log-row"><b style="color:'+inst.color+'">'+(t.side===1?'COMPRA':'VENDA')+'</b> '+
      escHtml(def?def.name:inst.stratId)+(t.note?' · '+escHtml(t.note):'')+
      ' — '+(t.open?'<b style="color:#FFD9A8">ABERTA</b>':'fechada ('+escHtml(t.reason)+')')+
      ' · <b>'+(t.netR>=0?'+':'')+fmt(t.netR)+'R</b>'+(t.open?' (parcial no último candle)':'')+
      '<div class="meta">sinal '+fmtDate(t.signalTime,state.tf)+' · entrada R$ '+fmt(t.entry)+
      ' · stop '+(t.stop==null?'—':'R$ '+fmt(t.stop))+' · alvo '+(t.target==null?'—':'R$ '+fmt(t.target))+
      ' · saída R$ '+fmt(t.exit)+' · custo '+fmt(t.costR)+'R</div></div>').join('')
      :'<div class="empty">Nenhuma operação paper aqui. Adicione uma estratégia, configure como Execução e arme com ▶.</div>')+
    (state.stratLog.length?'<div class="group">Eventos registrados (armadas)</div>'+
      state.stratLog.slice(0,6).map(ev=>'<div class="log-row"><b>'+(ev.side===1?'COMPRA':'VENDA')+' '+escHtml(ev.ticker)+' '+
        tfLabelOf(ev.tf)+'</b> · '+escHtml(ev.strat)+(ev.note?' · '+escHtml(ev.note):'')+
        '<div class="meta">sinal '+fmtFull(ev.signalTime)+' · entrada R$ '+fmt(ev.entry)+
        ' · stop '+(ev.stop==null?'—':'R$ '+fmt(ev.stop))+' · alvo '+(ev.target==null?'—':'R$ '+fmt(ev.target))+'</div></div>').join(''):'');
  panel.querySelectorAll('[data-strat-row]').forEach(row=>{
    row.onclick=e=>{if(e.target.closest('button'))return;
      selectElement({kind:'strategy',uid:row.dataset.stratRow});};
    row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();
      selectElement({kind:'strategy',uid:row.dataset.stratRow});}};});
  panel.querySelectorAll('[data-strat-add]').forEach(b=>b.onclick=()=>{
    const inst=makeStrat(b.dataset.stratAdd);
    state.stratInstances.push(inst);
    saveStratInstances();computeStrategies();
    selectElement({kind:'strategy',uid:inst.uid});});
  panel.querySelectorAll('[data-strat-cfg]').forEach(b=>b.onclick=()=>{
    state.stratConfigUid=b.dataset.stratCfg;state.panel='stratcfg';
    selectElement({kind:'strategy',uid:b.dataset.stratCfg});});
  panel.querySelectorAll('[data-strat-eye]').forEach(b=>b.onclick=()=>{
    const inst=state.stratInstances.find(x=>x.uid===b.dataset.stratEye);
    if(inst){inst.visible=!inst.visible;saveStratInstances();buildControls();draw();}});
  panel.querySelectorAll('[data-strat-del]').forEach(b=>b.onclick=()=>
    deleteStrategy(b.dataset.stratDel));
  panel.querySelectorAll('[data-strat-arm]').forEach(b=>b.onclick=()=>{
    const inst=state.stratInstances.find(x=>x.uid===b.dataset.stratArm);
    if(!inst)return;
    if(inst.armed){inst.armed=false;}
    else{inst.mode='exec';inst.armed=true;inst.visible=true;}
    saveStratInstances();computeStrategies();buildControls();draw();});
  const da=$('stratDisarmAll');if(da)da.onclick=()=>{
    state.stratInstances.forEach(x=>x.armed=false);
    saveStratInstances();buildControls();draw();};
}
function renderStratCfgPanel(panel){
  const inst=state.stratInstances.find(x=>x.uid===state.stratConfigUid);
  if(!inst){state.panel='strat';renderPanel();return;}
  const def=stratDef(inst.stratId);
  const draft=JSON.parse(JSON.stringify(inst));
  const rows=(def.params||[]).map(pr=>{
    if(pr.type==='select')return '<div class="cfg-row"><label>'+escHtml(pr.label)+'</label><select data-sp="'+pr.key+'">'+
      pr.options.map(o=>'<option value="'+escHtml(o.value)+'"'+(draft.params[pr.key]===o.value?' selected':'')+'>'+escHtml(o.label)+'</option>').join('')+'</select></div>';
    if(pr.type==='bool')return '<div class="cfg-row"><label>'+escHtml(pr.label)+'</label><input type="checkbox" data-sp="'+pr.key+'"'+(draft.params[pr.key]?' checked':'')+'></div>';
    return '<div class="cfg-row"><label>'+escHtml(pr.label)+'</label><input type="number" data-sp="'+pr.key+
      '" value="'+draft.params[pr.key]+'" step="'+(pr.step||0.1)+'"></div>';
  }).join('');
  panel.innerHTML='<button class="panel-close" id="panelClose" aria-label="Fechar configuração">✕</button>'+
    '<h2>Configurar estratégia</h2><div class="sub">'+escHtml(def.name)+' · '+stratStatusChip(def)+
    ' · TF indicado '+(def.timeframes||[]).map(tfLabelOf).join('/')+'</div>'+
    (stratTfOk(def)?'':'<div class="warn-box">⚠ Você está em '+tfLabelOf(state.tf)+', fora do TF indicado desta estratégia. Ela roda mesmo assim, mas o resultado não é o do teste original.</div>')+
    '<div class="sub">'+escHtml(def.description||'')+'</div>'+
    '<div class="cfg-row"><label>Modo</label><select id="stratMode">'+
      '<option value="color"'+(draft.mode==='color'?' selected':'')+'>Coloração (só colore)</option>'+
      '<option value="exec"'+(draft.mode==='exec'?' selected':'')+'>Execução paper (armar)</option></select></div>'+
    rows+
    '<div class="cfg-row"><label>Cor</label><input type="color" id="stratColor" value="'+draft.color+'"></div>'+
    '<div class="cfg-row"><label>Custo ida+volta (%)</label><input type="number" id="stratCost" value="'+draft.costPct+'" step="0.01" min="0" max="2"></div>'+
    '<div class="cfg-row"><label>Visível</label><input type="checkbox" id="stratVisible"'+(draft.visible?' checked':'')+'></div>'+
    '<div class="cfg-row"><label>Alerta sonoro ao sinal</label><input type="checkbox" id="stratSound"'+(draft.sound?' checked':'')+'></div>'+
    '<div class="warn-box">Execução = paper armada sobre dados com delay ~15 min, avaliada a cada atualização automática. <b>Sem ordem real.</b></div>'+
    '<div class="panel-actions"><button class="pbtn" id="stratCfgCancel">Cancelar</button>'+
    '<button class="pbtn" id="stratCfgReset">Padrão</button>'+
    '<button class="pbtn confirm" id="stratCfgApply" style="background:var(--acc);border-color:var(--acc);color:#03263D">Aplicar</button></div>'+
    '<div class="panel-actions"><button class="pbtn" id="stratCfgArm">'+(inst.armed?'⏸ Desarmar':'▶ Armar execução paper')+'</button>'+
    '<button class="pbtn danger" id="stratCfgRemove">Remover</button></div>';
  const readDraft=()=>{
    panel.querySelectorAll('[data-sp]').forEach(el=>{
      const pr=(def.params||[]).find(x=>x.key===el.dataset.sp);
      draft.params[el.dataset.sp]=pr.type==='bool'?el.checked:
        pr.type==='select'?el.value:(parseFloat(el.value)!=null&&isFinite(parseFloat(el.value))?parseFloat(el.value):pr.def);});
    draft.mode=$('stratMode').value;
    draft.color=$('stratColor').value;
    draft.costPct=Math.max(0,Math.min(2,parseFloat($('stratCost').value)||0));
    draft.visible=$('stratVisible').checked;
    draft.sound=$('stratSound').checked;
    if(draft.mode!=='exec')draft.armed=false;};
  $('stratCfgApply').onclick=()=>{readDraft();Object.assign(inst,draft);
    saveStratInstances();computeStrategies();state.panel='strat';buildControls();draw();};
  $('stratCfgCancel').onclick=()=>{state.panel='strat';buildControls();};
  $('stratCfgReset').onclick=()=>{inst.params=defaultStratParams(def);inst.mode='color';inst.armed=false;
    inst.costPct=0.10;inst.visible=true;saveStratInstances();computeStrategies();buildControls();draw();};
  $('stratCfgArm').onclick=()=>{readDraft();Object.assign(inst,draft);
    if(inst.armed)inst.armed=false;else{inst.mode='exec';inst.armed=true;inst.visible=true;}
    saveStratInstances();computeStrategies();state.panel='strat';buildControls();draw();};
  $('stratCfgRemove').onclick=()=>{state.panel='strat';deleteStrategy(inst.uid);};
}
/*STRAT-END*/

function buildControls(){
  syncSelTrash();
  $('tfs').innerHTML=TFS.map(([tf,label])=>'<button data-tf="'+tf+'" class="'+(tf===state.tf?'on':'')+'" aria-pressed="'+(tf===state.tf)+'">'+label+'</button>').join('');
  $('tfs').querySelectorAll('button').forEach(b=>b.onclick=()=>applyTf(b.dataset.tf));
  const rail=$('toolrail'),nd=state.drawings.length;
  const railScroll=rail.scrollTop;
  rail.innerHTML=
    TOOL_CATS.map(([cat,label,tools])=>{
      if(cat==='patterns'){
        const active=state.panel==='patterns'||tools.includes(state.tool);
        return railBtn('patterns','Padrões — identificar no gráfico atual',
          {on:active,pressed:state.panel==='patterns',
           attrs:'data-patterns="1" aria-haspopup="true" aria-expanded="'+(state.panel==='patterns')+'"',
           badge:state.patternScan&&state.patternScan.patterns.length?state.patternScan.patterns.length:''});
      }
      const last=tools.includes(state.tool)?state.tool:(state.toolLast[cat]||tools[0]);
      const active=tools.includes(state.tool);
      return railBtn(toolDef(last).icon,label+' — '+toolDef(last).label,{on:active,pressed:active,
        attrs:'data-toolcat="'+cat+'" data-tool="'+last+'" aria-haspopup="true" aria-expanded="false"',cls:'has-menu'});
    }).join('')+
    railBtn('erase','Apagar desenho',{on:state.tool==='erase',pressed:state.tool==='erase',attrs:'data-tool="erase"',danger:true})+
    '<div class="sep"></div>'+
    railBtn('liquidity','Liquidez — pontos de compra e venda',{on:state.liquidity.on,pressed:state.liquidity.on,attrs:'id="liqRailBtn"'})+
    railBtn('structure','Estrutura — BOS e CHoCH',{on:state.structure.on,pressed:state.structure.on,attrs:'id="structRailBtn"'})+
    railBtn('ind','Indicadores',{on:state.panel==='ind',pressed:state.panel==='ind',attrs:'id="indBtn" aria-haspopup="true" aria-expanded="'+(state.panel==='ind')+'"',badge:activeIndCount()||''})+
    railBtn('list','Meus desenhos',{on:state.panel==='draw',pressed:state.panel==='draw',attrs:'id="drawBtn" aria-haspopup="true" aria-expanded="'+(state.panel==='draw')+'"',badge:nd||''})+
    railBtn('undo','Desfazer último (Ctrl+Z)',{attrs:'id="undoBtn"',disabled:!state.undoStack.length})+
    railBtn(state.hideDrawings?'eyeOff':'eye',state.hideDrawings?'Mostrar desenhos':'Ocultar desenhos',{on:state.hideDrawings,pressed:state.hideDrawings,attrs:'id="eyeRailBtn"'})+
    railBtn('clear','Limpar desenhos…',{danger:true,attrs:'id="clearDraw"',disabled:!nd})+
    '<div class="spacer"></div>'+
    railBtn('gear','Ajustes do gráfico',{on:state.panel==='settings',pressed:state.panel==='settings',attrs:'id="gearBtn" aria-haspopup="true" aria-expanded="'+(state.panel==='settings')+'"'})+
    '';
  /* painel FORA do toolrail: backdrop-filter/overflow do rail prendia o fixed em 54px no celular */
  let sp=document.getElementById('sidePanel');
  if(!sp){sp=document.createElement('div');sp.id='sidePanel';sp.hidden=true;}
  document.body.appendChild(sp);
  rail.querySelectorAll('[data-toolcat]').forEach(b=>b.onclick=e=>{e.stopPropagation();openToolMenu(b);});
  const patBtn=rail.querySelector('[data-patterns]');if(patBtn)patBtn.onclick=e=>{e.stopPropagation();openPatterns();};
  rail.querySelectorAll('[data-tool]:not([data-toolcat])').forEach(b=>b.onclick=()=>selectTool(b.dataset.tool));
  const liqBtn=$('liqRailBtn');if(liqBtn)liqBtn.onclick=e=>{e.stopPropagation();toggleLiquidity();buildControls();};
  const structBtn=$('structRailBtn');if(structBtn)structBtn.onclick=e=>{e.stopPropagation();toggleStructure();buildControls();};
  $('indBtn').onclick=e=>{e.stopPropagation();togglePanel('ind');};
  $('drawBtn').onclick=e=>{e.stopPropagation();togglePanel('draw');};
  $('undoBtn').onclick=()=>undoDraw();
  $('eyeRailBtn').onclick=e=>{e.stopPropagation();toggleHideDrawings();};
  $('clearDraw').onclick=e=>{e.stopPropagation();state.panel='draw';state.confirmClear=true;buildControls();};
  $('gearBtn').onclick=e=>{e.stopPropagation();togglePanel('settings');};
  rail.scrollTop=railScroll;
  if(typeof syncToolrailHint==='function')syncToolrailHint();
  syncHead();renderPanel();updateToolHint();
  if(typeof syncMobileTabs==='function')syncMobileTabs();
}
function selectTool(id){
  state.tool=id;state.pending=null;state.freehand=null;
  const cat=toolCatOf(id);if(cat)state.toolLast[cat]=id;
  closeMenus();buildControls();setCursor(null);updateToolHint();draw();
}
function updateToolHint(){
  const h=$('toolHint');if(!h)return;
  const def=toolDef(state.tool);
  let txt='';
  if(state.pending&&def.points==='path')
    txt='Caminho: '+Math.max(0,state.pending.pts.length-1)+' ponto(s) — Enter ou duplo clique termina · Esc cancela';
  else if(state.pending&&typeof def.points==='number'&&def.points>1)
    txt=def.label+': ponto '+Math.min(def.points,state.pending.pts.length)+' de '+def.points+' — Esc cancela';
  else if(def.hint&&state.tool!=='cursor'&&state.tool!=='hand'&&state.tool!=='erase')
    txt=def.hint;
  h.textContent=txt;h.hidden=!txt;
}
function openToolMenu(anchor){
  if(typeof closePopovers==='function')closePopovers();
  if(typeof hideResults==='function')hideResults();
  const cat=anchor.dataset.toolcat;
  const found=TOOL_CATS.find(c=>c[0]===cat);if(!found)return;
  const wasOpen=document.querySelector('.tool-menu[data-cat="'+cat+'"]');
  closeMenus();if(wasOpen)return;
  const m=document.createElement('div');
  m.className='menu-pop tool-menu';m.dataset.cat=cat;
  m.setAttribute('role','menu');m.setAttribute('aria-label',found[1]);
  m.innerHTML='<h3>'+found[1]+'</h3>'+found[2].map(id=>{
    const d=toolDef(id),pts=d.points==='free'?'arrastar':d.points==='path'?'vários':d.points>1?d.points+' pts':'';
    return '<button data-pick="'+id+'" role="menuitem" class="'+(state.tool===id?'on':'')+'" title="'+d.label+'">'+
      icon(d.icon)+'<span>'+d.label+'</span>'+(pts?'<span class="pts">'+pts+'</span>':'')+'</button>';
  }).join('');
  document.body.appendChild(m);makeMenuDraggable(m);
  const r=anchor.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(innerWidth-m.offsetWidth-8,r.right+6))+'px';
  m.style.top=Math.max(8,Math.min(innerHeight-m.offsetHeight-8,r.top))+'px';
  anchor.setAttribute('aria-expanded','true');
  m.onclick=e=>e.stopPropagation();
  m.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>selectTool(b.dataset.pick));
}
function toggleHideDrawings(){state.hideDrawings=!state.hideDrawings;buildControls();draw();}
function syncHead(){
  const eye=$('eyeBtn');if(eye){eye.innerHTML=icon(state.hideDrawings?'eyeOff':'eye');
    eye.classList.toggle('on',state.hideDrawings);eye.setAttribute('aria-pressed',String(state.hideDrawings));}
  const ind=$('indTopBtn');if(ind){ind.classList.toggle('on',state.panel==='ind');
    ind.setAttribute('aria-expanded',String(state.panel==='ind'));}
  const sb=$('stratTopBtn');if(sb){const armed=state.stratInstances.some(x=>x.armed);
    sb.classList.toggle('on',state.panel==='strat'||state.panel==='stratcfg');
    sb.classList.toggle('armed',armed);
    sb.setAttribute('aria-expanded',String(state.panel==='strat'||state.panel==='stratcfg'));
    sb.title=armed?'Estratégias — execução paper ARMADA (sem ordem real)':'Estratégias — coloração ou execução paper armada';
    const badge=$('stratBadge'),n=state.stratInstances.filter(x=>x.armed&&x.mode==='exec').length;
    if(badge){badge.hidden=!n;badge.textContent=n;badge.classList.toggle('armed',!!n);
      badge.title=n?n+' estratégia(s) com execução paper ARMADA (sem ordem real)':'';}
    let dot=sb.querySelector('.armed-dot');
    if(armed&&!dot){dot=document.createElement('span');dot.className='armed-dot';sb.prepend(dot);}
    if(!armed&&dot)dot.remove();}
  const wb=$('warrenTopBtn');if(wb){wb.classList.toggle('on',state.panel==='warren');
    wb.setAttribute('aria-expanded',String(state.panel==='warren'));}
  const cb=$('candleBtn');if(cb){cb.innerHTML=icon('candle');cb.classList.toggle('on',state.candleStyle==='hollow');}
  const ab=$('alertBtn');if(ab&&!ab.innerHTML)ab.innerHTML=icon('bell');
  const mb=$('maxBtn');if(mb&&!mb.innerHTML)mb.innerHTML=icon('max');
}
function togglePanel(name){state.panel=state.panel===name?null:name;if(state.panel!=='draw')state.confirmClear=false;
  if(state.panel){closeMenus();if(typeof closePopovers==='function')closePopovers();
    if(typeof hideResults==='function')hideResults();}
  buildControls();}
function closePanel(){if(state.panel){state.panel=null;state.confirmClear=false;buildControls();}}

