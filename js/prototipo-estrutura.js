/* PROTÓTIPO — ferramenta de estrutura BOS/CHoCH (estilo SMC do
   TradingView), para o usuário avaliar antes de implementar na
   oficial. Só carrega em prototipo-estrutura.html; a oficial v26
   não referencia este arquivo.

   Regra (sem look-ahead): pivôs fractais confirmados por k candles
   à direita — Interna k=2 (mais eventos, estrutura menor) ou
   Externa k=5 (menos eventos, estrutura maior). O rompimento só
   conta no FECHAMENTO além do nível (pavio além e volta é
   varredura de liquidez, não BOS/CHoCH):
   - BOS (Break of Structure): fecha além do topo anterior na
     tendência de alta, ou além do fundo anterior na de baixa —
     rompimento a favor, a tendência continua.
   - CHoCH (Change of Character): primeiro fechamento contra a
     tendência — perde o fundo que sustentava a alta, ou rompe o
     topo que sustentava a baixa. A tendência vira.
   É leitura de estrutura — não é garantia nem recomendação. */
'use strict';

const StructureCore = (() => {
  const SENS = { interna: 2, externa: 5 };

  /* pivôs fractais confirmados: k candles de cada lado já fechados;
     um pivô no índice i só é conhecido no candle i+k */
  function pivots(bars, k, start) {
    const out = [], n = bars.length;
    for (let i = Math.max(k, start || 0); i < n - k; i++) {
      let isHigh = true, isLow = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (bars[j].h > bars[i].h || (bars[j].h === bars[i].h && j < i))
          isHigh = false;
        if (bars[j].l < bars[i].l || (bars[j].l === bars[i].l && j < i))
          isLow = false;
      }
      if (isHigh) out.push({ kind: 'high', idx: i, price: bars[i].h });
      if (isLow) out.push({ kind: 'low', idx: i, price: bars[i].l });
    }
    return out;
  }

  /* opts: {sensitivity:'interna'|'externa', window, cap}
     cap = teto de eventos devolvidos (os mais recentes) */
  function compute(bars, opts) {
    opts = opts || {};
    const k = SENS[opts.sensitivity] || SENS.interna;
    const cap = opts.cap || 8;
    if (!bars || bars.length < 30)
      return { events: [], trend: 0, k, sensitivity: opts.sensitivity };
    const n = bars.length;
    const window = Math.min(n, opts.window || 240);
    const start = n - window;
    const pivs = pivots(bars, k, start);
    const byConfirm = new Map();
    pivs.forEach(p => {
      const c = p.idx + k;
      if (!byConfirm.has(c)) byConfirm.set(c, []);
      byConfirm.get(c).push(p);
    });

    let trend = 0;              /* 1 alta, -1 baixa, 0 indefinida */
    let swingHigh = null;       /* topo vigente ainda não rompido */
    let swingLow = null;        /* fundo vigente ainda não rompido */
    const events = [];

    for (let i = start; i < n; i++) {
      /* pivôs que acabaram de confirmar neste candle */
      (byConfirm.get(i) || []).forEach(p => {
        if (p.kind === 'high') {
          /* alternância: dois topos seguidos, fica o mais alto;
             topo novo mais baixo (LH) substitui só se o anterior
             já foi rompido/consumido */
          if (!swingHigh || p.price >= swingHigh.price) swingHigh = p;
          else if (trend === -1) swingHigh = p; /* LH na baixa: é o nível do CHoCH */
        } else {
          if (!swingLow || p.price <= swingLow.price) swingLow = p;
          else if (trend === 1) swingLow = p;   /* HL na alta: é o nível do CHoCH */
        }
      });
      const c = bars[i].c;
      if (swingHigh && c > swingHigh.price) {
        events.push({ type: trend === -1 ? 'CHoCH' : 'BOS', dir: 1,
          level: swingHigh.price, pivotIdx: swingHigh.idx, breakIdx: i });
        trend = 1;
        swingHigh = null;       /* consumido: próximo BOS pede topo novo */
      } else if (swingLow && c < swingLow.price) {
        events.push({ type: trend === 1 ? 'CHoCH' : 'BOS', dir: -1,
          level: swingLow.price, pivotIdx: swingLow.idx, breakIdx: i });
        trend = -1;
        swingLow = null;
      }
    }
    return { events: events.slice(-cap), total: events.length,
      trend, k, sensitivity: opts.sensitivity || 'interna', window };
  }

  return { compute, pivots, SENS };
})();
if (typeof globalThis !== 'undefined')
  globalThis.StructureCore = StructureCore;

/* ---------- ferramenta no menu lateral + desenho (só protótipo) ---------- */
if (typeof document !== 'undefined' && typeof state !== 'undefined') {
  state.structureProto = { on: true, sensitivity: 'interna' };
  try {
    const p = JSON.parse(
      localStorage.getItem('grafico-pro:proto-estrutura') || 'null');
    if (p && typeof p === 'object') {
      if (typeof p.on === 'boolean') state.structureProto.on = p.on;
      if (p.sensitivity === 'interna' || p.sensitivity === 'externa')
        state.structureProto.sensitivity = p.sensitivity;
    }
  } catch (e) {}

  if (typeof ICONS !== 'undefined' && !ICONS.structure)
    ICONS.structure =
      '<path d="M3 18l5-7 4 4 6-9"/>' +
      '<path d="M3 9h18" stroke-dasharray="3 3"/>' +
      '<path d="M18 6l3-1-1 3"/>';

  const style = document.createElement('style');
  style.textContent =
    '#structRailBtn{position:relative}' +
    '#structRailBtn.on{color:#F59E0B}' +
    '#structRailBtn.on::after{content:"";position:absolute;right:3px;' +
    'top:3px;width:6px;height:6px;border-radius:50%;background:#F59E0B}' +
    '#structPanel{position:absolute;left:10px;bottom:10px;z-index:6;' +
    'max-width:min(320px,calc(100% - 20px));border-radius:12px;' +
    'border:1px solid var(--line);' +
    'background:color-mix(in srgb,var(--panel) 86%,transparent);' +
    'backdrop-filter:blur(8px);color:var(--txt);' +
    'font:400 11.5px/1.5 Inter,sans-serif;' +
    'box-shadow:0 8px 24px rgba(0,0,0,.22)}' +
    '#structPanel[hidden]{display:none}' +
    '#structPanelHead{display:flex;align-items:center;gap:7px;' +
    'width:100%;border:0;background:none;color:var(--txt);' +
    'cursor:pointer;font:600 11.5px Inter,sans-serif;' +
    'padding:0 12px;min-height:34px;text-align:left}' +
    '#structPanelHead .st-chev{margin-left:auto;color:var(--mut);' +
    'font-size:13px}' +
    '#structPanel .st-up{color:#22C55E}#structPanel .st-down{color:#FB7185}' +
    '#structTrend{color:var(--mut);font-weight:400}' +
    '#structPanelBody{padding:0 12px 10px}' +
    '#structPanelBody p{margin:0 0 8px;color:var(--mut)}' +
    '#structPanelBody b{color:var(--txt)}' +
    '#structPanel .st-row{display:flex;align-items:center;gap:6px;' +
    'flex-wrap:wrap;color:var(--mut)}' +
    '#structPanel .st-seg{display:inline-flex;' +
    'border:1px solid var(--line);border-radius:999px;overflow:hidden}' +
    '#structPanel .st-seg button{border:0;background:transparent;' +
    'color:var(--mut);font:600 11px Inter,sans-serif;' +
    'padding:0 10px;min-height:30px;cursor:pointer}' +
    '#structPanel .st-seg button.on{color:#F59E0B;' +
    'box-shadow:inset 0 -2px 0 #F59E0B}' +
    '@media(max-width:900px){' +
    '#structRailBtn{width:40px;height:44px;min-height:44px}' +
    '#structPanel{left:62px;right:8px;max-width:none}' +
    '#structPanelHead{min-height:44px}' +
    '#structPanel .st-seg button{min-height:40px;padding:0 12px}}';
  document.head.appendChild(style);

  let structCacheKey = '', structResult = null, structPanelOpen = false;

  function saveStructPrefs() {
    try {
      localStorage.setItem('grafico-pro:proto-estrutura', JSON.stringify(
        state.structureProto));
    } catch (e) {}
  }
  function structurePanel() {
    let panel = document.getElementById('structPanel');
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'structPanel'; panel.hidden = true;
    panel.innerHTML =
      '<button id="structPanelHead" aria-expanded="false" ' +
      'aria-label="Legenda da estrutura BOS e CHoCH">' +
      '<span>⌁ Estrutura</span>' +
      '<span id="structTrend"></span>' +
      '<span class="st-chev" aria-hidden="true">⌄</span></button>' +
      '<div id="structPanelBody" hidden>' +
      '<p><b>BOS</b> = rompimento <b>a favor</b> da tendência ' +
      '(fecha além do topo anterior na alta, além do fundo na ' +
      'baixa). <b>CHoCH</b> = primeiro rompimento <b>contra</b> ' +
      'a tendência — a estrutura vira. Só conta no fechamento: ' +
      'pavio além e volta é varredura, não é BOS/CHoCH. ' +
      'Protótipo: leitura de estrutura, não é garantia.</p>' +
      '<div class="st-row"><span>Estrutura</span>' +
      '<span class="st-seg" role="group" ' +
      'aria-label="Sensibilidade da estrutura">' +
      '<button type="button" data-struct-sens="interna">' +
      'Interna</button>' +
      '<button type="button" data-struct-sens="externa">' +
      'Externa</button></span>' +
      '<span id="structSensNote"></span></div></div>';
    const wrap = document.getElementById('wrap');
    if (wrap) wrap.appendChild(panel);
    panel.querySelector('#structPanelHead').onclick = () => {
      structPanelOpen = !structPanelOpen; syncStructurePanel();
    };
    panel.querySelectorAll('[data-struct-sens]').forEach(b => {
      b.onclick = () => {
        state.structureProto.sensitivity = b.dataset.structSens;
        structCacheKey = ''; saveStructPrefs();
        syncStructurePanel(); draw();
      };
    });
    return panel;
  }
  function syncStructurePanel() {
    const panel = structurePanel();
    panel.hidden = !state.structureProto.on;
    /* empilha acima do painel da liquidez quando os dois estão ligados */
    const liq = document.getElementById('liqPanel');
    const base = innerWidth <= 900 ? 8 : 10;
    panel.style.bottom = (liq && !liq.hidden)
      ? (base + liq.offsetHeight + 8) + 'px' : base + 'px';
    panel.querySelector('#structPanelHead')
      .setAttribute('aria-expanded', String(structPanelOpen));
    panel.querySelector('#structPanelBody').hidden = !structPanelOpen;
    panel.querySelector('.st-chev').textContent =
      structPanelOpen ? '⌃' : '⌄';
    const tr = document.getElementById('structTrend');
    if (tr && structResult) {
      const last = structResult.events[structResult.events.length - 1];
      tr.textContent = '· ' +
        (structResult.trend === 1 ? 'alta' :
         structResult.trend === -1 ? 'baixa' : 'indefinida') +
        (last ? ' · último ' + last.type + ' ' +
          (last.dir > 0 ? '↑' : '↓') : '');
    }
    const note = document.getElementById('structSensNote');
    if (note)
      note.textContent = state.structureProto.sensitivity === 'interna'
        ? 'pivôs de 2 candles, mais eventos'
        : 'pivôs de 5 candles, estrutura maior';
    panel.querySelectorAll('[data-struct-sens]').forEach(b => {
      const on = b.dataset.structSens ===
        state.structureProto.sensitivity;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const btn = document.getElementById('structRailBtn');
    if (btn) {
      btn.classList.toggle('on', state.structureProto.on);
      btn.setAttribute('aria-pressed',
        String(state.structureProto.on));
    }
  }
  function toggleStructure() {
    state.structureProto.on = !state.structureProto.on;
    saveStructPrefs(); syncStructurePanel(); draw();
  }
  function structureResult() {
    const bars = state.bars;
    if (!bars.length) return { events: [], trend: 0 };
    const last = bars[bars.length - 1];
    const key = [state.ticker, state.tf, bars.length, last.t, last.c,
      state.structureProto.sensitivity].join('|');
    if (key !== structCacheKey) {
      structCacheKey = key;
      structResult = StructureCore.compute(bars,
        { sensitivity: state.structureProto.sensitivity });
      syncStructurePanel();
    }
    return structResult;
  }

  const STRUCT_COLORS = {
    dark: { up: '#22C55E', down: '#FB7185' },
    light: { up: '#15803D', down: '#BE123C' }
  };
  function drawStructure() {
    const info = { on: !!state.structureProto.on,
      sensitivity: state.structureProto.sensitivity, count: 0,
      events: [], trend: 0,
      rail: !!document.getElementById('structRailBtn') };
    window.__structureInfo = info;
    if (!state.structureProto.on || !geom || !state.bars.length) {
      const panel = document.getElementById('structPanel');
      if (panel) panel.hidden = true;
      return;
    }
    const res = structureResult();
    info.trend = res.trend;
    const light = themeDerived().light;
    const col = light ? STRUCT_COLORS.light : STRUCT_COLORS.dark;
    /* só eventos com o rompimento na vista (ou logo antes dela) */
    /* teto visual por largura: no celular, 5 marcas recentes;
       mais que isso vira poluição (o usuário pediu enxuto) */
    const visCap = geom.plotW < 500 ? 5 : 8;
    const visible = res.events.filter(ev =>
      ev.breakIdx >= geom.start - 2 && ev.breakIdx < geom.end + 2)
      .slice(-visCap);
    info.count = visible.length;
    info.events = visible.map(ev => ({ type: ev.type, dir: ev.dir,
      level: ev.level, pivotIdx: ev.pivotIdx, breakIdx: ev.breakIdx }));
    syncStructurePanel();
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, geom.plotW, geom.priceH); ctx.clip();
    const labels = [];
    visible.forEach((ev, rank) => {
      const y = geom.Y(ev.level);
      if (y < -30 || y > geom.priceH + 30) return;
      const color = ev.dir > 0 ? col.up : col.down;
      const choch = ev.type === 'CHoCH';
      /* eventos antigos mais esmaecidos; o mais recente manda */
      const fade = 0.45 + 0.55 *
        (visible.length <= 1 ? 1 : rank / (visible.length - 1));
      const x0 = Math.max(0, geom.X(ev.pivotIdx));
      const x1 = Math.min(geom.plotW, geom.X(ev.breakIdx));
      ctx.globalAlpha = (choch ? 0.95 : 0.65) * fade;
      ctx.strokeStyle = color;
      ctx.lineWidth = choch ? 1.6 : 1.1;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(y) + 0.5);
      ctx.lineTo(x1, Math.round(y) + 0.5);
      ctx.stroke(); ctx.setLineDash([]);
      /* ponto no pivô e setinha no rompimento */
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x0, y, choch ? 2.6 : 2, 0, Math.PI * 2);
      ctx.fill();
      const ah = ev.dir > 0 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(x1, y + ah * 7);
      ctx.lineTo(x1 - 4, y + ah * 1);
      ctx.lineTo(x1 + 4, y + ah * 1);
      ctx.closePath(); ctx.fill();
      labels.push({ ev, y, color, choch, fade,
        x: Math.max(30, Math.min(geom.plotW - 30, (x0 + x1) / 2)),
        text: ev.type + ' ' + (ev.dir > 0 ? '↑' : '↓') });
    });
    /* etiquetas pequenas, CHoCH preenchido e BOS discreto,
       sem empilhar: colisão desloca para longe da linha */
    ctx.font = '700 9.5px Inter,sans-serif';
    labels.forEach(lb => {
      lb.w = ctx.measureText(lb.text).width + 12; lb.h = 15;
      lb.x = Math.max(4, Math.min(geom.plotW - lb.w - 4,
        lb.x - lb.w / 2));
      const above = lb.ev.dir > 0;
      lb.top = above ? lb.y - lb.h - 6 : lb.y + 6;
      lb.top = Math.max(2, Math.min(geom.priceH - lb.h - 2, lb.top));
      lb.above = above;
    });
    labels.sort((a, b) => a.x - b.x);
    for (let i = 1; i < labels.length; i++) {
      const a = labels[i - 1], b = labels[i];
      const overlapX = b.x < a.x + a.w + 4;
      const overlapY = Math.abs(b.top - a.top) < b.h + 3;
      if (overlapX && overlapY) {
        /* primeiro tenta empurrar para a direita; se não couber,
           desloca para longe da linha */
        if (a.x + a.w + 4 + b.w <= geom.plotW - 4)
          b.x = a.x + a.w + 4;
        else
          b.top = Math.max(2, Math.min(geom.priceH - b.h - 2,
            b.above ? Math.min(a.top, b.top) - b.h - 3
                    : Math.max(a.top, b.top) + b.h + 3));
      }
    }
    labels.forEach(lb => {
      ctx.globalAlpha = lb.fade;
      if (lb.choch) {
        ctx.fillStyle = lb.color;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(lb.x, lb.top, lb.w, lb.h, 7);
        else ctx.rect(lb.x, lb.top, lb.w, lb.h);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
      } else {
        ctx.fillStyle = light ? '#FFFFFF' : '#0B1220';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(lb.x, lb.top, lb.w, lb.h, 7);
        else ctx.rect(lb.x, lb.top, lb.w, lb.h);
        ctx.fill();
        ctx.strokeStyle = lb.color; ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = lb.color;
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(lb.text, lb.x + lb.w / 2, lb.top + lb.h / 2 + 0.5);
    });
    ctx.restore();
  }

  /* botão no menu lateral, sobrevivendo às reconstruções do trilho */
  function injectStructRailBtn() {
    const rail = document.getElementById('toolrail');
    if (!rail || document.getElementById('structRailBtn')) return;
    const html = railBtn('structure',
      'Estrutura — BOS e CHoCH (protótipo)',
      { on: state.structureProto.on,
        pressed: state.structureProto.on,
        attrs: 'id="structRailBtn"' });
    const liq = document.getElementById('liqRailBtn');
    const wrap = liq && liq.closest('.railbtn-wrap');
    if (wrap) wrap.insertAdjacentHTML('afterend', html);
    else rail.insertAdjacentHTML('beforeend', html);
    const btn = document.getElementById('structRailBtn');
    if (btn) btn.onclick = e => {
      e.stopPropagation(); toggleStructure(); buildControls();
    };
  }
  const _buildControls = buildControls;
  buildControls = function () {
    _buildControls();
    injectStructRailBtn();
    syncStructurePanel();
  };
  const _draw = draw;
  draw = function () {
    _draw();
    drawStructure();
  };
  structurePanel();
  syncStructurePanel();
}
