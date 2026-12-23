/* Protótipo: ferramenta de pontos de liquidez (compra/venda).
   NÃO faz parte da v25 oficial — só a página prototipo-liquidez.html
   carrega este arquivo. Reaproveita gráfico/dados reais do terminal
   e desenha sobre o mesmo canvas após cada redesenho oficial,
   como as linhas de dia da casca do app.

   Leitura (sem look-ahead): pivôs fractais confirmados (candles à
   direita já fechados), topos/fundos iguais ou quase iguais agrupados,
   máxima/mínima do pregão anterior nos TFs intradiários. Liquidez de
   COMPRA fica acima dos topos (stops de vendidos / rompimento de
   comprados); liquidez de VENDA fica abaixo dos fundos (stops de
   comprados / rompimento de vendidos). É leitura de onde stops
   tendem a ficar — não é garantia nem recomendação. */
'use strict';

/* ---------- núcleo puro (testável sem DOM) ---------- */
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
    const cap = { enxuta: 3, normal: 4, completa: 6 }[opts.density] || 4;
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
        .sort((x, y) => y.score - x.score)
        .slice(0, cap);
      levels.push(...kept);
    });
    levels.sort((x, y) => y.price - x.price);
    return { levels, atr: a, tol, window, cap };
  }

  return { compute, pivots, atr, prevDayLevels };
})();
if (typeof globalThis !== 'undefined') globalThis.LiquidityCore = LiquidityCore;

/* ---------- protótipo no navegador ---------- */
if (typeof document !== 'undefined' && typeof state !== 'undefined') {
  const liq = { on: true, density: 'normal', cacheKey: '', result: null,
    panelOpen: true };
  const COLORS = {
    dark: { compra: '#22C55E', venda: '#FB7185', swept: '#94A3B8' },
    light: { compra: '#15803D', venda: '#BE123C', swept: '#64748B' } };

  const style = document.createElement('style');
  style.textContent = `
    #liqBtn{flex:0 0 auto;min-height:32px;padding:0 7px;border:0;
      background:transparent;color:var(--mut);font:600 12.5px Inter,sans-serif;
      cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:5px}
    #liqBtn:hover{color:var(--txt)}
    #liqBtn.on{color:var(--acc);box-shadow:inset 0 -2px 0 var(--acc)}
    #liqBtn .liq-dot{width:7px;height:7px;border-radius:50%;
      background:currentColor;opacity:.35}
    #liqBtn.on .liq-dot{opacity:1}
    #liqPanel{position:absolute;left:10px;bottom:10px;z-index:6;
      max-width:min(320px,calc(100% - 20px));padding:10px 12px;
      border-radius:14px;border:1px solid var(--line);
      background:color-mix(in srgb,var(--panel) 88%,transparent);
      backdrop-filter:blur(8px);color:var(--txt);
      font:400 12px/1.5 Inter,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25)}
    #liqPanel h3{margin:0 24px 4px 0;font-size:12.5px;font-weight:700}
    #liqPanel p{margin:0 0 6px;color:var(--mut)}
    #liqPanel .liq-buy{color:#22C55E;font-weight:700}
    #liqPanel .liq-sell{color:#FB7185;font-weight:700}
    #liqPanel .liq-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    #liqPanel .liq-seg{display:inline-flex;border:1px solid var(--line);
      border-radius:999px;overflow:hidden}
    #liqPanel .liq-seg button{border:0;background:transparent;color:var(--mut);
      font:600 11.5px Inter,sans-serif;padding:0 10px;min-height:32px;cursor:pointer}
    #liqPanel .liq-seg button.on{color:var(--acc);
      box-shadow:inset 0 -2px 0 var(--acc)}
    #liqPanelClose{position:absolute;top:4px;right:6px;border:0;background:none;
      color:var(--mut);font-size:15px;cursor:pointer;min-width:32px;min-height:32px}
    @media(max-width:900px){
      /* barra do topo já cheia no celular: chip flutuante no gráfico */
      #liqBtn{position:absolute;bottom:8px;right:8px;z-index:7;
        min-height:44px;padding:0 12px;font-size:13px;border-radius:999px;
        border:1px solid var(--line);
        background:color-mix(in srgb,var(--panel) 88%,transparent);
        backdrop-filter:blur(8px)}
      #liqBtn .liq-dot{display:none}
      #liqPanel{left:54px;right:8px;bottom:60px;max-width:none}
      #liqPanel .liq-seg button{min-height:40px;padding:0 12px}
    }`;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'liqBtn';
  btn.type = 'button';
  btn.innerHTML = '<span class="liq-dot" aria-hidden="true"></span>' +
    '💧 <span class="btn-txt">Liquidez</span>';
  btn.title = 'Pontos de liquidez de compra e venda (protótipo)';
  btn.setAttribute('aria-label', 'Pontos de liquidez de compra e venda');
  btn.setAttribute('aria-pressed', 'true');
  btn.classList.add('on');

  const panel = document.createElement('div');
  panel.id = 'liqPanel';
  panel.innerHTML =
    '<button id="liqPanelClose" aria-label="Fechar legenda da liquidez">✕</button>' +
    '<h3>💧 Liquidez <span style="color:var(--mut);font-weight:600">' +
    '(protótipo)</span></h3>' +
    '<p><span class="liq-buy">Compra</span> acima dos topos: stops de ' +
    'vendidos e rompimento de comprados. ' +
    '<span class="liq-sell">Venda</span> abaixo dos fundos: stops de ' +
    'comprados. Marca topos/fundos iguais, pivôs confirmados e ' +
    'máx./mín. do pregão anterior. Cinza tracejado = já varrida. ' +
    'Leitura de onde stops tendem a ficar — não é garantia.</p>' +
    '<div class="liq-row"><span style="color:var(--mut)">Densidade</span>' +
    '<span class="liq-seg" role="group" aria-label="Densidade das marcas">' +
    ['enxuta', 'normal', 'completa'].map(d =>
      '<button type="button" data-liq-density="' + d + '"' +
      (d === liq.density ? ' class="on" aria-pressed="true"' :
        ' aria-pressed="false"') + '>' +
      d[0].toUpperCase() + d.slice(1) + '</button>').join('') +
    '</span><span id="liqCount" style="color:var(--mut)"></span></div>';

  function mount() {
    const row2 = document.querySelector('#chartHead .row2');
    const ind = document.getElementById('indTopBtn');
    const wrapEl = document.getElementById('wrap');
    if (window.innerWidth <= 900 && wrapEl) {
      if (btn.parentNode !== wrapEl) wrapEl.appendChild(btn);
    } else if (row2 && btn.parentNode !== row2) {
      row2.insertBefore(btn, ind || null);
    }
    const wrap = document.getElementById('wrap');
    if (wrap && !document.getElementById('liqPanel')) wrap.appendChild(panel);
  }
  window.addEventListener('resize', mount);

  function refreshPanel(count) {
    panel.hidden = !liq.on || !liq.panelOpen;
    const c = document.getElementById('liqCount');
    if (c) c.textContent = count == null ? '' : count + ' marcas';
    panel.querySelectorAll('[data-liq-density]').forEach(b => {
      const on = b.dataset.liqDensity === liq.density;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  btn.onclick = () => {
    liq.on = !liq.on;
    btn.classList.toggle('on', liq.on);
    btn.setAttribute('aria-pressed', String(liq.on));
    if (liq.on) liq.panelOpen = true;
    refreshPanel(liq.result ? liq.result.levels.length : null);
    draw();
  };
  panel.querySelector('#liqPanelClose').onclick = () => {
    liq.panelOpen = false; refreshPanel(null);
  };
  panel.querySelectorAll('[data-liq-density]').forEach(b => {
    b.onclick = () => { liq.density = b.dataset.liqDensity; liq.cacheKey = '';
      refreshPanel(null); draw(); };
  });

  function result() {
    const bars = state.bars;
    if (!bars.length) return { levels: [], atr: 0 };
    const last = bars[bars.length - 1];
    const key = [state.ticker, state.tf, bars.length, last.t, last.c,
      liq.density].join('|');
    if (key !== liq.cacheKey) {
      liq.cacheKey = key;
      liq.result = LiquidityCore.compute(bars,
        { tf: state.tf, density: liq.density });
      refreshPanel(liq.result.levels.length);
    }
    return liq.result;
  }

  function drawLiquidity() {
    const info = { on: liq.on, density: liq.density, count: 0, levels: [] };
    window.__liquidityInfo = info;
    if (!liq.on || !geom || !state.bars.length) return;
    const res = result();
    const light = themeDerived().light;
    const col = light ? COLORS.light : COLORS.dark;
    const visible = res.levels.filter(lv => {
      const y = geom.Y(lv.price);
      return y > -24 && y < geom.priceH + 24;
    });
    info.count = visible.length;
    info.levels = visible.map(lv => ({ side: lv.side, price: lv.price,
      touches: lv.touches, strength: lv.strength, state: lv.state,
      distPct: +lv.distPct.toFixed(2), source: lv.source }));

    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, geom.plotW, geom.priceH); ctx.clip();
    const zoneH = Math.max(4, Math.min(16,
      Math.abs(geom.Y(res.atr * 0.22) - geom.Y(0)) || 6));
    const labels = [];
    visible.forEach(lv => {
      const y = geom.Y(lv.price);
      const swept = lv.state !== 'intacta';
      const color = swept ? col.swept : col[lv.side];
      const x0 = Math.max(0, geom.X(Math.max(geom.start, lv.firstIdx)));
      /* zona esmaecida do primeiro toque até a borda direita */
      ctx.globalAlpha = swept ? 0.05 : 0.09 + lv.strength * 0.025;
      ctx.fillStyle = color;
      const zy = lv.side === 'compra' ? y - zoneH : y;
      ctx.fillRect(x0, zy, geom.plotW - x0, zoneH);
      /* linha do nível */
      ctx.globalAlpha = swept ? 0.45 : 0.55 + lv.strength * 0.14;
      ctx.strokeStyle = color;
      ctx.lineWidth = lv.strength === 3 ? 1.6 : 1.1;
      ctx.setLineDash(swept ? [3, 5] : [7, 5]);
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(y) + 0.5);
      ctx.lineTo(geom.plotW, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      /* pontinhos nos toques que formaram o nível */
      ctx.globalAlpha = swept ? 0.5 : 0.9;
      ctx.fillStyle = color;
      [lv.firstIdx, lv.lastIdx].forEach(i => {
        if (i < geom.start || i >= geom.end) return;
        ctx.beginPath();
        ctx.arc(geom.X(i), y, 2.6, 0, Math.PI * 2); ctx.fill();
      });
      const dots = '●'.repeat(lv.strength) + '○'.repeat(3 - lv.strength);
      const sign = lv.distPct >= 0 ? '+' : '';
      labels.push({ lv, y, color, swept,
        text: 'Liq. ' + lv.side + ' ' + fmt(lv.price) + ' · ' + sign +
          fmt(lv.distPct, 1) + '% ' + dots +
          (swept ? ' · ' + lv.state : '') });
    });
    /* etiquetas à direita, sem sobreposição */
    ctx.font = '600 10.5px Inter,sans-serif';
    labels.sort((a, b) => a.y - b.y);
    let prevBottom = -Infinity;
    labels.forEach(lb => {
      lb.w = ctx.measureText(lb.text).width + 14;
      lb.h = 17;
      lb.x = Math.max(4, geom.plotW - lb.w - 6);
      lb.top = Math.max(2, Math.min(geom.priceH - lb.h - 2,
        lb.y - lb.h / 2, ));
      if (lb.top < prevBottom + 3) lb.top = prevBottom + 3;
      if (lb.top + lb.h > geom.priceH - 2) lb.top = geom.priceH - lb.h - 2;
      prevBottom = lb.top + lb.h;
    });
    /* segunda passada de baixo para cima se estourar */
    for (let i = labels.length - 2; i >= 0; i--) {
      const maxTop = labels[i + 1].top - labels[i].h - 3;
      if (labels[i].top > maxTop) labels[i].top = Math.max(2, maxTop);
    }
    labels.forEach(lb => {
      ctx.globalAlpha = lb.swept ? 0.75 : 0.94;
      ctx.fillStyle = light ? '#FFFFFF' : '#0B1220';
      ctx.strokeStyle = lb.color; ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lb.x, lb.top, lb.w, lb.h, 8);
      else ctx.rect(lb.x, lb.top, lb.w, lb.h);
      ctx.fill(); ctx.globalAlpha = lb.swept ? 0.55 : 0.85; ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = lb.color;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(lb.text, lb.x + 7, lb.top + lb.h / 2 + 0.5);
    });
    ctx.restore();
  }

  function install() {
    mount();
    if (window.__liquidityInstalled || typeof draw !== 'function') return;
    window.__liquidityInstalled = true;
    const origDraw = draw;
    draw = function () {
      origDraw();
      try { drawLiquidity(); } catch (e) { /* nunca quebra o gráfico */ }
    };
    refreshPanel(null);
    draw();
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', install);
  else install();
  window.addEventListener('load', install);
}
