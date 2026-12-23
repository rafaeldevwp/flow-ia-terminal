/* PROTÓTIPO — ferramenta de agressão de grandes players.
   Não faz parte da oficial v29: só carrega em prototipo-agressao.html.

   Regra honesta com OHLCV (Yahoo, delay ~15min): NÃO temos tick a
   tick, book nem identificação de player. A marca é uma INFERÊNCIA
   de agressão institucional a partir de, no mesmo candle já fechado:
   - volume relativo alto vs mediana dos 20 candles anteriores;
   - corpo/deslocamento grande em ATR, fechando perto do extremo;
   - rompimento do extremo dos 20 candles anteriores (bônus);
   - absorção: volume alto, pouco deslocamento e pavio de rejeição
     (quem absorve é o lado contrário ao pavio).
   Sem look-ahead: cada evento usa só candles até o fechamento dele.
   É leitura de fluxo inferido — não é agressão real medida, não
   identifica grande player e não é garantia nem recomendação. */
'use strict';

const AggressionCore = (() => {
  function median(xs) {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  /* ATR até o candle i (inclusive): conhecido no fechamento de i */
  function atrAt(bars, i, period) {
    const p = period || 14;
    if (i < 1) return 0;
    const from = Math.max(1, i - p + 1);
    let sum = 0, cnt = 0;
    for (let j = from; j <= i; j++) {
      const b = bars[j], prev = bars[j - 1];
      sum += Math.max(b.h - b.l,
        Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
      cnt++;
    }
    return cnt ? sum / cnt : 0;
  }

  /* todos os candidatos, sem teto: detecção pura, sem look-ahead */
  function detect(bars, opts) {
    opts = opts || {};
    if (!bars || bars.length < 45) return [];
    const n = bars.length;
    const window = Math.min(n, opts.window || 240);
    const start = Math.max(21, n - window);
    const out = [];
    for (let i = start; i < n; i++) {
      const b = bars[i];
      const prev = bars.slice(i - 20, i);
      const medVol = median(prev.map(x => x.v || 0));
      if (!medVol || !b.v) continue;      /* sem volume, sem marca */
      const relVol = b.v / medVol;
      if (relVol < 1.8) continue;
      const atr = atrAt(bars, i, 14);
      if (!atr) continue;
      const range = b.h - b.l;
      if (range <= 0) continue;
      const body = Math.abs(b.c - b.o);
      const bodyRatio = body / range;
      const closeLoc = (b.c - b.l) / range;   /* 1 = fechou na máxima */
      const upperWick = (b.h - Math.max(b.o, b.c)) / range;
      const lowerWick = (Math.min(b.o, b.c) - b.l) / range;
      const prevHigh = Math.max(...prev.map(x => x.h));
      const prevLow = Math.min(...prev.map(x => x.l));
      const volScore = Math.min(3, (relVol - 1.8) / 1.1);

      /* --- absorção: volume alto, pouco deslocamento, rejeição --- */
      if (relVol >= 2 && range >= 0.8 * atr && bodyRatio <= 0.3) {
        if (lowerWick >= 0.45 && closeLoc >= 0.55) {
          /* pavio inferior rejeitado: compradores absorveram a venda */
          out.push({ side: 'compra', kind: 'absorcao', idx: i,
            price: b.c, zoneLo: b.l, zoneHi: Math.max(b.o, b.c),
            relVol, atr, breakout: false,
            score: 3 + volScore + lowerWick * 2 });
          continue;
        }
        if (upperWick >= 0.45 && closeLoc <= 0.45) {
          out.push({ side: 'venda', kind: 'absorcao', idx: i,
            price: b.c, zoneLo: Math.min(b.o, b.c), zoneHi: b.h,
            relVol, atr, breakout: false,
            score: 3 + volScore + upperWick * 2 });
          continue;
        }
      }

      /* --- agressão: deslocamento + fechamento no extremo --- */
      const disp = body / atr;
      if (disp < 0.55 || bodyRatio < 0.5) continue;
      if (b.c > b.o && closeLoc >= 0.72) {
        const breakout = b.c > prevHigh;
        const score = 2 + volScore + Math.min(2, disp)
          + (closeLoc - 0.72) * 4 + (breakout ? 1.2 : 0);
        if (score >= 4.2)
          out.push({ side: 'compra', kind: 'agressao', idx: i,
            price: b.c, zoneLo: Math.min(b.o, b.c), zoneHi: b.h,
            relVol, atr, breakout, score });
      } else if (b.c < b.o && closeLoc <= 0.28) {
        const breakout = b.c < prevLow;
        const score = 2 + volScore + Math.min(2, disp)
          + (0.28 - closeLoc) * 4 + (breakout ? 1.2 : 0);
        if (score >= 4.2)
          out.push({ side: 'venda', kind: 'agressao', idx: i,
            price: b.c, zoneLo: b.l, zoneHi: Math.max(b.o, b.c),
            relVol, atr, breakout, score });
      }
    }
    return out;
  }

  /* density: 'enxuta' | 'normal' | 'completa' (teto por lado) */
  function compute(bars, opts) {
    opts = opts || {};
    const cap = { enxuta: 2, normal: 3, completa: 4 }[opts.density] || 2;
    if (!bars || bars.length < 45)
      return { events: [], cap, atr: 0 };
    const n = bars.length;
    const window = Math.min(n, opts.window ||
      (opts.tf === '1d' ? 180 : opts.tf === '1wk' ? 156 : 240));
    const atr = atrAt(bars, n - 1, 14) || bars[n - 1].c * 0.01;
    const cands = detect(bars, { ...opts, window }).map(e => ({
      ...e,
      /* recência pesa forte: marca velha fora da vista não ajuda;
         o teto no score evita um pico antigo dominar para sempre */
      rank: Math.min(e.score, 7) +
        ((e.idx - (n - window)) / Math.max(1, window)) * 5,
      strength: e.score >= 6.2 ? 3 : e.score >= 5 ? 2 : 1
    }));
    const events = [];
    ['compra', 'venda'].forEach(side => {
      const kept = [];
      cands.filter(e => e.side === side)
        .sort((a, b) => b.rank - a.rank)
        .forEach(e => {
          if (kept.length >= cap) return;
          /* sem empilhar marcas coladas do mesmo lado */
          if (kept.some(k => Math.abs(k.idx - e.idx) < 5 ||
              (Math.abs(k.price - e.price) < 0.8 * atr &&
               Math.abs(k.idx - e.idx) < 30))) return;
          kept.push(e);
        });
      events.push(...kept);
    });
    events.sort((a, b) => a.idx - b.idx);
    return { events, cap, atr };
  }

  return { compute, detect, atrAt };
})();
if (typeof globalThis !== 'undefined')
  globalThis.AggressionCore = AggressionCore;

/* ---------- ferramenta no menu lateral + desenho (protótipo) --- */
/* cores DIFERENTES da liquidez (verde/rosa) e da estrutura
   (verde/rosa/âmbar): compra ciano elétrico, venda laranja */
const AGG_COLORS = {
  dark: { compra: '#22D3EE', venda: '#FB923C' },
  light: { compra: '#0E7490', venda: '#C2410C' }
};
let aggCacheKey = '', aggResult = null, aggPanelOpen = false;
/* Ponte Profit Rico -> FlowGraph: coletor local em 127.0.0.1:8766.
   Com ponte e dado fresco do papel, o bloco usa agressao REAL do
   Profit; sem ponte, volta a inferencia rotulada. */
const AGG_BRIDGE_URL = 'http://127.0.0.1:8766/agressao.json';
let aggBridge = null, aggBridgeAt = 0, aggBridgeTimer = null;
function aggBridgeEntry() {
  if (!aggBridge || !aggBridge.papeis) return null;
  const e = aggBridge.papeis[String(state.ticker || '').toUpperCase()];
  if (!e || e.agressao_compra == null || e.agressao_venda == null)
    return null;
  const age = Date.now() / 1000 - (e.atualizado_ts || 0);
  return age < 30 ? e : null;
}
async function pollAggressionBridge() {
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(AGG_BRIDGE_URL, { signal: ctl.signal,
      cache: 'no-store' });
    clearTimeout(to);
    if (!r.ok) throw new Error('ponte ' + r.status);
    aggBridge = await r.json(); aggBridgeAt = Date.now();
  } catch (e) { aggBridge = null; }
  syncAggressionPanel(aggResult ? aggResult.events.length : null);
  if (state.aggression && state.aggression.on) draw();
}
function startAggressionBridge() {
  if (aggBridgeTimer) return;
  pollAggressionBridge();
  aggBridgeTimer = setInterval(pollAggressionBridge, 2000);
}

function saveAggressionPrefs() {
  try {
    localStorage.setItem('grafico-pro:proto-agressao', JSON.stringify(
      { on: !!state.aggression.on, density: state.aggression.density }));
  } catch (e) {}
}
function loadAggressionPrefs() {
  state.aggression = { on: true, density: 'enxuta' };
  try {
    const p = JSON.parse(
      localStorage.getItem('grafico-pro:proto-agressao') || 'null');
    if (p && typeof p === 'object') {
      if (typeof p.on === 'boolean') state.aggression.on = p.on;
      if (['enxuta', 'normal', 'completa'].includes(p.density))
        state.aggression.density = p.density;
    }
  } catch (e) {}
}
function aggressionStyle() {
  if (document.getElementById('aggStyle')) return;
  const st = document.createElement('style');
  st.id = 'aggStyle';
  st.textContent =
    '#aggRailBtn{position:relative}' +
    '#aggRailBtn.on{color:#22D3EE}' +
    '#aggRailBtn.on::after{content:"";position:absolute;right:3px;top:3px;' +
    'width:6px;height:6px;border-radius:50%;background:#22D3EE}' +
    '#aggPanel{position:absolute;left:10px;bottom:10px;z-index:10;' +
    'max-width:min(320px,calc(100% - 20px));overflow-y:auto;' +
    'border-radius:12px;border:1px solid var(--line);' +
    'background:color-mix(in srgb,var(--panel) 86%,transparent);' +
    'backdrop-filter:blur(8px);color:var(--txt);' +
    'font:400 11.5px/1.5 Inter,sans-serif;' +
    'box-shadow:0 8px 24px rgba(0,0,0,.22)}' +
    '#aggPanel[hidden]{display:none}' +
    '#aggPanelHead{display:flex;align-items:center;gap:7px;width:100%;' +
    'border:0;background:none;color:var(--txt);cursor:pointer;' +
    'font:600 11.5px Inter,sans-serif;padding:0 12px;min-height:34px;' +
    'text-align:left}' +
    '#aggPanelHead .agg-chev{margin-left:auto;color:var(--mut);' +
    'font-size:13px}' +
    '#aggCount{color:var(--mut);font-weight:400}' +
    '#aggPanel .agg-buy{color:#22D3EE}' +
    '#aggPanel .agg-sell{color:#FB923C}' +
    '#aggPanelBody{padding:0 12px 10px}' +
    '#aggPanelBody p{margin:0 0 8px;color:var(--mut)}' +
    '#aggPanelBody .agg-buy,#aggPanelBody .agg-sell{font-weight:700}' +
    '#aggPanel .agg-row{display:flex;align-items:center;gap:6px;' +
    'flex-wrap:wrap;color:var(--mut)}' +
    '#aggPanel .agg-seg{display:inline-flex;border:1px solid var(--line);' +
    'border-radius:999px;overflow:hidden}' +
    '#aggPanel .agg-seg button{border:0;background:transparent;' +
    'color:var(--mut);font:600 11px Inter,sans-serif;padding:0 10px;' +
    'min-height:30px;cursor:pointer}' +
    '#aggPanel .agg-seg button.on{color:#22D3EE;' +
    'box-shadow:inset 0 -2px 0 #22D3EE}' +
    '@media(max-width:900px){' +
    '#aggRailBtn{width:40px;height:44px;min-height:44px}' +
    '#aggPanel{left:62px;right:8px;max-width:min(430px,calc(100% - 70px))}' +
    '#aggPanelHead{min-height:44px}' +
    '#aggPanel .agg-seg button{min-height:40px;padding:0 12px}}';
  document.head.appendChild(st);
}
function aggressionPanel() {
  let panel = document.getElementById('aggPanel');
  if (panel) return panel;
  panel = document.createElement('div');
  panel.id = 'aggPanel'; panel.hidden = true;
  panel.innerHTML =
    '<button id="aggPanelHead" aria-expanded="false" ' +
    'aria-label="Legenda da agressão de grandes players">' +
    '<span>⚡ Agressão</span>' +
    '<span class="agg-buy">compra</span>' +
    '<span class="agg-sell">venda</span>' +
    '<span id="aggCount"></span>' +
    '<span id="aggSeal" style="color:var(--mut);font-weight:600"></span>' +
    '<span class="agg-chev" aria-hidden="true">⌄</span></button>' +
    '<div id="aggPanelBody" hidden>' +
    '<p><span class="agg-buy">Agressão compra</span> (ciano) e ' +
    '<span class="agg-sell">venda</span> (laranja): onde volume ' +
    'relativo alto deslocou o preço e fechou no extremo — ' +
    'inferência de fluxo institucional. Tracejado = absorção ' +
    '(volume alto, pouco deslocamento, pavio de rejeição). ' +
    '<b>Não é leitura real de agressão</b>: sem tick a tick nem ' +
    'book, não dá para identificar grande player; isso exigiria ' +
    'feed negócio a negócio. Não é garantia nem recomendação.</p>' +
    '<div class="agg-row"><span>Densidade</span>' +
    '<span class="agg-seg" role="group" ' +
    'aria-label="Densidade das marcas de agressão">' +
    ['enxuta', 'normal', 'completa'].map(d =>
      '<button type="button" data-agg-density="' + d + '">' +
      d[0].toUpperCase() + d.slice(1) + '</button>').join('') +
    '</span></div>' +
    '<div class="agg-row" style="margin-top:8px">' +
    '<span id="aggBridgeInfo">Ponte Profit: procurando em ' +
    '127.0.0.1:8766…</span>' +
    '<label style="cursor:pointer;text-decoration:underline">' +
    'Importar JSON<input id="aggImport" type="file" ' +
    'accept="application/json" hidden></label></div></div>';
  const wrap = document.getElementById('wrap');
  if (wrap) wrap.appendChild(panel);
  panel.querySelector('#aggPanelHead').onclick = () => {
    aggPanelOpen = !aggPanelOpen; syncAggressionPanel();
  };
  const imp = panel.querySelector('#aggImport');
  if (imp) imp.onchange = async () => {
    try {
      aggBridge = JSON.parse(await imp.files[0].text());
      aggBridgeAt = Date.now();
      syncAggressionPanel(aggResult ? aggResult.events.length : null);
      draw();
    } catch (e) {}
  };
  panel.querySelectorAll('[data-agg-density]').forEach(b => {
    b.onclick = () => {
      state.aggression.density = b.dataset.aggDensity;
      aggCacheKey = ''; saveAggressionPrefs();
      syncAggressionPanel(); draw();
    };
  });
  return panel;
}
function syncAggressionPanel(count) {
  const panel = aggressionPanel();
  panel.hidden = !state.aggression.on;
  /* empilha acima dos painéis de liquidez e estrutura */
  const base = innerWidth <= 900 ? 8 : 10;
  let bottom = base;
  ['liqPanel', 'structPanel'].forEach(id => {
    const p = document.getElementById(id);
    if (p && !p.hidden) bottom += p.offsetHeight + 8;
  });
  panel.style.bottom = bottom + 'px';
  panel.style.maxHeight = 'calc(100% - ' + (bottom + base) + 'px)';
  panel.querySelector('#aggPanelHead')
    .setAttribute('aria-expanded', String(aggPanelOpen));
  panel.querySelector('#aggPanelBody').hidden = !aggPanelOpen;
  panel.querySelector('.agg-chev').textContent =
    aggPanelOpen ? '⌃' : '⌄';
  const c = document.getElementById('aggCount');
  if (c && count != null) c.textContent = '· ' + count;
  const entry = typeof state !== 'undefined' ? aggBridgeEntry() : null;
  const seal = document.getElementById('aggSeal');
  if (seal) seal.textContent = entry
    ? '· Agressão real · Profit' : '· inferência';
  const info = document.getElementById('aggBridgeInfo');
  if (info) info.textContent = entry
    ? 'Ponte Profit conectada: compra ' + fmt(entry.agressao_compra, 0) +
      ' · venda ' + fmt(entry.agressao_venda, 0) + ' · saldo ' +
      fmt(entry.saldo, 0) + ' (acumulado do dia, tempo real).'
    : 'Ponte Profit: não conectada — marcas por inferência. ' +
      'Rode iniciar-ponte.bat no PC do Profit.';
  const imp = panel.querySelector('#aggImport');
  if (imp) imp.onchange = async () => {
    try {
      aggBridge = JSON.parse(await imp.files[0].text());
      aggBridgeAt = Date.now();
      syncAggressionPanel(aggResult ? aggResult.events.length : null);
      draw();
    } catch (e) {}
  };
  panel.querySelectorAll('[data-agg-density]').forEach(b => {
    const on = b.dataset.aggDensity === state.aggression.density;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const btn = document.getElementById('aggRailBtn');
  if (btn) {
    btn.classList.toggle('on', state.aggression.on);
    btn.setAttribute('aria-pressed', String(state.aggression.on));
  }
}
function toggleAggression() {
  state.aggression.on = !state.aggression.on;
  saveAggressionPrefs();
  syncAggressionPanel(aggResult ? aggResult.events.length : null);
  draw();
}
function aggressionRailBtn() {
  const rail = document.getElementById('toolrail');
  if (!rail || document.getElementById('aggRailBtn')) return;
  const wrap = document.createElement('div');
  wrap.className = 'railbtn-wrap';
  wrap.innerHTML =
    '<button class="toolbtn' + (state.aggression.on ? ' on' : '') +
    '" id="aggRailBtn" title="Agressão — grandes players (protótipo)" ' +
    'aria-label="Agressão — grandes players (protótipo)" ' +
    'aria-pressed="' + state.aggression.on + '">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true"><path d="M13 2.5 4.5 13.5H11l-1 8L18.5 10H12z"/>' +
    '</svg><span class="tlabel">Agressão — grandes players ' +
    '(protótipo)</span></button>';
  const struct = document.getElementById('structRailBtn');
  const anchor = struct ? struct.closest('.railbtn-wrap') : null;
  if (anchor && anchor.nextSibling)
    rail.insertBefore(wrap, anchor.nextSibling);
  else if (anchor) rail.appendChild(wrap);
  else rail.appendChild(wrap);
  wrap.querySelector('#aggRailBtn').onclick = e => {
    e.stopPropagation(); toggleAggression();
  };
}
function aggressionResult() {
  const bars = state.bars;
  if (!bars.length) return { events: [], cap: 2, atr: 0 };
  const last = bars[bars.length - 1];
  const key = [state.ticker, state.tf, bars.length, last.t, last.c,
    state.aggression.density].join('|');
  if (key !== aggCacheKey) {
    aggCacheKey = key;
    aggResult = AggressionCore.compute(bars,
      { density: state.aggression.density, tf: state.tf });
    syncAggressionPanel(aggResult.events.length);
  }
  return aggResult;
}
function drawAggression() {
  const info = { on: !!state.aggression.on,
    density: state.aggression.density, count: 0, events: [],
    rail: !!document.getElementById('aggRailBtn'), blockH: 0 };
  window.__aggressionInfo = info;
  if (!state.aggression.on || !geom || !state.bars.length) {
    const panel = document.getElementById('aggPanel');
    if (panel) panel.hidden = true;
    return;
  }
  const res = aggressionResult();
  const bridge = aggBridgeEntry();
  info.bridge = bridge ? { fonte: bridge.fonte,
    compra: bridge.agressao_compra, venda: bridge.agressao_venda,
    saldo: bridge.saldo, ultimo: bridge.ultimo } : null;
  const light = themeDerived().light;
  const col = light ? AGG_COLORS.light : AGG_COLORS.dark;
  const visible = bridge ? [] : res.events.filter(ev => {
    const y = geom.Y(ev.price);
    return ev.idx >= geom.start - 2 && ev.idx < geom.end + 2 &&
      y > -40 && y < geom.priceH + 40;
  });
  info.count = visible.length;
  info.events = visible.map(ev => ({ side: ev.side, kind: ev.kind,
    idx: ev.idx, price: ev.price, relVol: +ev.relVol.toFixed(2),
    strength: ev.strength, breakout: ev.breakout }));
  syncAggressionPanel(res.events.length);
  /* bloco maior, como o da liquidez: faixa alta e translúcida
     ao redor da zona do candle, do evento até a borda direita */
  const atrPx = Math.abs(geom.Y(res.atr) - geom.Y(0)) || 24;
  const blockH = Math.max(26, Math.min(42, atrPx * 0.75));
  info.blockH = Math.round(blockH);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, geom.plotW, geom.priceH); ctx.clip();
  const labels = [];
  visible.forEach(ev => {
    const y = geom.Y(ev.price);
    const color = col[ev.side];
    const absorption = ev.kind === 'absorcao';
    const minW = Math.min(170, geom.plotW * 0.45);
    let x0 = geom.X(ev.idx);
    x0 = Math.max(0, Math.min(x0, geom.plotW - minW));
    const top = ev.side === 'compra' ? y - blockH : y;
    ctx.globalAlpha = (absorption ? 0.07 : 0.10) + ev.strength * 0.03;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x0, top, geom.plotW - x0, blockH, 5);
    else ctx.rect(x0, top, geom.plotW - x0, blockH);
    ctx.fill();
    ctx.globalAlpha = absorption ? 0.55 : 0.75;
    ctx.strokeStyle = color; ctx.lineWidth = 1.2;
    ctx.setLineDash(absorption ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(x0, Math.round(y) + 0.5);
    ctx.lineTo(geom.plotW, Math.round(y) + 0.5);
    ctx.stroke(); ctx.setLineDash([]);
    /* ponto no candle do evento */
    ctx.globalAlpha = 0.95; ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(Math.max(3, Math.min(geom.plotW - 3, geom.X(ev.idx))),
      y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    labels.push({ ev, y, top, color,
      text: (absorption ? 'Absorção ' : 'Agressão ') + ev.side +
        ' · ' + fmt(ev.price) + ' · vol ' +
        fmt(ev.relVol, 1).replace('.', ',') + 'x' });
  });
  ctx.font = '600 9.5px Inter,sans-serif';
  labels.sort((a, b) => a.y - b.y);
  let prevBottom = -Infinity;
  labels.forEach(lb => {
    lb.w = ctx.measureText(lb.text).width + 12; lb.h = 15;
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
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = light ? '#FFFFFF' : '#0B1220';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(lb.x, lb.topL, lb.w, lb.h, 7);
    else ctx.rect(lb.x, lb.topL, lb.w, lb.h);
    ctx.fill();
    ctx.strokeStyle = lb.color; ctx.lineWidth = 1; ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = lb.color;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(lb.text, lb.x + 6, lb.topL + lb.h / 2 + 0.5);
  });
  if (bridge) {
    const price = bridge.ultimo || state.bars[state.bars.length - 1].c;
    const y = geom.Y(price);
    const side = (bridge.saldo || 0) >= 0 ? 'compra' : 'venda';
    const color = col[side];
    const top = side === 'compra' ? y - blockH : y;
    ctx.globalAlpha = 0.16; ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, top, geom.plotW, blockH, 5);
    else ctx.rect(0, top, geom.plotW, blockH);
    ctx.fill();
    ctx.globalAlpha = 0.9; ctx.strokeStyle = color; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(geom.plotW, Math.round(y) + 0.5); ctx.stroke();
    const text = 'Agressão real ' + side + ' · ' + fmt(price) +
      ' · compra ' + fmt(bridge.agressao_compra, 0) + ' · venda ' +
      fmt(bridge.agressao_venda, 0) + ' · saldo ' + fmt(bridge.saldo, 0);
    ctx.font = '600 9.5px Inter,sans-serif';
    const w = Math.min(geom.plotW - 8, ctx.measureText(text).width + 12);
    const x = Math.max(4, geom.plotW - w - 5);
    const ty = Math.max(2, Math.min(geom.priceH - 17,
      top + (blockH - 15) / 2));
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = light ? '#FFFFFF' : '#0B1220';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, ty, w, 15, 7);
    else ctx.rect(x, ty, w, 15);
    ctx.fill(); ctx.strokeStyle = color; ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = color;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 6, ty + 8);
    info.count = 1;
  }
  ctx.restore();
}

if (typeof document !== 'undefined' && typeof state !== 'undefined') {
  loadAggressionPrefs();
  aggressionStyle();
  aggressionPanel();
  syncAggressionPanel(null);
  aggressionRailBtn();
  startAggressionBridge();
  /* o trilho é reconstruído a cada buildControls: reinsere o botão */
  const rail = document.getElementById('toolrail');
  if (rail && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => aggressionRailBtn())
      .observe(rail, { childList: true });
  }
  /* desenha junto do gráfico sem tocar no motor oficial */
  if (typeof draw === 'function' && !draw.__aggWrapped) {
    const origDraw = draw;
    const wrapped = function () { origDraw(); drawAggression(); };
    wrapped.__aggWrapped = true;
    draw = wrapped;
  }
}
