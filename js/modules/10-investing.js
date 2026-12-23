/* ---------- Investing-like: tipos, faixas, comparação, replay, layouts ---------- */
const CHART_TYPES=[['candles','Candles'],['hollow','Candles vazados'],['bars','Barras OHLC'],
  ['line','Linha'],['area','Área'],['baseline','Baseline'],['heikin','Heikin Ashi']];
const CHART_TYPES_OFF=[['Renko','exige bricks sobre dado tick/intradiário fino que o snapshot não tem'],
  ['Line Break','fora do protótipo'],['Kagi','fora do protótipo'],['Point & Figure','fora do protótipo']];
function closeMenus(){document.querySelectorAll('.menu-pop').forEach(m=>m.remove());
  document.querySelectorAll('[data-toolcat],[aria-haspopup="true"]').forEach(b=>{
    if(b.id==='moreBtn'||b.dataset.toolcat)b.setAttribute('aria-expanded','false');});}
function openMenu(anchor,html){
  closeMenus();
  if(typeof closePopovers==='function')closePopovers();
  if(typeof hideResults==='function')hideResults();
  /* ação chamada pelo menu Mais: âncora escondida não posiciona */
  if(anchor&&!anchor.getBoundingClientRect().width&&$('moreBtn'))anchor=$('moreBtn');
  const m=document.createElement('div');m.className='menu-pop';m.innerHTML=html;
  document.body.appendChild(m);makeMenuDraggable(m);
  const r=anchor.getBoundingClientRect();
  m.style.left=Math.max(8,Math.min(innerWidth-m.offsetWidth-8,r.left))+'px';
  m.style.top=Math.min(innerHeight-m.offsetHeight-8,r.bottom+6)+'px';
  m.onclick=e=>e.stopPropagation();
  return m;
}
function renderRangeBar(){
  const bar=$('rangeBar');if(!bar)return;
  const ranges=[['1D',1],['1S',7],['1M',30],['3M',90],['6M',180],['YTD','ytd'],['1A',365],['5A',1825],['Máx','max']];
  const rp=state.replay;
  /* Replay + contador primeiro: visíveis sem rolar em qualquer largura */
  bar.innerHTML=
    '<button id="replayBtn" class="'+(rp.on?'on':'')+'" aria-pressed="'+!!rp.on+'" title="Replay barra a barra (histórico real)">'+(rp.on?'■ Replay':'▶ Replay')+'</button>'+
    (rp.on?'<button id="replayPlay" title="Tocar/pausar replay" aria-label="Tocar ou pausar replay">'+(rp.playing?'❚❚':'▶')+'</button>'+
      '<button id="replayStep" title="Avançar 1 candle" aria-label="Avançar um candle no replay">⏭</button>'+
      '<span class="replay-info">'+(state.bars[rp.idx]?fmtDate(state.bars[rp.idx].t,state.tf):'')+
      ' · '+(rp.idx+1)+'/'+state.bars.length+'</span>':'')+
    '<span id="countdown" role="status" title="Tempo para fechar o candle (relógio do pregão B3; dado com delay ~15 min)"></span>'+
    '<span class="sep"></span>'+
    ranges.map(([l,v])=>'<button data-range="'+v+'" title="Mostrar período '+l+'">'+l+'</button>').join('');
  bar.querySelectorAll('[data-range]').forEach(b=>b.onclick=()=>{
    bar.querySelectorAll('[data-range]').forEach(x=>x.classList.toggle('on',x===b));
    applyRange(b.dataset.range);});
  $('replayBtn').onclick=()=>toggleReplay();
  const pp=$('replayPlay');if(pp)pp.onclick=()=>toggleReplayPlay();
  const ps=$('replayStep');if(ps)ps.onclick=()=>replayStep();
  updateCountdown();
}
function applyRange(v){
  if(!state.bars.length)return;
  const last=state.bars[state.bars.length-1].t;
  let cutoff;
  if(v==='max')cutoff=0;
  else if(v==='ytd'){const d=new Date(last*1000);
    cutoff=Date.UTC(d.getUTCFullYear(),0,1)/1000;}
  else cutoff=last-(+v)*86400;
  let start=state.bars.findIndex(b=>b.t>=cutoff);
  if(start<0)start=0;
  state.view.end=state.bars.length;
  state.view.count=Math.max(20,state.bars.length-start);
  draw();
}
function toggleReplay(){
  const rp=state.replay;
  if(rp.on){stopReplay();}
  else{rp.on=true;const v=visible();rp.idx=Math.max(0,v.start);
    state.view.end=rp.idx+1; /* começa na janela visível, sem espremer */}
  renderRangeBar();draw();
}
function stopReplay(){const rp=state.replay;rp.on=false;rp.playing=false;
  if(rp.timer){clearInterval(rp.timer);rp.timer=null;}}
function replayStep(){
  const rp=state.replay;
  if(rp.idx<state.bars.length-1)rp.idx++;
  if(state.view.end<=rp.idx)state.view.end=rp.idx+1;
  if(rp.idx>=state.bars.length-1){rp.playing=false;
    if(rp.timer){clearInterval(rp.timer);rp.timer=null;}}
  renderRangeBar();draw();
}
function toggleReplayPlay(){
  const rp=state.replay;
  if(rp.playing){rp.playing=false;clearInterval(rp.timer);rp.timer=null;}
  else{if(rp.idx>=state.bars.length-1){rp.idx=Math.max(0,visible().start);state.view.end=rp.idx+1;}
    rp.playing=true;rp.timer=setInterval(replayStep,450);}
  renderRangeBar();
}
/* contador do relógio do candle: atualiza só textos (chip, etiqueta
   sob a tag do preço e barra inferior) a cada segundo, sem redesenhar
   o canvas. É o relógio do pregão — o dado tem delay de ~15 min. */
function updateCountdown(){
  const inf=CandleClock.info(state.tf,Date.now()),lab=CandleClock.label(inf);
  const chip=$('candleClock');
  if(chip){chip.textContent=lab.chip.replace('mercado fechado · abre em ','⏱ abre ').replace('mercado fechado · semana fecha em ','⏱ semana ').replace(' p/ fechar o candle ',' ⏱ ').replace(' p/ fechar o dia',' ⏱ dia').replace(' p/ fechar a semana',' ⏱ semana');
    chip.title=lab.chip+' (relógio do pregão B3; dado com delay ~15 min)';
    chip.classList.toggle('closed',inf.status==='closed');}
  const tag=$('candleClockTag');
  if(tag){tag.textContent=lab.tag;
    tag.classList.toggle('closed',inf.status==='closed');}
  const el=$('countdown');
  if(el){el.textContent='⏱ '+lab.tag;
    el.title=lab.chip+' (relógio do pregão; dado delay ~15min)';}
}
updateCountdown();setInterval(updateCountdown,1000);
async function setCompare(ticker,mode,selectIt){
  if(!ticker){deleteCompare();return;}
  try{
    const data=await loadTicker(ticker);
    const rows=data.series[state.tf==='1wk'?'1d':state.tf]||[];
    const bars=state.tf==='1wk'?toWeekly(rows):rows.map(r=>({t:r[0],c:r[4]}));
    const map={};bars.forEach(b=>map[b.t]=b.c);
    state.compare={ticker,mode:mode||'pct',map};
  }catch(e){state.compare=null;
    if(isSel('compare'))state.selEl=null;}
  renderCompareTag();
  if(selectIt&&state.compare)selectElement({kind:'compare'});
  else draw();
}
function renderCompareTag(){
  const el=$('compareTag');if(!el)return;
  const cmp=state.compare;
  el.innerHTML=cmp?'<span class="compare-tag'+(isSel('compare')?' sel':'')+
    '" id="cmpTag" role="button" tabindex="0" title="Clique para selecionar · Delete exclui">'+
    cmp.ticker+' '+(cmp.mode==='pct'?'%':'R$')+
    '<button id="cmpMode" title="Alternar % / preço">⇄</button>'+
    '<button id="cmpRemove" title="Remover comparação" aria-label="Remover comparação">✕</button></span>':'';
  const m=$('cmpMode');if(m)m.onclick=()=>{cmp.mode=cmp.mode==='pct'?'price':'pct';renderCompareTag();draw();};
  const tag=$('cmpTag');
  if(tag){tag.onclick=e=>{if(!e.target.closest('button'))
      selectElement({kind:'compare'});};
    tag.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();
      selectElement({kind:'compare'});}};}
  const r=$('cmpRemove');if(r)r.onclick=()=>deleteCompare();
}
function bindInvestingUi(){
  const typeBtn=$('chartTypeBtn'),snapBtn=$('snapshotBtn'),cmpBtn=$('compareBtn');
  if(typeBtn){typeBtn.innerHTML=icon('candle');
    typeBtn.onclick=e=>{e.stopPropagation();
      const m=openMenu(typeBtn,'<h3>Tipo de gráfico</h3>'+
        CHART_TYPES.map(([id,l])=>'<button data-ct="'+id+'" class="'+(state.chartType===id?'on':'')+'">'+l+'</button>').join('')+
        CHART_TYPES_OFF.map(([l,why])=>'<button disabled>'+l+'<span class="why">indisponível</span></button>').join('')+
        '<p style="color:var(--mut);font-size:11px;line-height:1.5;margin:8px 6px 2px">Renko/Kagi/Line Break/Point &amp; Figure: '+CHART_TYPES_OFF[0][1]+'.</p>');
      m.querySelectorAll('[data-ct]').forEach(b=>b.onclick=()=>{
        state.chartType=b.dataset.ct;closeMenus();draw();});};}
  if(snapBtn){snapBtn.innerHTML=icon('camera');
    snapBtn.onclick=()=>{
      const a=document.createElement('a');
      a.download=state.ticker+'-'+state.tf+'-grafico.png';
      a.href=cv.toDataURL('image/png');a.click();};}
  if(cmpBtn)cmpBtn.onclick=e=>{e.stopPropagation();
    const tickers=state.index?state.index.tickers.filter(t=>t!==state.ticker&&hasData(t)):[];
    const m=openMenu(cmpBtn,'<h3>Comparar com</h3>'+
      '<input id="cmpSearch" type="search" placeholder="Buscar papel" style="width:100%;height:42px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--txt);padding:0 10px;font-size:14px;margin-bottom:6px">'+
      '<div id="cmpList" style="max-height:46dvh;overflow-y:auto"></div>'+
      '<p style="color:var(--mut);font-size:11px;line-height:1.5;margin:8px 6px 2px">Linha amarela normalizada em % desde o início da janela (ou preço, no ⇄). Mesmo TF e snapshot com delay.</p>');
    const render=q=>{
      const list=tickers.filter(t=>!q||t.includes(q)).slice(0,30);
      $('cmpList').innerHTML=list.map(t=>'<button data-cmp="'+t+'">'+t+
        '<span class="why">'+state.index.coverage[t].sector+'</span></button>').join('')||
        '<button disabled>Nenhum papel com dados</button>';
      $('cmpList').querySelectorAll('[data-cmp]').forEach(b=>b.onclick=()=>{
        closeMenus();setCompare(b.dataset.cmp,'pct',true);});};
    render('');
    $('cmpSearch').oninput=ev=>render(ev.target.value.trim().toUpperCase());
    $('cmpSearch').focus();};
  document.addEventListener('click',()=>closeMenus());
  renderRangeBar();renderCompareTag();
}
function layoutSnapshot(){
  return{indInstances:state.indInstances,stratInstances:state.stratInstances,chartType:state.chartType,
    logScale:state.logScale,invertScale:state.invertScale,
    showGrid:state.showGrid,showWatermark:state.showWatermark,
    showCrosshair:state.showCrosshair,showLastPrice:state.showLastPrice,
    theme:state.theme,tf:state.tf};
}
function applyLayout(l){
  if(!l)return;
  state.selEl=null;state.selDraw=-1;syncSelTrash();
  state.indInstances=(l.indInstances||[]).filter(x=>IND_TYPES[x.type]);
  state.indInstances.forEach(x=>{x.params={...defaultIndParams(x.type),...x.params};});
  normalizeIndColors(state.indInstances);
  if(Array.isArray(l.stratInstances)){state.stratInstances=l.stratInstances.filter(x=>stratDef(x.stratId));
    saveStratInstances();computeStrategies();}
  state.chartType=l.chartType||'candles';
  state.logScale=!!l.logScale;state.invertScale=!!l.invertScale;
  state.showGrid=l.showGrid!==false;state.showWatermark=l.showWatermark!==false;
  state.showCrosshair=l.showCrosshair!==false;state.showLastPrice=l.showLastPrice!==false;
  if(l.theme&&typeof applyChartTheme==='function')
    applyChartTheme(l.theme,{redraw:false});
  saveIndInstances();computeIndicators();buildControls();
  if(l.tf&&TFS.some(x=>x[0]===l.tf)&&l.tf!==state.tf)applyTf(l.tf);else draw();
}
function loadLayouts(){try{const o=JSON.parse(localStorage.getItem('grafico-pro:layouts')||'{}');return o&&typeof o==='object'&&!Array.isArray(o)?o:{};}catch(e){return{};}}
function saveLayouts(o){safeSet('grafico-pro:layouts',o,'os layouts');}

