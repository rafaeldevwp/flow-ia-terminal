/* busca */
let selIdx=0,curResults=[];
function hideResults(){$('results').hidden=true;
  const si=$('search');if(si)si.setAttribute('aria-expanded','false');}
function search(q){
  q=q.trim().toUpperCase();const box=$('results');
  if(!state.index){box.hidden=true;return;}
  const all=state.index.tickers.map(t=>{const c=state.index.coverage[t];
    const alias=typeof RENAMED_ALIASES!=='undefined'?RENAMED_ALIASES[t]:'';
    return{t,sec:c.sector+(alias?' · renomeado → '+alias:''),name:c.name||'',fin:c.finVol20||0,
    alias:alias||'',
    ok:Object.values(c.tfs).some(n=>n>0)};});
  /* índice do Radar (1.665 com métricas) entra na busca por ticker/nome */
  if(state.radar&&state.radar.data&&Array.isArray(state.radar.data.rows)){
    const seen=new Set(all.map(x=>x.t));
    state.radar.data.rows.forEach(r=>{if(r&&r.ticker&&!seen.has(r.ticker))
      all.push({t:r.ticker,sec:(r.sector||'Radar')+' · importar sob demanda',
        name:r.name||'',fin:0,alias:'',ok:true,radar:true});});
  }
  /* v43: universo expandido do paper (189 líquidos incl. BDRs) na
     busca, com liquidez e rótulo oficial/exploração; fora dos 20 a
     validação não muda — é só seleção/exploração visual */
  if(Array.isArray(globalThis.FG_PAPER_UNIVERSO)){
    const official=(typeof PaperMacdCore!=='undefined'&&
      PaperMacdCore.RULE.universe)||[];
    const byT=new Map(all.map(x=>[x.t,x]));
    globalThis.FG_PAPER_UNIVERSO.forEach(u=>{
      const tag=official.includes(u.t)?'paper oficial (20)'
        :'paper exploração'+(u.k==='BDR'?' · BDR (câmbio embutido)':'');
      const hit=byT.get(u.t);
      if(hit){hit.fin=Math.max(hit.fin||0,(u.v||0)*1e6);
        if(!hit.sec.includes('paper'))hit.sec+=' · '+u.k+' · '+tag;
        if(!hit.name)hit.name=u.n||'';}
      else all.push({t:u.t,sec:u.k+' · '+tag,name:u.n||'',
        fin:(u.v||0)*1e6,alias:'',ok:true,paperUniverse:true});
    });
  }
  if(!(state.radar&&state.radar.data)&&
      typeof ensureRadarData==='function'&&q.length>=2&&!search._radarTried){
    /* uma tentativa só: se o snapshot falhar, re-buscar aqui viraria
       loop infinito de fetch+search com a busca focada */
    search._radarTried=true;
    ensureRadarData().then(()=>{if(state.radar.data&&
      document.activeElement===$('search'))search($('search').value);});
  }
  /* ticker exato do catálogo SEMPRE primeiro (antes de importar e
     antes de qualquer outro que só começa com o texto digitado) */
  const rank=x=>x.t===q?0:x.t.startsWith(q)?1:2;
  curResults=all.filter(x=>!q||x.t.includes(q)||x.name.toUpperCase().includes(q)||(x.alias&&x.alias.includes(q)))
    .sort((a,b)=>(rank(a)-rank(b))||(b.fin-a.fin)||a.t.localeCompare(b.t)).slice(0,14);
  /* qualquer papel do universo/Radar: ticker digitado fora do
     catálogo vira opção de importação sob demanda */
  if(plausibleTicker(q)&&!all.some(x=>x.t===q)&&!all.some(x=>x.alias===q))
    curResults=[{t:q,sec:'importar sob demanda (Yahoo, delay ~15 min)',name:'',fin:0,ok:true},...curResults].slice(0,14);
  selIdx=0;
  box.innerHTML=curResults.length?curResults.map((x,i)=>'<button data-t="'+x.t+'" role="option" aria-selected="'+(i===selIdx)+'" class="'+(i===selIdx?'sel':'')+'"><span><b>'+x.t+'</b> <span class="sec">'+x.sec+(x.fin?' · R$ '+fmt(x.fin/1e6)+' mi/dia':'')+'</span></span>'+(x.ok?'':'<span class="nodata">sem dados</span>')+'</button>').join('')
    :'<button disabled>Nenhum papel encontrado no catálogo</button>';
  box.hidden=false;
  $('search').setAttribute('aria-expanded','true');
  if(typeof closePopovers==='function')closePopovers();
  if(typeof closeMenus==='function')closeMenus();
  box.querySelectorAll('button[data-t]').forEach(b=>b.onclick=()=>selectTicker(b.dataset.t));
}
$('search').addEventListener('input',e=>search(e.target.value));
$('search').addEventListener('focus',e=>{search(e.target.value);e.target.select();});
$('search').addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();
    selIdx=Math.max(0,Math.min(curResults.length-1,selIdx+(e.key==='ArrowDown'?1:-1)));
    [...$('results').children].forEach((el,i)=>{el.classList.toggle('sel',i===selIdx);
      el.setAttribute('aria-selected',String(i===selIdx));});}
  else if(e.key==='Enter'){const q=e.target.value.trim().toUpperCase();
    const exact=curResults.find(x=>x.t===q)||curResults.find(x=>x.alias===q);
    const pick=exact||curResults[selIdx];
    if(pick)selectTicker(pick.t);
    else if(plausibleTicker(q))selectTicker(q);
    else showToast('Ticker não reconhecido: use um código da B3, ex.: PETR4, ABCP11, M1TA34.');}
  else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();hideResults();
    if(typeof closeAddMenu==='function')closeAddMenu();
    if(typeof closePopovers==='function')closePopovers();}});
$('clearSearch').onclick=()=>{$('search').value='';$('search').focus();search('');};
document.addEventListener('click',e=>{if(!e.target.closest('.search'))hideResults();
  /* painel flutuante não fecha ao clicar no gráfico (desktop): só ✕/Esc/botão */
  if(!e.target.closest('#workspaceBtn')&&!e.target.closest('#workspaceMenu')){$('workspaceMenu').hidden=true;$('workspaceBtn').setAttribute('aria-expanded','false');}
  if(!e.target.closest('#helpBtn')&&!e.target.closest('#helpPop')){$('helpPop').hidden=true;$('helpBtn').setAttribute('aria-expanded','false');}
  if(!e.target.closest('#addBtn')&&!e.target.closest('#addMenu'))closeAddMenu();});
new ResizeObserver(resize).observe($('wrap'));
/* registro/atualização do SW: js/modules/17-update.js */


/* ---------- PWA: instalar no celular ---------- */
(function(){
  const btn=$('installBtn'),pop=$('installPop');if(!btn)return;
  const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  if(standalone)return; /* já instalado: sem botão */
  let deferred=null;
  const show=()=>{btn.hidden=false;};
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;show();});
  addEventListener('appinstalled',()=>{deferred=null;btn.hidden=true;if(pop)pop.hidden=true;});
  /* só mostra quando instalável de verdade: prompt do navegador ou
     iOS Safari (instrução manual). Nada de botão morto no desktop. */
  const isIos=/iphone|ipad|ipod/i.test(navigator.userAgent);
  if(isIos)setTimeout(show,2500);
  btn.onclick=async()=>{
    if(deferred){const d=deferred;deferred=null;d.prompt();
      try{const r=await d.userChoice;if(r&&r.outcome==='accepted')btn.hidden=true;}catch(e){}
      return;}
    if(pop)pop.hidden=!pop.hidden;
  };
  document.addEventListener('click',e=>{
    if(pop&&!pop.hidden&&!e.target.closest('#installBtn')&&!e.target.closest('#installPop'))
      pop.hidden=true;});
})();

/* ---------- mesa de componentes (lista, abas, boleta sem ordem) ---------- */
const DESTAQUES=['PETR4','VALE3','ITUB4','BBDC4','B3SA3','WEGE3','ASAI3','LREN3','RAIL3','VBBR3','BOVA11','MGLU3'];
function listNames(){return state.index?['Mais líquidos',...Object.keys(state.index.sectors)]:['Mais líquidos'];}
function listTickers(name){
  if(!state.index)return[];
  if(name==='Mais líquidos'){
    const w=state.index.liquidos&&state.index.liquidos.watchlist;
    return (w&&w.length?w:DESTAQUES).filter(t=>state.index.coverage[t]);}
  return state.index.sectors[name]||[];
}
function hasData(t){const c=state.index&&state.index.coverage[t];return!!c&&Object.values(c.tfs).some(n=>n>0);}
/* preço/variação reais do snapshot diário já carregado; sem carregar = null (não inventa) */
function quoteOf(t){
  const d=state.cache[t];
  if(!d){const c=state.index&&state.index.coverage[t];
    return c&&c.price!=null?{price:c.price,chg:c.changePct,asOf:state.index.generatedAt||null,snapshot:true}:null;}
  const rows=d.series['1d']||[];if(!rows.length)return null;
  const last=rows[rows.length-1],prev=rows[rows.length-2];
  return{price:last[4],chg:prev&&prev[4]?(last[4]/prev[4]-1)*100:null,asOf:last[0]*1000,snapshot:true};
}
let quoteRenderTimer=null;
function ensureQuotes(tickers){
  tickers.forEach(t=>{
    if(state.cache[t]||state.quoteLoading[t]||!hasData(t)||quoteOf(t))return;
    state.quoteLoading[t]=1;
    loadTicker(t).then(()=>{delete state.quoteLoading[t];
      clearTimeout(quoteRenderTimer);
      quoteRenderTimer=setTimeout(()=>{renderWatchlist();renderTabs();},120);
    }).catch(()=>{delete state.quoteLoading[t];});
  });
}
function chgHtml(chg){
  if(chg==null)return'<span class="chg" style="color:var(--mut)">—</span>';
  return'<span class="chg" style="color:'+(chg>=0?'#16C784':'#FF3B5C')+'">'+(chg>=0?'+':'')+fmt(chg)+'%</span>';
}
function renderWatchlist(){
  const box=$('wlCards');if(!box||!state.index)return;
  $('wlTitle').textContent=state.listName;
  $('workspaceLabel').textContent=state.listName==='Mais líquidos'?'Mercado':state.listName;
  const sel=$('wlSelect');
  if(sel.options.length!==listNames().length)
    sel.innerHTML=listNames().map(n=>'<option value="'+n+'">'+n+'</option>').join('');
  sel.value=state.listName;
  const tickers=listTickers(state.listName);
  $('wlCount').textContent=tickers.length+' papéis';
  const st=box.scrollTop;
  box.innerHTML=tickers.map(t=>{
    const cov=state.index.coverage[t],sec=cov.sector,q=quoteOf(t),ok=hasData(t);
    const liq=cov.finVol20?' · R$ '+fmt(cov.finVol20/1e6)+' mi/dia':'';
    return'<button class="wl-card'+(t===state.ticker?' on':'')+'" data-wl="'+t+'" aria-pressed="'+(t===state.ticker)+'">'+
      '<span class="r1"><span class="tk">'+t+'</span><span class="pr">'+(q?'R$ '+fmt(q.price):ok?'…':'—')+'</span></span>'+
      '<span class="r2"><span class="sec">'+sec+liq+'</span>'+(ok?chgHtml(q?q.chg:null):'<span class="nodata">sem dados</span>')+'</span></button>';
  }).join('');
  box.scrollTop=st;
  box.querySelectorAll('[data-wl]').forEach(b=>b.onclick=()=>{
    document.body.classList.remove('show-list');syncListBtn();selectTicker(b.dataset.wl);});
  ensureQuotes(tickers);
}
function setList(name,open){
  state.listName=name;renderWatchlist();
  if(open){document.body.classList.add('show-list');syncListBtn();}
}
function syncListBtn(){const b=$('listBtn');if(b)b.setAttribute('aria-pressed',String(document.body.classList.contains('show-list')));}
function renderTabs(){
  const box=$('assetTabs');if(!box)return;
  box.innerHTML=state.recents.map(t=>{
    const q=quoteOf(t);
    return'<button class="atab'+(t===state.ticker?' on':'')+'" data-tab="'+t+'" aria-pressed="'+(t===state.ticker)+'" title="'+t+(q&&q.asOf?' · variação do snapshot de '+new Date(q.asOf).toLocaleDateString('pt-BR')+' (delay ~15 min)':'')+'">'+t+(q?chgHtml(q.chg):'')+'</button>';
  }).join('');
  box.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>selectTicker(b.dataset.tab));
  ensureQuotes(state.recents);
}
const RP_TABS={
  posicao:'<div class="rp-card"><span class="sim-tag">POSIÇÃO MANUAL</span><p>Cadastre uma compra/venda já feita em <b>💼 Posições</b> e acompanhe o resultado aberto com delay ~15 min. Nada aqui compra, vende ou zera de verdade.</p><button class="pos-open-btn" data-open-posicoes type="button">💼 Abrir Posições</button></div>',
  book:'<div class="rp-card"><div class="ttl">Book de ofertas</div><p>Sem book neste protótipo: exigiria cotação ao vivo. Nenhum preço de compra/venda foi inventado.</p></div>',
  negocios:'<div class="rp-card"><div class="ttl">Negócios</div><p>Sem negócios ao vivo neste protótipo. O gráfico usa snapshot real com delay ~15 min.</p></div>',
  ordens:'<div class="rp-card"><div class="ttl">Ordens</div><p>Nenhuma ordem enviada — e nenhuma pode ser enviada daqui. É estudo gráfico.</p></div>'};
function renderRightPanel(){
  const c=$('rpTabContent');if(c){c.innerHTML=RP_TABS[state.rpTab]||RP_TABS.posicao;
    c.querySelectorAll('[data-open-posicoes]').forEach(b=>b.onclick=()=>setRightModule('posicoes'));}
  document.querySelectorAll('[data-rp-tab]').forEach(b=>b.classList.toggle('on',b.dataset.rpTab===state.rpTab));
  const b=state.bars[state.bars.length-1],q=$('rpQuote');
  if(q){
    if(b){const chg=(b.c/b.o-1)*100,dq=quoteOf(state.ticker);
      q.innerHTML=
        '<div class="kv"><span class="k">'+state.ticker+' · '+(TFS.find(x=>x[0]===state.tf)||[])[1]+'</span><span class="v">R$ '+fmt(b.c)+'</span></div>'+
        '<div class="kv"><span class="k">Abertura</span><span class="v">'+fmt(b.o)+'</span></div>'+
        '<div class="kv"><span class="k">Máxima</span><span class="v">'+fmt(b.h)+'</span></div>'+
        '<div class="kv"><span class="k">Mínima</span><span class="v">'+fmt(b.l)+'</span></div>'+
        '<div class="kv"><span class="k">Fechamento</span><span class="v">'+fmt(b.c)+'</span></div>'+
        '<div class="kv"><span class="k">Variação do candle</span><span class="v" style="color:'+(chg>=0?'#16C784':'#FF3B5C')+'">'+(chg>=0?'+':'')+fmt(chg)+'%</span></div>'+
        (dq&&dq.chg!=null?'<div class="kv"><span class="k">Variação do dia</span><span class="v" style="color:'+(dq.chg>=0?'#16C784':'#FF3B5C')+'">'+(dq.chg>=0?'+':'')+fmt(dq.chg)+'%</span></div>':'')+
        '<div class="kv"><span class="k">Volume</span><span class="v">'+fmtVol(b.v)+'</span></div>'+
        '<div class="kv"><span class="k">Último candle</span><span class="v">'+fmtFull(b.t)+'</span></div>';
    }else q.innerHTML='<p style="color:var(--mut);font-size:12px;margin:0">Sem candles reais de '+state.ticker+' neste snapshot.</p>';
  }
  const total=$('qtyTotal');
  if(total)total.textContent=b?'R$ '+fmt(state.qty*b.c):'—';
  document.querySelectorAll('#qtyChips button').forEach(x=>x.classList.toggle('on',+x.dataset.qty===state.qty));
  if(typeof renderPositionBoletaSummary==='function')renderPositionBoletaSummary();
}
function syncMobileTabs(){
  /* Warren aberto = aba Warren ativa (não Gráfico junto) */
  const warrenOpen=typeof state!=='undefined'&&state.panel==='warren'&&
    document.body.dataset.mobile==='grafico';
  document.querySelectorAll('[data-mobile-tab]').forEach(b=>{
    const on=warrenOpen?b.dataset.mobileTab==='warren'
      :b.dataset.mobileTab===document.body.dataset.mobile;
    b.classList.toggle('on',on);
    b.setAttribute('aria-selected',String(on));});
}

