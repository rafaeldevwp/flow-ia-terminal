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

/* ---------- guarda de zoom (protótipo) ----------
   Causa do "esticado": o motor oficial deixa o zoom de tempo chegar
   a 8 candles na tela (DragCore.zoomCount com mínimo 8). Num desktop
   com ~860px de gráfico isso dá >100px de espaçamento por candle —
   corpo fino (teto de 14px) boiando num vazio enorme — e a escala de
   preço automática, calculada só sobre esses 8 candles, estica os
   corpos na vertical. O zoom de preço ainda ia até 12x.
   Correção: teto de espaçamento por candle (passo máximo), piso de
   espaçamento ao afastar, e zoom de preço entre 0,4x e 3,5x. */
const ZoomCore = (() => {
  const MAX_STEP = 24;   /* px por candle no zoom máximo */
  const MIN_STEP = 2;    /* px por candle ao afastar com gesto */
  const PRICE_MIN = 0.4, PRICE_MAX = 3.5;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /* mínimo de candles p/ o passo não passar do teto (futureSlots são
     os espaços de projeção à direita, que também consomem largura) */
  function minCount(plotW, futureSlots) {
    if (!plotW || plotW < 80) return 12;
    return Math.max(12, Math.ceil(plotW / MAX_STEP - (futureSlots || 0)));
  }
  function maxCount(plotW) {
    if (!plotW || plotW < 80) return 400;
    return Math.max(minCount(plotW, 0), Math.floor(plotW / MIN_STEP));
  }
  /* gesto de zoom (roda/pinça/eixo tempo): factor<1 aproxima.
     Se já estiver além do limite (período Máx, layout antigo), o
     retorno é gradual — nunca salta de uma vez. */
  function gestureCount(count, factor, plotW, futureSlots, hardMax) {
    let next = count * factor;
    if (plotW) {
      if (factor < 1) next = Math.max(next, Math.min(count, minCount(plotW, futureSlots)));
      else if (factor > 1) next = Math.min(next, Math.max(count, maxCount(plotW)));
    }
    return clamp(next, 8, hardMax || Infinity);
  }
  function priceZoom(zoom, center, anchor, factor) {
    const z = clamp(zoom * factor, PRICE_MIN, PRICE_MAX);
    const ratio = zoom / z;
    return { zoom: z, center: anchor - (anchor - center) * ratio };
  }
  /* roda do mouse/trackpad: proporcional ao delta (suave no trackpad,
     ~12% por clique de roda), ctrl+roda = pinça do trackpad */
  function wheelFactor(deltaY, deltaMode, ctrlKey) {
    let d = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 400 : deltaY;
    d = clamp(d, -160, 160);
    return Math.exp(d * (ctrlKey ? 0.008 : 0.0011));
  }
  return { MAX_STEP, MIN_STEP, PRICE_MIN, PRICE_MAX,
    minCount, maxCount, gestureCount, priceZoom, wheelFactor };
})();
if (typeof globalThis !== 'undefined') globalThis.ZoomCore = ZoomCore;

/* ---------- protótipo no navegador ----------
   Ferramenta no menu lateral (trilho de ferramentas), padrão enxuto:
   poucas marcas, bloco de liquidez alto e translúcido, etiqueta curta
   e painel recolhido. buildControls() reconstrói o trilho a cada
   interação, então o botão é reinserido após cada reconstrução. */
if (typeof document !== 'undefined' && typeof state !== 'undefined') {
  const liq = { on: true, density: 'enxuta', cacheKey: '', result: null,
    panelOpen: false };
  const COLORS = {
    dark: { compra: '#22C55E', venda: '#FB7185', swept: '#94A3B8' },
    light: { compra: '#15803D', venda: '#BE123C', swept: '#64748B' } };
  const DROP = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 3.5c2.8 3.6 5.5 7.1 5.5 10.3a5.5 5.5 0 1 1-11 0' +
    'C6.5 10.6 9.2 7.1 12 3.5z"/></svg>';

  const style = document.createElement('style');
  style.textContent = `
    #liqRailBtn{position:relative}
    #liqRailBtn.on{color:#38BDF8}
    #liqRailBtn .liq-state{position:absolute;right:3px;top:3px;width:6px;
      height:6px;border-radius:50%;background:#38BDF8;opacity:0}
    #liqRailBtn.on .liq-state{opacity:1}
    #liqPanel{position:absolute;left:10px;bottom:10px;z-index:6;
      max-width:min(300px,calc(100% - 20px));border-radius:12px;
      border:1px solid var(--line);
      background:color-mix(in srgb,var(--panel) 86%,transparent);
      backdrop-filter:blur(8px);color:var(--txt);
      font:400 11.5px/1.5 Inter,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.22)}
    #liqPanelHead{display:flex;align-items:center;gap:7px;width:100%;
      border:0;background:none;color:var(--txt);cursor:pointer;
      font:600 11.5px Inter,sans-serif;padding:0 12px;min-height:34px;
      text-align:left}
    #liqPanelHead .liq-chev{margin-left:auto;color:var(--mut);font-size:13px}
    #liqPanelHead .liq-buy{color:#22C55E}
    #liqPanelHead .liq-sell{color:#FB7185}
    #liqPanelBody{padding:0 12px 10px}
    #liqPanelBody p{margin:0 0 8px;color:var(--mut)}
    #liqPanelBody .liq-buy{color:#22C55E;font-weight:700}
    #liqPanelBody .liq-sell{color:#FB7185;font-weight:700}
    #liqPanel .liq-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    #liqPanel .liq-seg{display:inline-flex;border:1px solid var(--line);
      border-radius:999px;overflow:hidden}
    #liqPanel .liq-seg button{border:0;background:transparent;color:var(--mut);
      font:600 11px Inter,sans-serif;padding:0 10px;min-height:30px;cursor:pointer}
    #liqPanel .liq-seg button.on{color:var(--acc);
      box-shadow:inset 0 -2px 0 var(--acc)}
    @media(max-width:900px){
      #liqRailBtn{width:40px;height:44px;min-height:44px}
      #liqPanel{left:62px;right:8px;bottom:8px;max-width:none}
      #liqPanelHead{min-height:44px}
      #liqPanel .liq-seg button{min-height:40px;padding:0 12px}
    }`;
  document.head.appendChild(style);

  const panel = document.createElement('div');
  panel.id = 'liqPanel';
  panel.innerHTML =
    '<button id="liqPanelHead" aria-expanded="false" ' +
    'aria-label="Legenda da liquidez">' +
    '<span>💧 Liquidez</span>' +
    '<span class="liq-buy">compra ↑</span>' +
    '<span class="liq-sell">venda ↓</span>' +
    '<span id="liqCount" style="color:var(--mut);font-weight:400"></span>' +
    '<span class="liq-chev" aria-hidden="true">⌄</span></button>' +
    '<div id="liqPanelBody" hidden>' +
    '<p><span class="liq-buy">Compra</span> acima dos topos: stops de ' +
    'vendidos e rompimento de comprados. ' +
    '<span class="liq-sell">Venda</span> abaixo dos fundos: stops de ' +
    'comprados. Bloco maior = zona onde a liquidez tende a estar; ' +
    'cinza = já varrida. Leitura de onde stops tendem a ficar — ' +
    'não é garantia.</p>' +
    '<div class="liq-row"><span style="color:var(--mut)">Densidade</span>' +
    '<span class="liq-seg" role="group" aria-label="Densidade das marcas">' +
    ['enxuta', 'normal', 'completa'].map(d =>
      '<button type="button" data-liq-density="' + d + '"' +
      (d === liq.density ? ' class="on" aria-pressed="true"' :
        ' aria-pressed="false"') + '>' +
      d[0].toUpperCase() + d.slice(1) + '</button>').join('') +
    '</span></div></div>';

  function refreshPanel(count) {
    panel.hidden = !liq.on;
    const head = panel.querySelector('#liqPanelHead');
    head.setAttribute('aria-expanded', String(liq.panelOpen));
    panel.querySelector('#liqPanelBody').hidden = !liq.panelOpen;
    panel.querySelector('.liq-chev').textContent = liq.panelOpen ? '⌃' : '⌄';
    const c = document.getElementById('liqCount');
    if (c && count != null) c.textContent = '· ' + count;
    panel.querySelectorAll('[data-liq-density]').forEach(b => {
      const on = b.dataset.liqDensity === liq.density;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const btn = document.getElementById('liqRailBtn');
    if (btn) {
      btn.classList.toggle('on', liq.on);
      btn.setAttribute('aria-pressed', String(liq.on));
    }
  }
  panel.querySelector('#liqPanelHead').onclick = () => {
    liq.panelOpen = !liq.panelOpen; refreshPanel(null);
  };
  panel.querySelectorAll('[data-liq-density]').forEach(b => {
    b.onclick = () => { liq.density = b.dataset.liqDensity;
      liq.cacheKey = ''; refreshPanel(null); draw(); };
  });

  /* botão no menu lateral, junto das outras ferramentas de estudo */
  function mountRailButton() {
    const rail = document.getElementById('toolrail');
    if (!rail || document.getElementById('liqRailBtn')) return;
    const wrapBtn = document.createElement('div');
    wrapBtn.className = 'railbtn-wrap';
    wrapBtn.innerHTML =
      '<button class="toolbtn' + (liq.on ? ' on' : '') + '" id="liqRailBtn" ' +
      'title="Liquidez — pontos de compra e venda (protótipo)" ' +
      'aria-label="Liquidez — pontos de compra e venda" ' +
      'aria-pressed="' + liq.on + '">' + DROP +
      '<span class="liq-state" aria-hidden="true"></span>' +
      '<span class="tlabel">Liquidez</span></button>';
    const ind = document.getElementById('indBtn');
    const anchor = ind ? ind.closest('.railbtn-wrap') : null;
    if (anchor) rail.insertBefore(wrapBtn, anchor);
    else rail.appendChild(wrapBtn);
    wrapBtn.querySelector('#liqRailBtn').onclick = e => {
      e.stopPropagation();
      liq.on = !liq.on;
      refreshPanel(liq.result ? liq.result.levels.length : null);
      draw();
    };
  }
  function mountPanel() {
    const wrap = document.getElementById('wrap');
    if (wrap && !document.getElementById('liqPanel'))
      wrap.appendChild(panel);
  }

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
    const info = { on: liq.on, density: liq.density, count: 0,
      levels: [], rail: !!document.getElementById('liqRailBtn'),
      blockH: 0 };
    window.__liquidityInfo = info;
    if (!liq.on || !geom || !state.bars.length) return;
    const res = result();
    const light = themeDerived().light;
    const col = light ? COLORS.light : COLORS.dark;
    const visible = res.levels.filter(lv => {
      const y = geom.Y(lv.price);
      return y > -40 && y < geom.priceH + 40;
    });
    info.count = visible.length;
    info.levels = visible.map(lv => ({ side: lv.side, price: lv.price,
      touches: lv.touches, strength: lv.strength, state: lv.state,
      distPct: +lv.distPct.toFixed(2), source: lv.source }));

    /* bloco de liquidez MAIOR: faixa alta ao redor do nível
       (~0,75 ATR, entre 26 e 42px), translúcida para não cobrir
       os candles, curta: do toque mais recente até a borda */
    const atrPx = Math.abs(geom.Y(res.atr) - geom.Y(0)) || 24;
    const blockH = Math.max(26, Math.min(42, atrPx * 0.75));
    info.blockH = Math.round(blockH);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, geom.plotW, geom.priceH); ctx.clip();
    const labels = [];
    visible.forEach(lv => {
      const y = geom.Y(lv.price);
      const swept = lv.state !== 'intacta';
      const color = swept ? col.swept : col[lv.side];
      const minW = Math.min(150, geom.plotW * 0.42);
      let x0 = geom.X(Math.max(geom.start, lv.lastIdx));
      x0 = Math.max(0, Math.min(x0, geom.plotW - minW));
      const top = lv.side === 'compra' ? y - blockH : y;
      /* bloco */
      ctx.globalAlpha = swept ? 0.06 : 0.10 + lv.strength * 0.03;
      ctx.fillStyle = color;
      ctx.beginPath();
      if (ctx.roundRect)
        ctx.roundRect(x0, top, geom.plotW - x0, blockH, 5);
      else ctx.rect(x0, top, geom.plotW - x0, blockH);
      ctx.fill();
      /* borda do nível, esmaecida */
      ctx.globalAlpha = swept ? 0.4 : 0.6;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash(swept ? [3, 5] : []);
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(y) + 0.5);
      ctx.lineTo(geom.plotW, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      const sign = lv.distPct >= 0 ? '+' : '';
      labels.push({ lv, y, top, color, swept,
        text: (lv.side === 'compra' ? 'Compra ' : 'Venda ') +
          fmt(lv.price) + ' · ' + sign + fmt(lv.distPct, 1) + '%' +
          (swept ? ' · varrida' : '') });
    });
    /* etiquetas curtas dentro do bloco, à direita, sem sobreposição */
    ctx.font = '600 9.5px Inter,sans-serif';
    labels.sort((a, b) => a.y - b.y);
    let prevBottom = -Infinity;
    labels.forEach(lb => {
      lb.w = ctx.measureText(lb.text).width + 12;
      lb.h = 15;
      lb.x = Math.max(4, geom.plotW - lb.w - 5);
      lb.topL = Math.max(2, Math.min(geom.priceH - lb.h - 2,
        lb.top + (blockH - lb.h) / 2));
      if (lb.topL < prevBottom + 3) lb.topL = prevBottom + 3;
      if (lb.topL + lb.h > geom.priceH - 2)
        lb.topL = geom.priceH - lb.h - 2;
      prevBottom = lb.topL + lb.h;
    });
    for (let i = labels.length - 2; i >= 0; i--) {
      const maxTop = labels[i + 1].topL - labels[i].h - 3;
      if (labels[i].topL > maxTop) labels[i].topL = Math.max(2, maxTop);
    }
    labels.forEach(lb => {
      ctx.globalAlpha = lb.swept ? 0.7 : 0.9;
      ctx.fillStyle = light ? '#FFFFFF' : '#0B1220';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lb.x, lb.topL, lb.w, lb.h, 7);
      else ctx.rect(lb.x, lb.topL, lb.w, lb.h);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = lb.color;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(lb.text, lb.x + 6, lb.topL + lb.h / 2 + 0.5);
    });
    ctx.restore();
  }

  /* ---------- guarda de zoom aplicada (só protótipo) ----------
     Limita roda/pinça/eixo tempo/eixo preço sem tocar no motor
     oficial: troca as duas funções puras do DragCore por versões
     com teto, normaliza a vista a cada redesenho (layout antigo,
     troca de largura) e ancora roda/pinça no cursor/dedos. */
  function plotWidth() {
    const wrap = document.getElementById('wrap');
    const w = wrap ? wrap.clientWidth - 64 : 0;
    return w > 80 ? w : (geom ? geom.plotW : 0);
  }
  function normalizeView() {
    if (!state.bars.length) return;
    const plotW = plotWidth();
    const future = geom ? (geom.futureSlots || 0) : 0;
    const minC = ZoomCore.minCount(plotW, future);
    if (state.view.count < minC) {
      /* preserva o centro da vista ao desfazer o zoom exagerado */
      const center = state.view.end - state.view.count / 2;
      state.view.count = minC;
      state.view.end = typeof clampViewEnd === 'function'
        ? clampViewEnd(center + minC / 2) : center + minC / 2;
    }
    const pz = state.priceScale && state.priceScale.zoom;
    if (pz && (pz > ZoomCore.PRICE_MAX || pz < ZoomCore.PRICE_MIN))
      state.priceScale.zoom = Math.max(ZoomCore.PRICE_MIN,
        Math.min(ZoomCore.PRICE_MAX, pz));
  }
  function installZoomGuard() {
    if (window.__zoomGuardInstalled) return;
    window.__zoomGuardInstalled = true;
    if (typeof DragCore !== 'undefined') {
      DragCore.zoomCount = (count, factor, min, max) =>
        ZoomCore.gestureCount(count, factor, plotWidth(),
          geom ? (geom.futureSlots || 0) : 0, max);
      DragCore.priceZoom = (zoom, center, anchor, factor) =>
        ZoomCore.priceZoom(zoom, center, anchor, factor);
    }
    const wrap = document.getElementById('wrap');
    if (!wrap || typeof cv === 'undefined') return;
    /* roda suave e ancorada no cursor (captura antes do handler
       oficial, que só olhava o sinal do delta: 15% por evento) */
    wrap.addEventListener('wheel', e => {
      if (e.target !== cv || !geom || !state.bars.length) return;
      const pos = evPos(e), zone = zoneAt(pos);
      if (zone !== 'plot' && zone !== 'timeAxis') return;
      e.preventDefault(); e.stopPropagation();
      hideVolumeTooltip();
      const x = Math.min(pos.x, geom.plotW);
      const idxUnder = geom.idxFloatAt(x);
      const future = geom.futureSlots || 0;
      const factor = ZoomCore.wheelFactor(e.deltaY, e.deltaMode,
        e.ctrlKey || e.metaKey);
      const newCount = DragCore.zoomCount(state.view.count, factor, 8,
        Math.max(20, state.bars.length * 1.2));
      const stepNew = geom.plotW / (newCount + future);
      state.view.count = newCount;
      state.view.end = clampViewEnd(idxUnder - x / stepNew + 0.5 + newCount);
      draw();
    }, { capture: true, passive: false });
    /* pinça ancorada no ponto médio dos dedos: foto antes do handler
       oficial (captura) e correção depois (bolha), com pan junto */
    const own = new Map();
    let pinchSnap = null, lastTap = null;
    wrap.addEventListener('pointerdown', e => {
      if (e.target === cv)
        own.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now() });
    }, true);
    wrap.addEventListener('pointermove', e => {
      if (own.size === 2 && own.has(e.pointerId) && geom) {
        const pts = [...own.values()];
        pinchSnap = { midX: (pts[0].x + pts[1].x) / 2 -
            cv.getBoundingClientRect().left,
          count: state.view.count, end: state.view.end,
          step: geom.step, plotW: geom.plotW,
          future: geom.futureSlots || 0 };
      }
      if (own.has(e.pointerId))
        own.set(e.pointerId, { ...own.get(e.pointerId),
          x: e.clientX, y: e.clientY });
    }, true);
    wrap.addEventListener('pointermove', e => {
      if (!pinchSnap || own.size !== 2 || !geom) return;
      const pts = [...own.values()];
      const midX = (pts[0].x + pts[1].x) / 2 -
        cv.getBoundingClientRect().left;
      const snap = pinchSnap; pinchSnap = null;
      if (Math.abs(state.view.count - snap.count) < 1e-9 &&
          Math.abs(midX - snap.midX) < 0.5) return;
      const idxUnder = (snap.end - snap.count) + snap.midX / snap.step;
      const stepNew = snap.plotW / (state.view.count + snap.future);
      state.view.end = clampViewEnd(
        idxUnder - midX / stepNew + state.view.count);
      draw();
    });
    const endOwn = e => {
      const rec = own.get(e.pointerId);
      own.delete(e.pointerId);
      if (own.size < 2) pinchSnap = null;
      /* duplo toque restaura a vista (duplo clique já é do oficial) */
      if (e.type === 'pointerup' && e.pointerType === 'touch' && rec &&
          own.size === 0 && Date.now() - rec.t < 300 &&
          (state.tool === 'cursor' || state.tool === 'hand') && geom &&
          zoneAt(evPos(e)) === 'plot') {
        const now = Date.now();
        if (lastTap && now - lastTap.t < 350 &&
            Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 44) {
          lastTap = null;
          if (typeof resetChartView === 'function') resetChartView();
        } else lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    };
    wrap.addEventListener('pointerup', endOwn);
    wrap.addEventListener('pointercancel', endOwn);
  }

  function install() {
    mountPanel();
    mountRailButton();
    if (window.__liquidityInstalled || typeof draw !== 'function') return;
    window.__liquidityInstalled = true;
    installZoomGuard();
    const origDraw = draw;
    draw = function () {
      try { normalizeView(); } catch (e) { /* nunca quebra o gráfico */ }
      origDraw();
      try {
        drawLiquidity();
        if (geom) window.__zoomInfo = {
          count: state.view.count, step: +geom.step.toFixed(2),
          bodyW: +Math.min(14, geom.step * 0.68).toFixed(2),
          plotW: Math.round(geom.plotW),
          minCount: ZoomCore.minCount(geom.plotW, geom.futureSlots || 0),
          maxStep: ZoomCore.MAX_STEP,
          priceZoom: state.priceScale ? state.priceScale.zoom : 1 };
      } catch (e) { /* nunca quebra o gráfico */ }
    };
    if (typeof buildControls === 'function') {
      const origBuild = buildControls;
      buildControls = function () {
        origBuild();
        try { mountRailButton(); refreshPanel(null); } catch (e) {}
      };
    }
    refreshPanel(null);
    draw();
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', install);
  else install();
  window.addEventListener('load', install);
}
