/* Protótipo: linhas do paper MACD × varredura no gráfico.
   Só leitura visual: reaproveita o PaperMacdCore oficial (regra
   congelada, hash exibido na tela) e desenha entrada/stop/alvo
   quando o papel tem posição aberta ou pendente. Sem posição,
   nada é desenhado. Nenhuma ordem real. */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const WORKER = 'https://flow-ia-dados.rafadibike.workers.dev';
  const Core = globalThis.PaperMacdCore;
  const TF_RANGE = { '60m': '6mo', '1d': '2y', '1wk': '5y' };
  let ticker = 'ITSA4', tf = '1d';
  let bars = [], paper = null, route = '—', loading = false;
  let lastPrice = null, lastPriceAt = null, pollTimer = null;
  const META = new Map((globalThis.PG_UNIVERSO || []).map(u => [u.t, u]));
  const inOfficial = t => Core.RULE.universe.includes(t);
  let viewCount = 90, viewEnd = null; /* índice exclusivo do fim visível */

  const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d,
      maximumFractionDigits: d });
  const fmtR = v => v == null || !isFinite(v) ? '—'
    : (v > 0 ? '+' : '') + fmt(v) + 'R';
  const esc = s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- dados (mesma fonte do módulo oficial) ---------- */
  async function fetchYahoo(sym, interval, range) {
    const inner = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
      sym + '.SA?interval=' + interval + '&range=' + range +
      '&includePrePost=false';
    const routes = [
      { name: 'proxy próprio', url: WORKER + '/?url=' + encodeURIComponent(inner) },
      { name: 'corsproxy', url: 'https://corsproxy.link/?' + encodeURIComponent(inner) },
      { name: 'allorigins', url: 'https://api.allorigins.win/raw?url=' + encodeURIComponent(inner) }
    ];
    let lastErr = null;
    for (const r of routes) {
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 20000);
        const resp = await fetch(r.url, { signal: ctl.signal });
        clearTimeout(to);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return { bars: Core.barsFromYahoo(await resp.json()), route: r.name };
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('sem dados');
  }

  async function load() {
    const raw = $('pgTicker').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,7}$/.test(raw)) {
      $('pgTicker').classList.add('invalid');
      $('pgError').textContent = 'Papel inválido: digite o código, ex.: ITSA4.';
      return;
    }
    $('pgTicker').classList.remove('invalid');
    $('pgError').textContent = '';
    ticker = raw; tf = $('pgTf').value;
    if (loading) return;
    loading = true;
    $('pgLoad').disabled = true;
    $('pgStatus').textContent = 'Buscando candles reais de ' + ticker + '…';
    try {
      const chartP = fetchYahoo(ticker, tf, TF_RANGE[tf]);
      const paperP = fetchYahoo(ticker, '1d', '5y'); /* igual ao módulo oficial */
      const [chart, daily] = await Promise.all([chartP, paperP]);
      bars = chart.bars; route = chart.route;
      viewEnd = bars.length;
      viewCount = Math.min(90, bars.length);
      const closed = Core.closedBars(daily.bars, Date.now());
      paper = Core.processTicker(ticker, closed);
      lastPrice = bars.length ? bars[bars.length - 1].c : null;
      lastPriceAt = new Date();
      const last = bars[bars.length - 1];
      $('pgStatus').innerHTML = '<b>' + esc(ticker) + '</b> · ' +
        bars.length + ' candles · último ' + fmt(last.c) + ' · Yahoo via ' +
        esc(route) + ' · delay ~15 min · regra do paper hash <code>' +
        Core.RULE_HASH + '</code>';
      renderInfo();
      draw();
      startPoll();
    } catch (e) {
      $('pgError').innerHTML = 'Não consegui carregar ' + esc(ticker) +
        ' (' + esc(e.message || e) + '). ' +
        '<button type="button" id="pgRetry" class="pg-btn small">Tentar de novo</button>';
      const rb = $('pgRetry');
      if (rb) rb.onclick = load;
      if (bars.length) draw(); /* mantém o gráfico anterior */
    } finally {
      loading = false;
      $('pgLoad').disabled = false;
    }
  }

  /* ---------- parcial da posição aberta (paper) ---------- */
  function partial() {
    if (!paper || !paper.open || lastPrice == null) return null;
    const p = paper.open;
    const diff = lastPrice - p.entry;
    return { price: lastPrice, r: diff / p.riskDist,
      pct: diff / p.entry * 100, perShare: diff,
      per10k: diff / p.entry * 10000 };
  }
  const fmtSigned = (v, d = 2) => (v > 0 ? '+' : '') + fmt(v, d);

  /* ---------- linhas do paper ---------- */
  function paperLines() {
    if (!paper) return [];
    if (paper.open) {
      const p = paper.open;
      const pt = partial();
      const cur = pt ? [{ price: pt.price,
        color: pt.r >= 0 ? '#22c55e' : '#f87171', dash: [2, 3],
        label: 'Agora ' + fmt(pt.price) + ' · ' + fmtR(pt.r) + ' · ' +
          fmtSigned(pt.pct, 1) + '%' }] : [];
      return cur.concat([
        { price: p.target, color: '#22c55e', dash: [6, 4],
          label: 'Alvo 2R ' + fmt(p.target) },
        { price: p.entry, color: '#38bdf8', dash: [],
          label: 'Paper entrada ' + fmt(p.entry) },
        { price: p.stop, color: '#f87171', dash: [6, 4],
          label: 'Stop ' + fmt(p.stop) }
      ]);
    }
    if (paper.pending) {
      const p = paper.pending;
      return [{ price: p.signalClose, color: '#f59e0b', dash: [3, 4],
        label: 'Paper pendente · entra na próx. abertura' }];
    }
    return [];
  }

  function scopeNote() {
    const m = META.get(ticker);
    const kind = m ? m.k : 'Papel';
    if (inOfficial(ticker))
      return '<span class="pg-mut">' + kind + ' do universo oficial de 20 ' +
        'líquidos da validação.</span>';
    return '<span class="pg-mut">Protótipo: universo expandido (' + kind +
      (m ? ', vol. financeiro médio ~R$ ' + fmt(m.v, 1) + ' mi/dia' : '') +
      ') em modo exploração. A validação oficial do paper segue só nos 20 ' +
      'líquidos, regra congelada.' +
      (m && m.k === 'BDR' ? ' BDR carrega variação cambial embutida.' : '') +
      '</span>';
  }

  function renderInfo() {
    const box = $('pgInfo');
    $('pgInfoTitle').textContent = 'Paper neste papel — ' + ticker;
    if (paper && paper.open) {
      const p = paper.open, pt = partial();
      const cls = pt && pt.r >= 0 ? 'pg-pos' : 'pg-neg';
      box.innerHTML =
        '<div class="row"><b>Posição aberta</b><span class="pg-mut">sinal ' +
        p.signalDate + ' · entrada ' + p.entryDate + ' (abertura)</span></div>' +
        (pt ? '<div class="pg-big ' + cls + '">' + fmtR(pt.r) +
          ' <span class="pg-bigsub">' + fmtSigned(pt.pct, 1) + '% · R$ ' +
          fmtSigned(pt.per10k, 0) + ' por R$ 10 mil (paper)</span></div>' +
          '<div class="row"><span class="pg-chip">Agora <b>' + fmt(pt.price) +
          '</b></span><span class="pg-chip">Por ação R$ ' +
          fmtSigned(pt.perShare) + '</span>' +
          '<span class="pg-mut">atualizado às ' +
          lastPriceAt.toLocaleTimeString('pt-BR') +
          ' · delay ~15 min · recarrega a cada 1 min</span></div>' : '') +
        '<div class="row">' +
        '<span class="pg-chip"><span class="pg-dot" style="border-color:#38bdf8"></span>Entrada ' + fmt(p.entry) + '</span>' +
        '<span class="pg-chip"><span class="pg-dot" style="border-color:#f87171"></span>Stop ' + fmt(p.stop) + '</span>' +
        '<span class="pg-chip"><span class="pg-dot" style="border-color:#22c55e"></span>Alvo 2R ' + fmt(p.target) + '</span></div>' +
        '<span class="pg-mut">Valor em reais é simulação paper declarada ' +
        '(posição hipotética de R$ 10 mil na entrada), sem custos. A gestão ' +
        'oficial do paper usa candle diário fechado.</span>' + scopeNote();
      return;
    }
    if (paper && paper.pending) {
      const p = paper.pending;
      box.innerHTML =
        '<div class="row"><b>Sinal pendente</b><span class="pg-mut">sinal no fecho de ' +
        p.signalDate + ' a ' + fmt(p.signalClose) + '</span></div>' +
        '<span class="pg-mut">Entra na abertura do próximo pregão. Stop e alvo só ' +
        'existem depois da abertura (stop = abertura − 1,5×ATR de ' + fmt(p.atr) +
        '); por isso o gráfico mostra só a linha do sinal, sem inventar preço.</span>' +
        scopeNote();
      return;
    }
    box.innerHTML = '<span class="pg-mut">Sem posição aberta nem sinal pendente ' +
      'do paper em ' + esc(ticker) + ' no último fecho' +
      (paper && paper.lastDate ? ' (' + paper.lastDate + ')' : '') +
      '. Por isso o gráfico fica limpo, sem linhas.</span>' + scopeNote();
  }

  /* atualização do parcial a cada 1 min (delay ~15 min da fonte) */
  function startPoll() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      if (document.hidden || loading || !bars.length) return;
      const t = ticker;
      try {
        const r = await fetchYahoo(t, '15m', '5d');
        if (t !== ticker || !r.bars.length) return;
        lastPrice = r.bars[r.bars.length - 1].c;
        lastPriceAt = new Date();
        renderInfo(); draw();
      } catch (e) { /* mantém o último parcial; próxima tentativa em 1 min */ }
    }, 60000);
  }

  /* ---------- gráfico ---------- */
  const cv = $('pgChart'), ctx = cv.getContext('2d');
  function themeColors() {
    const light = document.documentElement.dataset.theme === 'light';
    return light
      ? { grid: '#e3e8f2', text: '#5b657a', up: '#16a34a', down: '#dc2626',
          labelBg: 'rgba(255,255,255,.92)' }
      : { grid: '#1e2942', text: '#8a94a8', up: '#22c55e', down: '#f87171',
          labelBg: 'rgba(11,15,26,.88)' };
  }
  function draw() {
    const wrap = cv.parentElement;
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!bars.length) return;
    const C = themeColors();
    const axisW = 58, dateH = 20, padT = 10;
    const plotW = w - axisW, plotH = h - dateH - padT;
    viewEnd = Math.max(5, Math.min(bars.length, viewEnd == null ? bars.length : viewEnd));
    viewCount = Math.max(10, Math.min(bars.length, viewCount));
    const start = Math.max(0, viewEnd - viewCount);
    const vis = bars.slice(start, viewEnd);
    const lines = paperLines();
    let lo = Math.min(...vis.map(b => b.l)), hi = Math.max(...vis.map(b => b.h));
    lines.forEach(l => { lo = Math.min(lo, l.price); hi = Math.max(hi, l.price); });
    const span = (hi - lo) || 1; lo -= span * 0.06; hi += span * 0.06;
    const Y = p => padT + plotH * (1 - (p - lo) / (hi - lo));
    const step = plotW / vis.length;
    const X = i => (i + 0.5) * step;
    /* grade + eixo de preço */
    ctx.font = '11px system-ui'; ctx.textBaseline = 'middle';
    for (let g = 0; g <= 4; g++) {
      const p = lo + (hi - lo) * g / 4, y = Y(p);
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(plotW, y); ctx.stroke();
      ctx.fillStyle = C.text; ctx.textAlign = 'left';
      ctx.fillText(fmt(p), plotW + 6, y);
    }
    /* candles */
    const bw = Math.max(1, Math.min(14, step * 0.65));
    vis.forEach((b, i) => {
      const col = b.c >= b.o ? C.up : C.down;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X(i), Y(b.h)); ctx.lineTo(X(i), Y(b.l)); ctx.stroke();
      const yO = Y(b.o), yC = Y(b.c);
      ctx.fillRect(X(i) - bw / 2, Math.min(yO, yC), bw, Math.max(1, Math.abs(yC - yO)));
    });
    /* eixo de datas */
    ctx.fillStyle = C.text; ctx.textAlign = 'center';
    const maxLabels = Math.max(2, Math.floor(plotW / 110));
    const every = Math.max(1, Math.ceil(vis.length / maxLabels));
    vis.forEach((b, i) => {
      if (i % every && i !== vis.length - 1) return;
      if (i !== vis.length - 1 && vis.length - 1 - i < every * 0.7) return;
      const d = new Date(b.t * 1000);
      const s = tf === '60m'
        ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
        : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
      ctx.fillText(s, Math.min(plotW - 24, Math.max(24, X(i))), h - dateH / 2);
    });
    /* linhas do paper + etiquetas sem sobreposição */
    const placed = lines.map(l => ({ ...l, y: Y(l.price), ly: Y(l.price) }))
      .sort((a, b) => a.y - b.y);
    for (let i = 1; i < placed.length; i++)
      if (placed[i].ly - placed[i - 1].ly < 19) placed[i].ly = placed[i - 1].ly + 19;
    for (let i = placed.length - 1; i >= 0; i--) {
      placed[i].ly = Math.max(padT + 9, Math.min(padT + plotH - 9, placed[i].ly));
      if (i < placed.length - 1 && placed[i + 1].ly - placed[i].ly < 19)
        placed[i].ly = placed[i + 1].ly - 19;
    }
    ctx.font = '600 11px system-ui';
    placed.forEach(l => {
      ctx.strokeStyle = l.color; ctx.lineWidth = 1.4;
      ctx.setLineDash(l.dash);
      ctx.beginPath(); ctx.moveTo(0, l.y); ctx.lineTo(plotW, l.y); ctx.stroke();
      ctx.setLineDash([]);
      const tw = ctx.measureText(l.label).width + 12;
      const lx = Math.max(4, plotW - tw - 4);
      ctx.fillStyle = C.labelBg;
      ctx.strokeStyle = l.color; ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx, l.ly - 9, tw, 18, 5);
      else ctx.rect(lx, l.ly - 9, tw, 18);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = l.color; ctx.textAlign = 'center';
      ctx.fillText(l.label, lx + tw / 2, l.ly + 0.5);
    });
  }

  /* ---------- interação: pan/zoom ---------- */
  let drag = null; const pointers = new Map(); let pinchDist = 0;
  cv.addEventListener('pointerdown', e => {
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag = { x: e.clientX, end: viewEnd, count: viewCount };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  cv.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId) || !bars.length) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const plotW = cv.parentElement.clientWidth - 58;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0 && d > 0) {
        viewCount = Math.round(drag.count * pinchDist / d);
        draw();
      }
      return;
    }
    if (!drag) return;
    const barsPerPx = drag.count / Math.max(1, plotW);
    viewEnd = Math.round(drag.end - (e.clientX - drag.x) * barsPerPx);
    draw();
  });
  const endPointer = e => {
    pointers.delete(e.pointerId);
    if (!pointers.size) drag = null;
    else drag = { x: [...pointers.values()][0].x, end: viewEnd, count: viewCount };
  };
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    viewCount = Math.round(viewCount * (e.deltaY > 0 ? 1.15 : 0.87));
    draw();
  }, { passive: false });
  $('pgZoomIn').onclick = () => { viewCount = Math.round(viewCount * 0.7); draw(); };
  $('pgZoomOut').onclick = () => { viewCount = Math.round(viewCount * 1.4); draw(); };
  $('pgRecent').onclick = () => {
    viewEnd = bars.length; viewCount = Math.min(90, bars.length || 90); draw();
  };

  /* ---------- controles ---------- */
  const dl = $('pgUniverse');
  (globalThis.PG_UNIVERSO || []).forEach(u => {
    const o = document.createElement('option');
    o.value = u.t;
    o.label = u.k + ' · ' + u.n + ' · ~R$ ' + fmt(u.v, 1) + ' mi/dia' +
      (inOfficial(u.t) ? ' · oficial' : '');
    dl.appendChild(o);
  });
  Core.RULE.universe.forEach(t => {
    if (!META.has(t)) {
      const o = document.createElement('option');
      o.value = t; o.label = 'oficial'; dl.appendChild(o);
    }
  });
  $('pgUniverseNote').textContent = (globalThis.PG_UNIVERSO || []).length +
    ' papéis líquidos (ações/units e BDRs, vol. financeiro médio 20d ' +
    '≥ R$ 5 mi, snapshot do Radar). Validação oficial: só os 20.';
  $('pgLoad').onclick = load;
  $('pgTicker').addEventListener('keydown', e => { if (e.key === 'Enter') load(); });
  $('pgTicker').addEventListener('change', load);
  $('pgTf').addEventListener('change', load);
  $('pgTheme').onclick = () => {
    const el = document.documentElement;
    el.dataset.theme = el.dataset.theme === 'light' ? 'dark' : 'light';
    draw();
  };
  window.addEventListener('resize', draw);

  const q = new URLSearchParams(location.search);
  if (q.get('ticker')) $('pgTicker').value = q.get('ticker').toUpperCase();
  if (q.get('tf') && TF_RANGE[q.get('tf')]) $('pgTf').value = q.get('tf');
  if (q.get('theme') === 'light') document.documentElement.dataset.theme = 'light';
  load();
})();
