/* ---------- módulo Radar no bloco direito ----------
   O bloco direito alterna entre Posição/Ordens (boleta) e Radar.
   Ranking e filtros vêm de js/radar-core.js — a mesma regra da
   tela cheia radar.html, sem duplicação divergente. */
const RP_MODULES=[
  {id:'warren',label:'✨ Warren IA',desc:'Assistente analista do gráfico atual'},
  {id:'radar',label:'📡 Radar',desc:'Melhores para compra no dia, no bloco direito'},
  {id:'noticias',label:'📰 Radar de Notícias',desc:'Calendário econômico Brasil e mundo + impacto no Ibovespa'},
  {id:'posicoes',label:'💼 Posições',desc:'Posição manual e resultado aberto (só neste aparelho)'},
  {id:'ordens',label:'Posição / Ordens',desc:'Boleta e posição (sem ordem real)'},
  {id:'book',label:'Book',desc:'Book de ofertas (indisponível sem cotação ao vivo)'},
  {id:'negocios',label:'Negócios',desc:'Negócios ao vivo (indisponível neste protótipo)'},
  {id:'papel',label:'Adicionar papel',desc:'Buscar e abrir outro papel no gráfico'}];
function rpWidthKey(){return state.rpModule==='radar'?'grafico-pro:radar-largura':state.rpModule==='noticias'?'grafico-pro:noticias-largura':state.rpModule==='posicoes'?'grafico-pro:posicoes-largura':'grafico-pro:boleta-largura';}
function applyRpWidth(){
  const rp=$('rightPanel');if(!rp||document.body.classList.contains('module-hidden'))return;
  let bw=NaN;try{bw=parseFloat(localStorage.getItem(rpWidthKey())||'');}catch(e){}
  /* módulo não encolhe o gráfico indevidamente no desktop */
  const cap=innerWidth>900?Math.min(460,Math.max(240,Math.round(innerWidth*0.36))):460;
  const def=state.rpModule==='radar'?320:state.rpModule==='noticias'?380:state.rpModule==='posicoes'?360:0;
  if(isFinite(bw)&&bw>=150&&bw<=460)rp.style.flexBasis=Math.min(bw,cap)+'px';
  else rp.style.flexBasis=def?Math.min(def,cap)+'px':'';
}

/* ---------- mostrar/esconder a área do módulo ----------
   Escondida, o gráfico ocupa a largura toda; exibida, volta ao
   módulo e à largura anteriores. Estado salvo no aparelho. */
const MODULE_HIDDEN_KEY='grafico-pro:modulo-oculto';
function moduleHidden(){return document.body.classList.contains('module-hidden');}
function syncModuleToggle(){
  const hidden=moduleHidden();
  const btn=$('moduleToggleBtn');
  if(btn){btn.setAttribute('aria-expanded',String(!hidden));
    btn.classList.toggle('on',hidden);
    btn.title=(hidden?'Mostrar':'Esconder')+' a área do módulo (Ctrl+\\)';}
  const tab=$('moduleShowTab');if(tab)tab.hidden=!hidden;
  const rt=$('rpToggle');if(rt)rt.setAttribute('aria-expanded',String(!hidden));
}
function setModuleHidden(hidden,opts){
  opts=opts||{};
  document.body.classList.toggle('module-hidden',!!hidden);
  if(opts.persist!==false){
    try{localStorage.setItem(MODULE_HIDDEN_KEY,hidden?'1':'0');}catch(e){}}
  if(hidden){
    document.body.classList.remove('news-full');
    if(innerWidth<=900&&['radar','boleta','noticias','posicoes']
        .includes(document.body.dataset.mobile)){
      document.body.dataset.mobile='grafico';syncMobileTabs();}
  }else{
    document.body.classList.remove('no-panels');
    const cb=$('componentsBtn');if(cb)cb.setAttribute('aria-pressed','true');
    if(state.rpModule==='noticias'&&typeof syncNewsFull==='function'&&
        typeof newsState==='function')syncNewsFull(newsState().full);
    applyRpWidth();
  }
  syncModuleToggle();resize();
}
function toggleModuleArea(){
  if(innerWidth<=900){
    const cur=document.body.dataset.mobile;
    if(['radar','boleta','noticias','posicoes'].includes(cur)){
      setModuleHidden(true);return;}
    setModuleHidden(false);
    setRightModule(state.rpModule||'ordens');return;
  }
  setModuleHidden(!moduleHidden());
}
function restoreModuleHidden(){
  let hidden=false;
  try{hidden=localStorage.getItem(MODULE_HIDDEN_KEY)==='1';}catch(e){}
  document.body.classList.toggle('module-hidden',hidden);
  if(hidden)document.body.classList.remove('news-full');
  syncModuleToggle();
}
/* controles secundários atrás de "⋯" (visual minimalista) */
function syncCtlIndicators(){
  const rt=$('radarCtlToggle');
  if(rt)rt.classList.toggle('has-filter',
    state.radar.liq!==500000||state.radar.maxPrice!==20);
  const nt=$('newsCtlToggle');
  if(nt&&typeof newsState==='function'){const N=newsState();
    nt.classList.toggle('has-filter',
      N.impact!=='todos'||N.view!=='dia'||!!N.q.trim());}
}
function bindCtlToggle(btnId,boxId){
  const btn=$(btnId),box=$(boxId);if(!btn||!box)return;
  btn.onclick=()=>{
    const open=box.classList.toggle('ctl-open');
    btn.setAttribute('aria-expanded',String(open));};
}
function setRightModule(mod,opts){
  opts=opts||{};
  state.rpModule=(mod==='radar'||mod==='noticias'||mod==='posicoes')?mod:'ordens';
  try{localStorage.setItem('grafico-pro:modulo-direito',state.rpModule);}catch(e){}
  const isRadar=state.rpModule==='radar',isNews=state.rpModule==='noticias',isPos=state.rpModule==='posicoes';
  $('rpRadar').hidden=!isRadar;
  const rn=$('rpNoticias');if(rn)rn.hidden=!isNews;
  const rp=$('rpPosicoes');if(rp)rp.hidden=!isPos;
  $('rpOrdens').hidden=isRadar||isNews||isPos;
  $('rpTabs').style.display=(isRadar||isNews||isPos)?'none':'';
  if(typeof syncNewsFull==='function')syncNewsFull(isNews&&newsState().full);
  else if(!isNews)document.body.classList.remove('news-full');
  $('rightPanel').setAttribute('aria-label',isRadar?'Radar B3 — triagem de compra do dia':isNews?'Radar de Notícias — calendário econômico Brasil e mundo':isPos?'Posições manuais e resultado aberto':'Posição e boleta (sem ordem real)');
  const rb=$('radarTopBtn');
  if(rb){rb.classList.toggle('on',isRadar);rb.setAttribute('aria-pressed',String(isRadar));}
  const nb=$('newsTopBtn');
  if(nb){nb.classList.toggle('on',isNews);nb.setAttribute('aria-pressed',String(isNews));}
  if(opts.show!==false){
    if(moduleHidden())setModuleHidden(false);
    document.body.classList.remove('no-panels');
    const cb=$('componentsBtn');if(cb)cb.setAttribute('aria-pressed','true');
    if(innerWidth<=900){
      document.body.dataset.mobile=isRadar?'radar':isNews?'noticias':isPos?'posicoes':'boleta';syncMobileTabs();
    }
  }
  applyRpWidth();
  if(isRadar){ensureRadarData();if(state.radar.tab==='mov')ensureMovers(false);}
  if(isNews)ensureNoticiasData();
  if(isPos&&typeof renderPositionsModule==='function'){
    renderPositionsModule();refreshPositionQuotes(false);}
  resize();
}
function focusTickerSearch(){
  if(innerWidth<=900){document.body.dataset.mobile='grafico';syncMobileTabs();}
  closePanel();closeMenus();
  if(typeof closePopovers==='function')closePopovers();
  const inp=$('search');if(!inp)return;
  inp.scrollIntoView({block:'nearest'});
  inp.focus();inp.select();search(inp.value);
}
function closeAddMenu(){
  const m=$('addMenu');if(m)m.hidden=true;
  const b=$('addBtn');if(b)b.setAttribute('aria-expanded','false');
}
function openAddMenu(){
  const m=$('addMenu');
  const cur=(state.rpModule==='radar'||state.rpModule==='noticias'||state.rpModule==='posicoes')?state.rpModule:state.rpTab==='posicao'?'ordens':state.rpTab;
  m.innerHTML='<h3>Adicionar módulo ao bloco direito</h3>'+RP_MODULES.map(mod=>
    '<button class="menu-item" role="menuitem" data-module="'+mod.id+'"><span>'+mod.label+
    '<span class="mod-desc">'+mod.desc+'</span></span>'+
    (mod.id===cur?'<span class="mod-check" aria-label="módulo atual">✓</span>':'')+'</button>').join('');
  m.querySelectorAll('[data-module]').forEach(b=>b.onclick=()=>{
    closeAddMenu();
    const id=b.dataset.module;
    if(id==='papel'){focusTickerSearch();return;}
    if(id==='warren'){if(state.panel!=='warren')openWarren();return;}
    if(id==='radar'){setRightModule('radar');return;}
    if(id==='noticias'){setRightModule('noticias');return;}
    if(id==='posicoes'){setRightModule('posicoes');return;}
    state.rpTab=id==='ordens'?'posicao':id;
    setRightModule('ordens');renderRightPanel();
  });
  m.hidden=false;$('addBtn').setAttribute('aria-expanded','true');
}
async function ensureRadarData(){
  const R=state.radar;
  if(R.data){renderRadarModule();return;}
  if(R.loading)return;
  R.loading=true;renderRadarModule();
  try{
    const r=await fetch('data-radar/radar.json');
    if(!r.ok)throw new Error('HTTP '+r.status);
    R.data=await r.json();R.error='';
  }catch(e){R.error=friendlyError(e);}
  R.loading=false;renderRadarModule();
}
function radarRowHtml(r,i){
  const m=r.metrics,esc2=escHtml;
  if(!m)return '<button class="radar-row'+(r.ticker===state.ticker?' on':'')+'" data-radar-t="'+esc2(r.ticker)+'">'+
    '<span class="r1"><span class="rank">'+(i+1)+'</span><span class="tk">'+esc2(r.ticker)+'</span>'+
    '<span class="pr">—</span></span><span class="why">'+esc2(r.name||'')+' · sem dados na fonte — nenhum número inventado</span></button>';
  const sc=r._score,cls=sc>=70?'':sc>=55?'mid':'low',ch=m.changePct;
  const why=(m.pattern?'<b>'+esc2(m.pattern)+'</b> · ':'')+esc2((m.reasons||[]).slice(0,3).join(' · '));
  return '<button class="radar-row'+(r.ticker===state.ticker?' on':'')+'" data-radar-t="'+esc2(r.ticker)+
    '" title="Abrir '+esc2(r.ticker)+' no gráfico">'+
    '<span class="r1"><span class="rank">'+(i+1)+'</span><span class="tk">'+esc2(r.ticker)+'</span>'+
    '<span class="score '+cls+'" title="Score do Radar">'+sc.toFixed(0)+'</span>'+
    '<span class="pr">'+RadarCore.fmtPrice(m.price)+
    '<span class="chg" style="color:'+(ch>=0?'#16C784':'#FF3B5C')+'">'+(ch>=0?'+':'')+ch.toFixed(2)+'%</span></span></span>'+
    '<span class="why">'+why+'<br>Gatilho '+RadarCore.fmtPrice(m.trigger)+' · Stop '+RadarCore.fmtPrice(m.stop)+' · Alvo '+RadarCore.fmtPrice(m.target)+'</span></button>';
}

/* ---------- Movimentação do dia (aba nova do Radar) ----------
   Maiores altas/baixas e volume do dia de todo o mercado listado,
   via brapi /api/quote/list (CORS aberto, 2 páginas). Atualiza a
   cada 15 min com o módulo aberto e visível; delay ~15 min da
   fonte, declarado — não é tempo real. O resto do Radar não muda. */
const MOV_REFRESH_MS=15*60*1000;
async function fetchMovers(){
  const M=state.radar.mov;
  if(M.loading)return;
  M.loading=true;renderRadarModule();
  try{
    const pages=await Promise.all([1,2].map(pg=>
      fetch('https://brapi.dev/api/quote/list?limit=2000&page='+pg)
        .then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();})));
    const stocks=pages.flatMap(d=>(d&&d.stocks)||[]);
    if(!stocks.length)throw new Error('lista vazia da fonte');
    const base={};
    if(state.radar.data)state.radar.data.rows.forEach(r=>{
      if(r.metrics&&r.metrics.finVol20>0)base[r.ticker]=r.metrics.finVol20;});
    const parsed=RadarCore.parseMovers(stocks,base);
    M.rows=parsed.rows;M.anomalies=parsed.anomalies;M.total=parsed.total;
    M.at=Date.now();M.error='';
  }catch(e){M.error=friendlyError(e);}
  M.loading=false;renderRadarModule();
}
function ensureMovers(force){
  const M=state.radar.mov;
  if(force||!M.rows||Date.now()-M.at>=MOV_REFRESH_MS)fetchMovers();
}
function moverRowHtml(r,i){
  const ch=r.changePct;
  return '<button class="radar-row'+(r.ticker===state.ticker?' on':'')+'" data-radar-t="'+escHtml(r.ticker)+
    '" title="Abrir '+escHtml(r.ticker)+' no gráfico">'+
    '<span class="r1"><span class="rank">'+(i+1)+'</span><span class="tk">'+escHtml(r.ticker)+'</span>'+
    '<span class="pr">'+RadarCore.fmtPrice(r.price)+
    '<span class="chg" style="color:'+(ch>=0?'#16C784':'#FF3B5C')+'">'+(ch>=0?'+':'')+ch.toFixed(2)+'%</span></span></span>'+
    '<span class="why">Vol. financeiro ≈ '+RadarCore.fmtMoney(r.finVol)+
    (r.relVol!=null?' · '+r.relVol.toFixed(1)+'x a média de 20d':' · sem base de 20d no snapshot')+
    (r.name?' · '+escHtml(r.name.slice(0,42)):'')+'</span></button>';
}
function renderMovers(list,meta){
  const R=state.radar,M=R.mov;
  const ctl=$('radarMovCtl');if(ctl)ctl.hidden=false;
  const ss=$('radarMovSort');if(ss)ss.value=M.sort;
  const ms=$('radarMovMin');if(ms)ms.value=String(M.minFin);
  if(!M.rows){
    meta.textContent=M.loading?'Buscando movimentação do dia (brapi, delay ~15 min)…':'Movimentação indisponível agora.';
    list.innerHTML='<div class="radar-empty">'+(M.loading?'Carregando maiores altas, baixas e volumes do dia…':
      'Não foi possível buscar a movimentação ('+escHtml(M.error||'sem rede')+').<br><button class="pbtn" id="movRetry" style="margin-top:8px;min-height:44px">Tentar de novo</button>')+'</div>';
    const rt=$('movRetry');if(rt)rt.onclick=()=>ensureMovers(true);
    return;
  }
  const rows=RadarCore.rankMovers(M.rows,{sort:M.sort,minFin:M.minFin,q:R.q});
  const hhmm=new Date(M.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
  meta.textContent='Movimentação do dia · atualizado às '+hhmm+' · brapi, delay ~15 min (não é tempo real) · auto a cada 15 min com o Radar aberto · '+
    M.rows.length+' papéis com dados de '+M.total+' listados'+
    (M.anomalies?' · '+M.anomalies+' anomalias fora (|variação| > 35% ou índice)':'')+
    ' · filtro: vol. financeiro do dia ≥ '+RadarCore.fmtMoney(M.minFin)+
    ' · volume financeiro estimado (preço × quantidade)';
  list.innerHTML=(rows.slice(0,30).map(moverRowHtml).join('')||
    '<div class="radar-empty">Nenhum papel passa no filtro atual. Baixe o volume financeiro mínimo ou apague a busca.</div>')+
    (rows.length>30?'<div class="rp-note">Mostrando os 30 primeiros de '+rows.length+' no filtro. Busque para filtrar ou abra a tela cheia.</div>':'');
  list.querySelectorAll('[data-radar-t]').forEach(b=>b.onclick=()=>{
    selectTicker(b.dataset.radarT);renderRadarModule();});
}
setInterval(()=>{
  if(state.rpModule==='radar'&&state.radar.tab==='mov'&&!document.hidden&&
     !moduleHidden())ensureMovers(false);
},60000);

function renderRadarModule(){
  const R=state.radar,list=$('radarList'),meta=$('radarMeta');
  if(!list)return;
  document.querySelectorAll('[data-radar-tab]').forEach(b=>{
    b.classList.toggle('on',b.dataset.radarTab===R.tab);
    b.setAttribute('aria-selected',String(b.dataset.radarTab===R.tab));});
  $('radarPriceBox').hidden=R.tab!=='sub';
  const liqSel=$('radarLiq');
  if(liqSel){liqSel.value=String(R.liq);
    liqSel.disabled=R.tab==='all';
    liqSel.title=R.tab==='all'
      ?'Universo mostra todos, sem mínimo de liquidez (seu filtro fica guardado para as outras abas)'
      :'Liquidez mínima por dia';}
  const movCtl=$('radarMovCtl');if(movCtl)movCtl.hidden=R.tab!=='mov';
  if(R.tab==='mov'){
    const rs0=$('radarSearch');
    if(rs0&&document.activeElement!==rs0&&rs0.value!==R.q)rs0.value=R.q;
    renderMovers(list,meta);return;
  }
  const rs=$('radarSearch');
  if(rs&&document.activeElement!==rs&&rs.value!==R.q)rs.value=R.q;
  const mp=$('radarMaxPrice');
  if(mp&&document.activeElement!==mp)mp.value=R.maxPrice;
  if(R.loading&&!R.data){list.innerHTML='<div class="radar-empty">Carregando snapshot do Radar…</div>';return;}
  if(!R.data){
    meta.textContent='Radar indisponível agora.';
    list.innerHTML='<div class="radar-empty">Não foi possível carregar o snapshot do Radar ('+
      escHtml(R.error||'sem rede')+').<br><button class="pbtn" id="radarRetry" style="margin-top:8px;min-height:44px">Tentar de novo</button></div>';
    const rt=$('radarRetry');if(rt)rt.onclick=()=>ensureRadarData();
    return;
  }
  const gen=new Date(R.data.generatedAt);
  meta.textContent='Universo catalogado: '+R.data.total+' papéis · snapshot enxuto traz '+R.data.rows.length+
    ' com métricas ('+(R.data.total-R.data.rows.length)+' sem dados não vêm neste arquivo; digite o ticker na busca para importar sob demanda) · snapshot '+
    gen.toLocaleString('pt-BR')+' · delay ~15 min';
  const rows=RadarCore.filterRows(R.data,{tab:R.tab,q:R.q,liq:R.tab==='all'?0:R.liq,
    maxPrice:R.maxPrice,weights:RadarCore.defaultWeights()});
  let html='';
  if(R.tab==='sub'){
    const groups=RadarCore.groupBySector(rows);
    html=groups.map(g=>'<div class="radar-sec">'+escHtml(g.sector)+' · '+g.rows.length+'</div>'+
      g.rows.slice(0,5).map(radarRowHtml).join('')).join('');
  }else{
    html=rows.slice(0,R.tab==='all'?50:30).map(radarRowHtml).join('');
    if(rows.length>(R.tab==='all'?50:30))
      html+='<div class="rp-note">Mostrando os primeiros '+(R.tab==='all'?50:30)+' de '+rows.length+
        '. Busque para filtrar ou abra a tela cheia.</div>';
  }
  list.innerHTML=html||'<div class="radar-empty">'+(R.q.trim()
    ?'Nenhum papel com “'+escHtml(R.q.trim())+'” nesta aba/filtros. Apague a busca ou baixe a liquidez mínima.'
    :'Nenhum papel passa nos filtros atuais (liquidez mínima '+
      RadarCore.fmtMoney(R.liq)+'/dia). Baixe a liquidez ou troque de aba.')+'</div>';
  list.querySelectorAll('[data-radar-t]').forEach(b=>b.onclick=()=>{
    selectTicker(b.dataset.radarT);
    renderRadarModule();
  });
}
function bindRadarModule(){
  document.querySelectorAll('[data-radar-tab]').forEach(b=>b.onclick=()=>{
    /* Universo ignora a liquidez na exibição, mas NÃO apaga o filtro
       escolhido: voltar para Radar do dia restaura o ranking */
    state.radar.tab=b.dataset.radarTab;savePrefs();
    if(state.radar.tab==='mov'){ensureRadarData();ensureMovers(false);}
    renderRadarModule();});
  const movSort=$('radarMovSort');
  if(movSort)movSort.addEventListener('change',e=>{state.radar.mov.sort=e.target.value;savePrefs();renderRadarModule();});
  const movMin=$('radarMovMin');
  if(movMin)movMin.addEventListener('change',e=>{state.radar.mov.minFin=+e.target.value;savePrefs();renderRadarModule();});
  const movRef=$('radarMovRefresh');
  if(movRef)movRef.onclick=()=>ensureMovers(true);
  $('radarSearch').addEventListener('input',e=>{state.radar.q=e.target.value;savePrefs();renderRadarModule();});
  $('radarLiq').addEventListener('change',e=>{state.radar.liq=+e.target.value;savePrefs();renderRadarModule();syncCtlIndicators();});
  $('radarMaxPrice').addEventListener('input',e=>{
    state.radar.maxPrice=+e.target.value||20;savePrefs();renderRadarModule();syncCtlIndicators();});
  const rb=$('radarTopBtn');
  if(rb)rb.onclick=()=>setRightModule(state.rpModule==='radar'?'ordens':'radar');
}

function bindMesa(){
  $('wlSelect').onchange=e=>setList(e.target.value,false);
  $('wlClose').onclick=()=>{document.body.classList.remove('show-list');syncListBtn();
    if(document.body.dataset.mobile==='lista'){document.body.dataset.mobile='grafico';syncMobileTabs();}};
  $('listBtn').onclick=()=>{document.body.classList.toggle('show-list');syncListBtn();
    if(document.body.classList.contains('show-list'))renderWatchlist();};
  $('workspaceBtn').onclick=e=>{e.stopPropagation();
    const m=$('workspaceMenu'),open=m.hidden;
    if(open){m.innerHTML='<h3>Lista de papéis</h3>'+listNames().map(n=>
      '<button class="menu-item" data-list="'+n+'"><span>'+(n==='Mais líquidos'?'Mercado · Mais líquidos':n)+'</span><span class="cnt">'+listTickers(n).length+' papéis</span></button>').join('');
      m.querySelectorAll('[data-list]').forEach(b=>b.onclick=()=>{m.hidden=true;
        $('workspaceBtn').setAttribute('aria-expanded','false');setList(b.dataset.list,true);});}
    m.hidden=!open;$('workspaceBtn').setAttribute('aria-expanded',String(open));};
  $('helpBtn').onclick=e=>{e.stopPropagation();const h=$('helpPop');h.hidden=!h.hidden;
    $('helpBtn').setAttribute('aria-expanded',String(!h.hidden));};
  $('addBtn').onclick=e=>{e.stopPropagation();const m=$('addMenu');if(m.hidden)openAddMenu();else closeAddMenu();};
  $('tabAdd').onclick=()=>focusTickerSearch();
  $('componentsBtn').onclick=()=>{
    if(innerWidth<=900){document.body.dataset.mobile='lista';syncMobileTabs();renderWatchlist();return;}
    const off=document.body.classList.toggle('no-panels');
    $('componentsBtn').setAttribute('aria-pressed',String(!off));resize();};
  document.querySelectorAll('[data-mobile-tab]').forEach(b=>b.onclick=()=>{
    const t=b.dataset.mobileTab;
    if(t==='warren'){document.body.dataset.mobile='grafico';
      if(state.panel!=='warren')openWarren();syncMobileTabs();return;}
    if(t==='radar'||t==='boleta'||t==='noticias'||t==='posicoes'){closePanel();closeMenus();setRightModule(t==='boleta'?'ordens':t);syncMobileTabs();return;}
    document.body.dataset.mobile=t;
    if(t==='lista')closePanel();
    if(t==='grafico'){closePanel();closeMenus();
      if(typeof closePopovers==='function')closePopovers();
      if(typeof hideResults==='function')hideResults();}
    syncMobileTabs();
    if(t==='lista')renderWatchlist();
    if(t==='grafico')resize();});
  $('eyeBtn').onclick=()=>toggleHideDrawings();
  $('indTopBtn').onclick=e=>{e.stopPropagation();togglePanel('ind');};
  $('stratTopBtn').onclick=e=>{e.stopPropagation();togglePanel('strat');};
  const wtb=$('warrenTopBtn');if(wtb)wtb.onclick=e=>{e.stopPropagation();openWarren();};
  $('candleBtn').onclick=()=>{state.candleStyle=state.candleStyle==='hollow'?'solid':'hollow';syncHead();draw();};
  $('alertBtn').onclick=()=>{state.panel='settings';buildControls();
    const p=$('sidePanel');if(p){const sub=p.querySelector('.sub');
      if(sub)sub.textContent='Alertas de preço exigiriam cotação ao vivo — fora deste protótipo com delay. Abaixo, só ajustes de aparência.';}};
  $('maxBtn').onclick=async()=>{
    const on=document.body.classList.toggle('maximized');
    $('maxBtn').setAttribute('aria-pressed',String(on));
    try{
      if(on&&document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();
      else if(!on&&document.fullscreenElement)await document.exitFullscreen();
    }catch(e){}
    resize();};
  document.addEventListener('fullscreenchange',()=>{
    if(!document.fullscreenElement&&document.body.classList.contains('maximized')){
      document.body.classList.remove('maximized');$('maxBtn').setAttribute('aria-pressed','false');resize();}});
  $('rpToggle').onclick=()=>setModuleHidden(true);
  const mtb=$('moduleToggleBtn');if(mtb)mtb.onclick=()=>toggleModuleArea();
  const mst=$('moduleShowTab');if(mst)mst.onclick=()=>toggleModuleArea();
  bindCtlToggle('radarCtlToggle','radarCtl');
  const nct=$('newsCtlToggle');
  if(nct)nct.onclick=()=>{
    const open=$('rpNoticias').classList.toggle('ctl-open');
    nct.setAttribute('aria-expanded',String(open));};
  syncCtlIndicators();
  document.querySelectorAll('[data-rp-tab]').forEach(b=>b.onclick=()=>{state.rpTab=b.dataset.rpTab;renderRightPanel();});
  const setQty=v=>{state.qty=Math.max(1,Math.min(1000000,Math.round(v)||100));
    $('qtyInput').value=state.qty;renderRightPanel();};
  $('qtyMinus').onclick=()=>setQty(state.qty-100);
  $('qtyPlus').onclick=()=>setQty(state.qty+100);
  $('qtyInput').onchange=e=>setQty(+e.target.value);
  document.querySelectorAll('#qtyChips button').forEach(b=>b.onclick=()=>setQty(+b.dataset.qty));
  ['btnCM','btnVM','btnZerar','btnCancelar'].forEach(id=>{$(id).onclick=()=>{$('orderWarn').hidden=false;};});
}

/* ---------- preferências persistidas (ticker/TF/recentes/lista/qtd) ---------- */
function savePrefs(){safeSet('flowia:prefs',{ticker:state.ticker,tf:state.tf,
  recents:state.recents.slice(0,6),listName:state.listName,qty:state.qty,
  chartType:state.chartType,showGrid:state.showGrid,showWatermark:state.showWatermark,
  showCrosshair:state.showCrosshair,showLastPrice:state.showLastPrice,
  logScale:state.logScale,invertScale:state.invertScale,
  radarTab:state.radar.tab,radarLiq:state.radar.liq,radarMaxPrice:state.radar.maxPrice,radarMovSort:state.radar.mov.sort,radarMovMin:state.radar.mov.minFin,
  radarQ:state.radar.q},
  'as preferências');}
function restorePrefs(){
  try{const p=JSON.parse(localStorage.getItem('flowia:prefs')||'null');
    if(!p||typeof p!=='object')return;
    if(plausibleTicker(p.ticker))state.ticker=p.ticker;
    if(TFS.some(x=>x[0]===p.tf))state.tf=p.tf;
    if(Array.isArray(p.recents))state.recents=p.recents.filter(plausibleTicker).slice(0,6);
    if(typeof p.listName==='string'&&p.listName)state.listName=p.listName;
    if(isFinite(p.qty))state.qty=Math.max(1,Math.min(1000000,Math.round(p.qty)));
    if(typeof p.chartType==='string')state.chartType=p.chartType;
    ['showGrid','showWatermark','showCrosshair','showLastPrice','logScale','invertScale']
      .forEach(k=>{if(typeof p[k]==='boolean')state[k]=p[k];});
    if(['radar','mov','sub','all'].includes(p.radarTab))state.radar.tab=p.radarTab;
    if(['altas','baixas','finvol','relvol'].includes(p.radarMovSort))state.radar.mov.sort=p.radarMovSort;
    if(isFinite(p.radarMovMin)&&p.radarMovMin>0)state.radar.mov.minFin=p.radarMovMin;
    if(isFinite(p.radarLiq))state.radar.liq=p.radarLiq;
    if(isFinite(p.radarMaxPrice))state.radar.maxPrice=p.radarMaxPrice;
    if(typeof p.radarQ==='string')state.radar.q=p.radarQ.slice(0,40);
  }catch(e){}
}
setInterval(()=>{if(typeof savePrefs==='function')savePrefs();},15000);
document.addEventListener('visibilitychange',()=>{if(document.hidden)savePrefs();});
(async()=>{
  loadIndInstances();loadStratInstances();
  try{state.panelPos=JSON.parse(localStorage.getItem('grafico-pro:painel')||'null');}catch(e){}
  try{state.panelSize=JSON.parse(localStorage.getItem('grafico-pro:painel-tamanho')||'null');}catch(e){}
  try{state.legendPos=JSON.parse(localStorage.getItem('grafico-pro:legenda')||'null');}catch(e){}
  try{const po=JSON.parse(localStorage.getItem('grafico-pro:pattern-label')||'null');
    if(po&&isFinite(po.x)&&isFinite(po.y))state.patternLabelOffset=po;}catch(e){}
  try{const pls=JSON.parse(localStorage.getItem('grafico-pro:pattern-labels')||'null');
    if(pls&&typeof pls==='object')Object.keys(pls).forEach(k=>{
      const o=pls[k];
      if(o&&isFinite(o.x)&&isFinite(o.y))setPatternLabelOff(k,o);});}catch(e){}
  buildControls();bindMesa();bindInvestingUi();syncMobileTabs();bindLiveUi();bindRadarModule();bindNoticiasModule();bindPositionsModule();restoreModuleHidden();
  try{const savedMod=localStorage.getItem('grafico-pro:modulo-direito');
    if(savedMod==='radar'||savedMod==='ordens'||savedMod==='noticias'||savedMod==='posicoes')setRightModule(savedMod,{show:false});}catch(e){}
  const trash=$('selTrash');
  if(trash)trash.onclick=e=>{e.stopPropagation();deleteSelectedElement();};
  syncSelTrash();
  bindLegendDrag();bindDeskPanels();
  const subBox=$('subControls');
  if(subBox)subBox.addEventListener('pointermove',e=>{
    if(!geom||subDragActive)return;
    const r=$('wrap').getBoundingClientRect();
    const pos={x:e.clientX-r.left,y:e.clientY-r.top};
    state.cross=geom.idxAt(pos.x);state.crossY=pos.y;draw();
  });
  restorePrefs();
  for(let attempt=0;attempt<3&&!state.index;attempt++){
    try{const ctl=new AbortController();
      const killer=setTimeout(()=>ctl.abort(),12000);
      const r=await fetch('data-pro/index.json',{signal:ctl.signal});
      clearTimeout(killer);
      if(!r.ok)throw new Error('HTTP '+r.status);
      state.index=await r.json();
    }catch(e){state.indexError=friendlyError(e);
      if(attempt<2)await new Promise(r=>setTimeout(r,1200*(attempt+1)));}
  }
  if(!state.index)showMsg('<div><b style="color:var(--amber)">Não consegui carregar o índice de papéis</b><br>'+
    escHtml(state.indexError||'sem rede')+'<br>O gráfico tenta importar o papel direto da fonte.<br><br>'+
    '<button class="pbtn" id="indexRetryBtn" style="min-height:44px;padding:10px 18px">Tentar novamente</button></div>');
  const _irb=$('indexRetryBtn');if(_irb)_irb.onclick=()=>location.reload();
  const _qm=new URLSearchParams(location.search).get('module');
  if(_qm==='noticias'||_qm==='radar'||_qm==='posicoes')setRightModule(_qm);
  const _qt=new URLSearchParams(location.search).get('ticker');
  await selectTicker(_qt?_qt.toUpperCase().replace(/[^A-Z0-9]/g,''):(state.ticker||'PETR4'));
  renderWatchlist();renderTabs();renderRightPanel();renderPositionsModule();
  if(_qm==='noticias'||_qm==='radar'||_qm==='posicoes')setRightModule(_qm);
  resize();
})();
