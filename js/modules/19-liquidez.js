/* Ferramenta de liquidez (v26): pontos de compra/venda no menu lateral.
   Leitura sem look-ahead: pivôs fractais confirmados, topos/fundos
   iguais ou quase iguais agrupados e máxima/mínima do pregão anterior
   nos TFs intradiários. Liquidez de COMPRA fica acima dos topos (stops
   de vendidos / rompimento de comprados); liquidez de VENDA fica
   abaixo dos fundos (stops de comprados / rompimento de vendidos).
   É leitura de onde stops tendem a ficar — não é garantia nem
   recomendação. Padrão enxuto: no máximo 2 marcas por lado. */
'use strict';

const LiquidityCore = (() => {
  const SP_DAY = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
    day: '2-digit' });
  const dayKey = t => SP_DAY.format(new Date(t * 1000));

  function atr(bars, period) {
    const n = bars.length, p = Math.min(period || 14, n - 1);
    if (p < 1) return 0;
    let sum = 0;
    for (let i = n - p; i < n; i++) {
      const b = bars[i], prev = bars[i - 1];
      sum += Math.max(b.h - b.l,
        Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
    }
    return sum / p;
  }

  /* pivôs fractais confirmados: k candles de cada lado já fechados;
     o último candle nunca é pivô (ainda pode mudar / sem confirmação) */
  function pivots(bars, k, start) {
    const out = [], n = bars.length;
    for (let i = Math.max(k, start); i < n - k; i++) {
      let isHigh = true, isLow = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (bars[j].h > bars[i].h || (bars[j].h === bars[i].h && j < i))
          isHigh = false;
        if (bars[j].l < bars[i].l || (bars[j].l === bars[i].l && j < i))
          isLow = false;
      }
      if (isHigh) out.push({ side: 'compra', idx: i, price: bars[i].h });
      if (isLow) out.push({ side: 'venda', idx: i, price: bars[i].l });
    }
    return out;
  }

  function prominence(bars, p) {
    const a = Math.max(0, p.idx - 12), b = Math.min(bars.length - 1, p.idx + 12);
    let extreme = p.side === 'compra' ? Infinity : -Infinity;
    for (let i = a; i <= b; i++)
      extreme = p.side === 'compra'
        ? Math.min(extreme, bars[i].l) : Math.max(extreme, bars[i].h);
    return Math.abs(p.price - extreme);
  }

  /* máxima/mínima do pregão anterior (só TF intradiário) */
  function prevDayLevels(bars, tf) {
    if (tf !== '15m' && tf !== '30m' && tf !== '60m') return [];
    const lastDay = dayKey(bars[bars.length - 1].t);
    let prevDay = null;
    for (let i = bars.length - 1; i >= 0; i--) {
      const d = dayKey(bars[i].t);
      if (d !== lastDay) { prevDay = d; break; }
    }
    if (!prevDay) return [];
    let hi = null, lo = null;
    bars.forEach((b, i) => {
      if (dayKey(b.t) !== prevDay) return;
      if (!hi || b.h > hi.price) hi = { side: 'compra', idx: i, price: b.h };
      if (!lo || b.l < lo.price) lo = { side: 'venda', idx: i, price: b.l };
    });
    return [hi, lo].filter(Boolean)
      .map(p => ({ ...p, source: 'pregão anterior' }));
  }

  function stateOf(bars, level, tol) {
    const last = bars[bars.length - 1];
    const beyond = level.side === 'compra'
      ? b => b.h > level.price + tol * 0.5
      : b => b.l < level.price - tol * 0.5;
    const closedBeyond = level.side === 'compra'
      ? last.c > level.price : last.c < level.price;
    let swept = false;
    for (let i = level.lastIdx + 1; i < bars.length; i++)
      if (beyond(bars[i])) { swept = true; break; }
    if (closedBeyond) return 'rompida';
    if (swept) return 'varrida';
    return 'intacta';
  }

  /* density: 'enxuta' | 'normal' | 'completa' (teto por lado) */
  function compute(bars, opts) {
    opts = opts || {};
    const tf = opts.tf || '60m';
    const cap = { enxuta: 2, normal: 3, completa: 4 }[opts.density] || 2;
    if (!bars || bars.length < 30) return { levels: [], atr: 0, tol: 0 };
    const n = bars.length;
    const window = Math.min(n, opts.window || 240);
    const start = n - window;
    const a = atr(bars.slice(start), 14) || bars[n - 1].c * 0.01;
    const tol = Math.max(0.22 * a, bars[n - 1].c * 0.0012);
    const k = tf === '1wk' ? 2 : 3;

    const raw = pivots(bars, k, start).map(p => ({
      ...p, prom: prominence(bars, p), source: 'pivô' }));
    prevDayLevels(bars, tf).forEach(p => {
      if (p.idx >= start - 40) raw.push({ ...p, prom: a, prevDay: true });
    });

    const levels = [];
    ['compra', 'venda'].forEach(side => {
      const pts = raw.filter(p => p.side === side)
        .sort((x, y) => x.price - y.price);
      const clusters = [];
      pts.forEach(p => {
        const c = clusters[clusters.length - 1];
        /* diâmetro do agrupamento limitado: sem isso a cadeia de
           preços próximos anda longe e funde níveis diferentes */
        const fits = c && p.price - c.lo <= tol * 1.6 &&
          Math.abs(p.price - c.anchor) <= tol;
        if (fits) {
          c.touches += 1;
          c.lo = Math.min(c.lo, p.price);
          c.price = side === 'compra'
            ? Math.max(c.price, p.price) : Math.min(c.price, p.price);
          c.firstIdx = Math.min(c.firstIdx, p.idx);
          c.lastIdx = Math.max(c.lastIdx, p.idx);
          c.prom = Math.max(c.prom, p.prom);
          if (p.prevDay) c.prevDay = true;
        } else {
          clusters.push({ side, price: p.price, anchor: p.price,
            lo: p.price, touches: 1,
            firstIdx: p.idx, lastIdx: p.idx, prom: p.prom,
            prevDay: !!p.prevDay });
        }
      });
      const last = bars[n - 1].c;
      clusters.forEach(c => {
        c.distPct = (c.price / last - 1) * 100;
        c.distAtr = Math.abs(c.price - last) / a;
        c.state = stateOf(bars, c, tol);
        const recency = (c.lastIdx - start) / Math.max(1, window);
        c.score = c.touches * 2 + Math.min(2.5, c.prom / a)
          + recency * 1.6 + (c.prevDay ? 1.2 : 0)
          - Math.min(3, c.distAtr * 0.35)
          - (c.state === 'intacta' ? 0 : 1.4);
        c.strength = c.touches >= 3 || c.score >= 7.5 ? 3
          : c.touches === 2 || c.score >= 5 ? 2 : 1;
        c.source = c.prevDay
          ? (c.touches > 1 ? 'pregão anterior + toques' : 'pregão anterior')
          : c.touches > 1 ? c.touches + ' toques' : 'pivô';
      });
      const kept = clusters
        .filter(c => c.touches >= 2 || c.prevDay || c.prom >= 1.15 * a)
        /* liquidez útil fica do lado certo do preço: compra acima,
           venda abaixo. Rompida (preço fechou além) já foi tomada e
           sai; varrida (pavio além e voltou) fica, em cinza. */
        .filter(c => c.state !== 'rompida')
        .filter(c => side === 'compra'
          ? c.price >= last - 0.25 * a : c.price <= last + 0.25 * a)
        .filter(c => c.distAtr <= 8)
        .sort((x, y) => y.score - x.score);
      /* sem empilhar níveis colados: separação mínima entre marcas
         do mesmo lado, senão vira poluição visual */
      const spaced = [];
      for (const c of kept) {
        if (spaced.length >= cap) break;
        if (spaced.some(k => Math.abs(k.price - c.price) < 1.2 * a))
          continue;
        spaced.push(c);
      }
      levels.push(...spaced);
    });
    levels.sort((x, y) => y.price - x.price);
    return { levels, atr: a, tol, window, cap };
  }

  return { compute, pivots, atr, prevDayLevels };
})();
if (typeof globalThis !== 'undefined') globalThis.LiquidityCore = LiquidityCore;

/* ---------- ferramenta no menu lateral + desenho no gráfico ---------- */
const LIQ_COLORS={
  dark:{compra:'#22C55E',venda:'#FB7185',swept:'#94A3B8'},
  light:{compra:'#15803D',venda:'#BE123C',swept:'#64748B'}};
let liqCacheKey='',liqResult=null,liqPanelOpen=false;
function saveLiquidityPrefs(){
  try{localStorage.setItem('grafico-pro:liquidez',JSON.stringify(
    {on:!!state.liquidity.on,density:state.liquidity.density}));}catch(e){}
}
function loadLiquidityPrefs(){
  try{const p=JSON.parse(localStorage.getItem('grafico-pro:liquidez')||'null');
    if(p&&typeof p==='object'){
      if(typeof p.on==='boolean')state.liquidity.on=p.on;
      if(['enxuta','normal','completa'].includes(p.density))
        state.liquidity.density=p.density;
    }}catch(e){}
}
function liquidityPanel(){
  let panel=document.getElementById('liqPanel');
  if(panel)return panel;
  panel=document.createElement('div');
  panel.id='liqPanel';panel.hidden=true;
  panel.innerHTML=
    '<button id="liqPanelHead" aria-expanded="false" '+
    'aria-label="Legenda da liquidez">'+
    '<span>💧 Liquidez</span>'+
    '<span class="liq-buy">compra ↑</span>'+
    '<span class="liq-sell">venda ↓</span>'+
    '<span id="liqCount"></span>'+
    '<span class="liq-chev" aria-hidden="true">⌄</span></button>'+
    '<div id="liqPanelBody" hidden>'+
    '<p><span class="liq-buy">Compra</span> acima dos topos: stops de '+
    'vendidos e rompimento de comprados. '+
    '<span class="liq-sell">Venda</span> abaixo dos fundos: stops de '+
    'comprados. Bloco maior = zona onde a liquidez tende a estar; '+
    'cinza = já varrida. Leitura de onde stops tendem a ficar — '+
    'não é garantia.</p>'+
    '<div class="liq-row"><span>Densidade</span>'+
    '<span class="liq-seg" role="group" aria-label="Densidade das marcas">'+
    ['enxuta','normal','completa'].map(d=>
      '<button type="button" data-liq-density="'+d+'">'+
      d[0].toUpperCase()+d.slice(1)+'</button>').join('')+
    '</span></div></div>';
  const wrap=document.getElementById('wrap');
  if(wrap)wrap.appendChild(panel);
  panel.querySelector('#liqPanelHead').onclick=()=>{
    liqPanelOpen=!liqPanelOpen;syncLiquidityPanel();};
  panel.querySelectorAll('[data-liq-density]').forEach(b=>{
    b.onclick=()=>{state.liquidity.density=b.dataset.liqDensity;
      liqCacheKey='';saveLiquidityPrefs();syncLiquidityPanel();draw();};});
  return panel;
}
function syncLiquidityPanel(count){
  const panel=liquidityPanel();
  panel.hidden=!state.liquidity.on;
  const head=panel.querySelector('#liqPanelHead');
  head.setAttribute('aria-expanded',String(liqPanelOpen));
  panel.querySelector('#liqPanelBody').hidden=!liqPanelOpen;
  panel.querySelector('.liq-chev').textContent=liqPanelOpen?'⌃':'⌄';
  const c=document.getElementById('liqCount');
  if(c&&count!=null)c.textContent='· '+count;
  panel.querySelectorAll('[data-liq-density]').forEach(b=>{
    const on=b.dataset.liqDensity===state.liquidity.density;
    b.classList.toggle('on',on);
    b.setAttribute('aria-pressed',String(on));});
  const btn=document.getElementById('liqRailBtn');
  if(btn){btn.classList.toggle('on',state.liquidity.on);
    btn.setAttribute('aria-pressed',String(state.liquidity.on));}
  /* painel da estrutura empilha acima deste, sem sobrepor */
  if(typeof syncStructurePanel==='function')syncStructurePanel();
}
function toggleLiquidity(){
  state.liquidity.on=!state.liquidity.on;
  saveLiquidityPrefs();syncLiquidityPanel(
    liqResult?liqResult.levels.length:null);draw();
}
function liquidityResult(){
  const bars=state.bars;
  if(!bars.length)return{levels:[],atr:0};
  const last=bars[bars.length-1];
  const key=[state.ticker,state.tf,bars.length,last.t,last.c,
    state.liquidity.density].join('|');
  if(key!==liqCacheKey){
    liqCacheKey=key;
    liqResult=LiquidityCore.compute(bars,
      {tf:state.tf,density:state.liquidity.density});
    syncLiquidityPanel(liqResult.levels.length);
  }
  return liqResult;
}
function drawLiquidity(){
  const info={on:!!state.liquidity.on,density:state.liquidity.density,
    count:0,levels:[],rail:!!document.getElementById('liqRailBtn'),
    blockH:0};
  window.__liquidityInfo=info;
  if(!state.liquidity.on||!geom||!state.bars.length){
    const panel=document.getElementById('liqPanel');
    if(panel)panel.hidden=true;
    return;
  }
  const res=liquidityResult();
  const light=themeDerived().light;
  const col=light?LIQ_COLORS.light:LIQ_COLORS.dark;
  const visible=res.levels.filter(lv=>{
    const y=geom.Y(lv.price);
    return y>-40&&y<geom.priceH+40;});
  info.count=visible.length;
  info.levels=visible.map(lv=>({side:lv.side,price:lv.price,
    touches:lv.touches,strength:lv.strength,state:lv.state,
    distPct:+lv.distPct.toFixed(2),source:lv.source}));
  /* bloco de liquidez MAIOR: faixa alta ao redor do nível
     (~0,75 ATR, entre 26 e 42px), translúcida para não cobrir
     os candles, curta: do toque mais recente até a borda */
  const atrPx=Math.abs(geom.Y(res.atr)-geom.Y(0))||24;
  const blockH=Math.max(26,Math.min(42,atrPx*0.75));
  info.blockH=Math.round(blockH);
  ctx.save();
  ctx.beginPath();ctx.rect(0,0,geom.plotW,geom.priceH);ctx.clip();
  const labels=[];
  visible.forEach(lv=>{
    const y=geom.Y(lv.price);
    const swept=lv.state!=='intacta';
    const color=swept?col.swept:col[lv.side];
    const minW=Math.min(150,geom.plotW*0.42);
    let x0=geom.X(Math.max(geom.start,lv.lastIdx));
    x0=Math.max(0,Math.min(x0,geom.plotW-minW));
    const top=lv.side==='compra'?y-blockH:y;
    ctx.globalAlpha=swept?0.06:0.10+lv.strength*0.03;
    ctx.fillStyle=color;
    ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(x0,top,geom.plotW-x0,blockH,5);
    else ctx.rect(x0,top,geom.plotW-x0,blockH);
    ctx.fill();
    ctx.globalAlpha=swept?0.4:0.6;
    ctx.strokeStyle=color;ctx.lineWidth=1;
    ctx.setLineDash(swept?[3,5]:[]);
    ctx.beginPath();
    ctx.moveTo(x0,Math.round(y)+0.5);
    ctx.lineTo(geom.plotW,Math.round(y)+0.5);
    ctx.stroke();ctx.setLineDash([]);
    const sign=lv.distPct>=0?'+':'';
    labels.push({lv,y,top,color,swept,
      text:(lv.side==='compra'?'Compra ':'Venda ')+
        fmt(lv.price)+' · '+sign+fmt(lv.distPct,1)+'%'+
        (swept?' · varrida':'')});
  });
  /* etiquetas curtas dentro do bloco, à direita, sem sobreposição */
  ctx.font='600 9.5px Inter,sans-serif';
  labels.sort((a,b)=>a.y-b.y);
  let prevBottom=-Infinity;
  labels.forEach(lb=>{
    lb.w=ctx.measureText(lb.text).width+12;lb.h=15;
    lb.x=Math.max(4,geom.plotW-lb.w-5);
    lb.topL=Math.max(2,Math.min(geom.priceH-lb.h-2,
      lb.top+(blockH-lb.h)/2));
    if(lb.topL<prevBottom+3)lb.topL=prevBottom+3;
    if(lb.topL+lb.h>geom.priceH-2)lb.topL=geom.priceH-lb.h-2;
    prevBottom=lb.topL+lb.h;});
  for(let i=labels.length-2;i>=0;i--){
    const maxTop=labels[i+1].topL-labels[i].h-3;
    if(labels[i].topL>maxTop)labels[i].topL=Math.max(2,maxTop);}
  labels.forEach(lb=>{
    ctx.globalAlpha=lb.swept?0.7:0.9;
    ctx.fillStyle=light?'#FFFFFF':'#0B1220';
    ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(lb.x,lb.topL,lb.w,lb.h,7);
    else ctx.rect(lb.x,lb.topL,lb.w,lb.h);
    ctx.fill();
    ctx.globalAlpha=1;ctx.fillStyle=lb.color;
    ctx.textAlign='left';ctx.textBaseline='middle';
    ctx.fillText(lb.text,lb.x+6,lb.topL+lb.h/2+0.5);});
  ctx.restore();
}
if(typeof document!=='undefined'&&typeof state!=='undefined'){
  loadLiquidityPrefs();liquidityPanel();syncLiquidityPanel(null);
}
