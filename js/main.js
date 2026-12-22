/* Shell do Flow.IA Terminal (fase 1): liga topbar/busca/TFs/ferramentas
   aos módulos. Não calcula indicador nem regra — só orquestra estado. */
import { Chart } from './modules/chart.js';
import {
  barsToWeekly, candleCountdown, fetchLive, loadIndex, loadRadar,
  loadSnapshot, mergeBars, rowsToBars, toWeekly,
} from './modules/data.js';
import { DRAW_TYPES, loadDrawings, saveDrawings } from './modules/drawings.js';
import {
  IND_TYPES, computeAll, instanceLabel, loadInstances, makeInstance, saveInstances,
} from './modules/indicators.js';
import { renderRadar } from './modules/radar.js';
import { applyTrade, boletaMessage, createPaper, loadPaper, renderBoleta, savePaper } from './modules/boleta.js';
import { renderPatternsPlaceholder } from './modules/patterns.js';
import { renderStrategiesPlaceholder } from './modules/strategies.js';
import {
  TFS, createState, escHtml, fmtClock, fmtDateTime, fmtPct, fmtPrice,
  savePrefs, tfLabel,
} from './modules/state.js';

const $ = (id) => document.getElementById(id);
const state = createState();
state.indicators = loadInstances();
let paper = loadPaper();
let radarData = null;
let liveGen = 0, liveTimer = null, liveCtrls = null;

const chart = new Chart($('chart'), state, {
  onCrosshair: (bar) => renderOhlc(bar),
  onDrawingsChange: () => { saveDrawings(state.ticker, state.tf, state.drawings); syncDrawingButtons(); },
  onSelectDrawing: () => syncDrawingButtons(),
});

function lastBar() { return state.bars[state.bars.length - 1] || null; }
function recompute() { chart.setData(computeAll(state.indicators, state.bars, state.tf)); }

function renderOhlc(bar) {
  const b = bar || lastBar();
  if (!b) { $('ohlc').textContent = ''; return; }
  const chg = b.o ? (b.c / b.o - 1) * 100 : 0;
  $('ohlc').innerHTML = `${escHtml(state.ticker)} · ${tfLabel(state.tf)} · ${fmtDateTime(b.t)} · ` +
    `A ${fmtPrice(b.o)} · Máx ${fmtPrice(b.h)} · Mín ${fmtPrice(b.l)} · F ${fmtPrice(b.c)} · ` +
    `<span class="${chg >= 0 ? 'up' : 'down'}">${fmtPct(chg)}</span> · Vol ${Math.round(b.v || 0).toLocaleString('pt-BR')}`;
}

function updateStatus() {
  const last = lastBar(), L = state.live;
  $('quote').innerHTML = last
    ? `<span class="qt">${escHtml(state.ticker)}</span><span class="qp">R$ ${fmtPrice(last.c)}</span>` +
      `<span class="${last.c >= last.o ? 'up' : 'down'}">${fmtPct(last.o ? (last.c / last.o - 1) * 100 : 0)}</span>`
    : `<span class="qt">${escHtml(state.ticker)}</span>`;
  const badge = $('delayBadge');
  if (L.inFlight) { badge.textContent = 'ATUALIZANDO… · DELAY ~15 MIN'; badge.className = 'badge'; }
  else if (L.mode === 'live') { badge.textContent = 'AO VIVO · DELAY ~15 MIN'; badge.className = 'badge live'; }
  else { badge.textContent = 'SNAPSHOT · DELAY ~15 MIN'; badge.className = 'badge snap'; }
  const st = $('liveStatus');
  let txt = L.inFlight ? 'atualizando…'
    : L.mode === 'live' ? `atualizado ${fmtClock(L.updatedAt)} · via ${L.proxy}`
    : 'snapshot' + (L.error ? ' · falhou: ' + L.error.slice(0, 90) : '');
  if (!L.inFlight && L.intervalSec > 0 && L.nextAt)
    txt += ` · próxima em ${Math.max(0, Math.ceil((L.nextAt - Date.now()) / 1000))}s`;
  if (L.intervalSec === 0) txt += ' · auto desligado';
  st.textContent = txt;
  st.className = 'live-status' + (L.mode === 'live' ? ' live' : L.error ? ' err' : '');
  st.title = L.error ? 'Erro da busca ao vivo: ' + L.error : txt;

  const ok = state.index?.withData?.length ?? 0, total = state.index?.tickers?.length ?? 0;
  $('status').innerHTML =
    `<b>${escHtml(state.ticker)} · ${tfLabel(state.tf)}</b> · Fonte: Yahoo Finance, ` +
    `<b>delay ~15 min</b> (não é tempo real) · ` +
    (L.mode === 'live'
      ? `atualizado às <b>${fmtClock(L.updatedAt)}</b> via ${escHtml(L.proxy)} · `
      : `snapshot gravado${L.error ? ' (busca ao vivo falhou: ' + escHtml(L.error) + ')' : ''} · `) +
    (last ? `último candle: <b>${fmtDateTime(last.t)}</b> · ${state.bars.length} candles · ` : 'sem candles · ') +
    `snapshot gerado em ${state.generatedAt ? fmtDateTime(Date.parse(state.generatedAt) / 1000) : '—'}` +
    (total ? ` · cobertura: ${ok}/${total} papéis com dados reais` : '') +
    (state.tf === '1wk' ? ' · semanal derivado do diário' : '') +
    ' · desenhos/indicadores/paper salvos neste aparelho';
  renderOhlc(null);
  if (state.rightTab === 'boleta') renderBoletaPane();
}

function showMsg(html) {
  const m = $('chartMsg');
  if (!html) { m.hidden = true; m.innerHTML = ''; return; }
  m.innerHTML = html; m.hidden = false;
}

/* ---------- papel / TF ---------- */
const snapshotCache = {};
async function selectTicker(ticker) {
  ticker = String(ticker || '').trim().toUpperCase();
  if (!ticker) return;
  state.ticker = ticker;
  $('search').value = ticker;
  hideResults();
  state.recents = [ticker, ...state.recents.filter((t) => t !== ticker)].slice(0, 8);
  savePrefs(state);
  const cov = state.index?.coverage?.[ticker];
  if (cov && !Object.values(cov.tfs || {}).some((n) => n > 0)) {
    state.bars = []; state.snapshot = null; state.generatedAt = null;
    showMsg(`<div><strong style="color:var(--amber)">${escHtml(ticker)} — sem dados</strong><br><br>` +
      'A fonte (Yahoo Finance) não retornou candles para este ticker, provavelmente renomeado na B3.<br>' +
      'Nenhum dado foi inventado. Busque outro papel.</div>');
    state.live.mode = 'snapshot'; state.live.error = '';
    loadDrawingsIntoState(); recompute(); updateStatus(); scheduleLive();
    return;
  }
  try {
    if (!snapshotCache[ticker]) snapshotCache[ticker] = await loadSnapshot(ticker);
    state.snapshot = snapshotCache[ticker];
    state.generatedAt = state.snapshot.generatedAt || null;
  } catch {
    /* Fora do snapshot (ex.: vindo do Radar): abre vazio e a busca ao
       vivo preenche com candles reais (delay). */
    state.snapshot = { ticker, series: { '15m': [], '30m': [], '60m': [], '1d': [] } };
    state.generatedAt = null;
    showMsg(`<div>Buscando candles reais de ${escHtml(ticker)} (Yahoo, delay ~15 min)…</div>`);
  }
  applyTf(state.tf);
}

function loadDrawingsIntoState() {
  state.drawings = loadDrawings(state.ticker, state.tf);
  state.selectedDrawingId = null;
  chart.cancelPending();
  syncDrawingButtons();
}

function applyTf(tf) {
  state.tf = tf;
  document.querySelectorAll('#tfs button').forEach((b) =>
    b.classList.toggle('on', b.dataset.tf === tf));
  savePrefs(state);
  const rows = state.snapshot?.series?.[tf === '1wk' ? '1d' : tf] || [];
  const cached = state.liveCache[state.ticker + '|' + tf];
  state.bars = cached ? cached.slice()
    : tf === '1wk' ? toWeekly(rows) : rowsToBars(rows);
  state.cross = -1;
  loadDrawingsIntoState();
  chart.resetView();
  recompute();
  if (!state.bars.length && !state.snapshot?.series)
    showMsg(`<div>Sem candles reais de ${escHtml(state.ticker)} neste tempo gráfico.</div>`);
  else if (state.bars.length) showMsg(null);
  updateStatus();
  refreshLive('tf');
}

/* ---------- atualização automática (polling com delay) ---------- */
function scheduleLive() {
  clearTimeout(liveTimer); liveTimer = null;
  const L = state.live;
  if (L.intervalSec <= 0) { L.nextAt = null; updateStatus(); return; }
  L.nextAt = Date.now() + L.intervalSec * 1000;
  liveTimer = setTimeout(() => {
    if (document.hidden) { scheduleLive(); return; } /* aba oculta: pausa */
    refreshLive('poll');
  }, L.intervalSec * 1000);
  updateStatus();
}

async function refreshLive(reason) {
  const L = state.live;
  if (!state.snapshot) return;
  const key = state.ticker + '|' + state.tf;
  if (L.inFlight && L.key === key && reason === 'poll') return;
  const gen = ++liveGen;
  if (L.inFlight && liveCtrls) liveCtrls.forEach((c) => c.abort());
  L.inFlight = true; L.key = key; updateStatus();
  const { ticker, tf } = state;
  try {
    const { parsed, proxy } = await fetchLive(ticker, tf, {
      preferProxy: L.proxy,
      isCancelled: () => gen !== liveGen,
      onControllers: (ctrls) => { liveCtrls = ctrls; },
    });
    if (gen !== liveGen || state.ticker !== ticker || state.tf !== tf) return;
    const fresh = tf === '1wk' ? barsToWeekly(parsed.bars) : parsed.bars;
    const merged = mergeBars(state.bars, fresh, state.view.end);
    state.bars = merged.bars;
    state.view.end = merged.viewEnd;
    state.liveCache[key] = state.bars;
    L.mode = 'live'; L.proxy = proxy; L.error = ''; L.updatedAt = Date.now();
    showMsg(state.bars.length ? null
      : `<div>Sem candles reais de ${escHtml(ticker)} neste tempo gráfico.</div>`);
    recompute();
  } catch (e) {
    if (gen !== liveGen) return;
    L.mode = 'snapshot';
    L.error = String(e?.message || e);
    if (!state.bars.length)
      showMsg(`<div><strong style="color:var(--amber)">${escHtml(ticker)} — sem candles</strong><br><br>` +
        `Snapshot ausente e busca ao vivo falhou (${escHtml(L.error)}).<br>Nenhum dado foi inventado.</div>`);
  } finally {
    if (gen === liveGen) { L.inFlight = false; scheduleLive(); }
  }
}

/* ---------- busca (universo do índice) ---------- */
let searchActive = -1, searchItems = [];
function universe() {
  const idx = state.index;
  if (!idx) return [];
  return (idx.tickers || []).map((ticker) => ({
    ticker,
    name: idx.coverage?.[ticker]?.name || '',
    sector: idx.coverage?.[ticker]?.sector || '',
    hasData: (idx.withData || []).includes(ticker),
    finVol20: idx.coverage?.[ticker]?.finVol20 || 0,
  }));
}
function hideResults() { $('searchResults').hidden = true; searchActive = -1; }
function renderSearch(q) {
  const box = $('searchResults');
  const query = q.trim().toLowerCase();
  let items = universe();
  if (query) items = items.filter((i) =>
    i.ticker.toLowerCase().includes(query) ||
    i.name.toLowerCase().includes(query) ||
    i.sector.toLowerCase().includes(query));
  else items = state.recents.map((t) => items.find((i) => i.ticker === t)).filter(Boolean)
    .concat(items.filter((i) => !state.recents.includes(i.ticker)));
  items.sort((a, b) => {
    const ap = a.ticker.toLowerCase().startsWith(query) ? 0 : 1;
    const bp = b.ticker.toLowerCase().startsWith(query) ? 0 : 1;
    return ap - bp || b.finVol20 - a.finVol20;
  });
  searchItems = items.slice(0, 12);
  searchActive = searchItems.length ? 0 : -1;
  box.innerHTML = searchItems.length
    ? searchItems.map((i, n) => `<button type="button" data-ticker="${escHtml(i.ticker)}"
        class="${n === searchActive ? 'active' : ''}"><span><strong>${escHtml(i.ticker)}</strong>
        <small>${escHtml(i.name || i.sector)}</small></span>
        <small>${escHtml(i.sector)}${i.hasData ? '' : ' · sem dados'}</small></button>`).join('')
    : '<button type="button" disabled>Nenhum papel do universo bate com a busca.</button>';
  box.hidden = false;
  box.querySelectorAll('button[data-ticker]').forEach((el) =>
    el.addEventListener('click', () => selectTicker(el.dataset.ticker)));
}
function bindSearch() {
  const input = $('search');
  input.addEventListener('focus', () => renderSearch(input.value === state.ticker ? '' : input.value));
  input.addEventListener('input', () => renderSearch(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      searchActive = Math.max(0, Math.min(searchItems.length - 1,
        searchActive + (e.key === 'ArrowDown' ? 1 : -1)));
      [...$('searchResults').children].forEach((el, n) =>
        el.classList.toggle('active', n === searchActive));
    } else if (e.key === 'Enter') {
      const item = searchItems[searchActive];
      selectTicker(item ? item.ticker : input.value);
    } else if (e.key === 'Escape') hideResults();
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) hideResults();
  });
}

/* ---------- ferramentas / desenhos ---------- */
function syncDrawingButtons() {
  $('deleteDrawing').disabled = !state.selectedDrawingId;
}
function bindTools() {
  const tools = [{ id: 'cursor', label: 'Cursor' },
    ...Object.entries(DRAW_TYPES).map(([id, d]) => ({ id, label: d.label }))];
  $('tools').innerHTML = tools.map((t) =>
    `<button type="button" data-tool="${t.id}" class="${state.tool === t.id ? 'on' : ''}">${escHtml(t.label)}</button>`).join('');
  $('tools').querySelectorAll('button').forEach((btn) => btn.onclick = () => {
    state.tool = btn.dataset.tool;
    chart.cancelPending();
    $('tools').querySelectorAll('button').forEach((b) =>
      b.classList.toggle('on', b.dataset.tool === state.tool));
  });
  $('deleteDrawing').onclick = deleteSelectedDrawing;
  $('clearDrawings').onclick = () => {
    state.drawings = []; state.selectedDrawingId = null;
    saveDrawings(state.ticker, state.tf, []);
    syncDrawingButtons(); chart.draw();
  };
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') &&
        !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || ''))
      deleteSelectedDrawing();
    if (e.key === 'Escape') chart.cancelPending();
  });
}
function deleteSelectedDrawing() {
  if (!state.selectedDrawingId) return;
  state.drawings = state.drawings.filter((d) => d.id !== state.selectedDrawingId);
  state.selectedDrawingId = null;
  saveDrawings(state.ticker, state.tf, state.drawings);
  syncDrawingButtons(); chart.draw();
}

/* ---------- indicadores (configuração) ---------- */
function renderIndicators() {
  $('addIndType').innerHTML = Object.entries(IND_TYPES)
    .map(([id, d]) => `<option value="${id}">${escHtml(d.label)}</option>`).join('');
  $('indList').innerHTML = state.indicators.map((inst) => {
    const def = IND_TYPES[inst.type];
    const fields = def.fields.map((f) => `<label>${escHtml(f.label)}
      <input type="number" data-uid="${inst.uid}" data-field="${f.key}"
        value="${inst.params[f.key]}" min="${f.min}" max="${f.max}" step="${f.step || 1}"></label>`).join('');
    return `<div class="ind-row">
      <span class="ind-name">${escHtml(instanceLabel(inst))}</span>${fields}
      <label>Cor <input type="color" data-uid="${inst.uid}" data-field="color"
        value="${escHtml(inst.params.color || '#f5c542')}"></label>
      <label><input type="checkbox" data-uid="${inst.uid}" data-field="visible"
        ${inst.visible ? 'checked' : ''}> visível</label>
      <span class="spacer"></span>
      <button type="button" class="btn ghost" data-remove="${inst.uid}">Remover</button>
    </div>`;
  }).join('') || '<p class="muted">Nenhum indicador. Adicione EMA, SMA, Bollinger, VWAP, volume, RSI ou MACD.</p>';
  $('indList').querySelectorAll('input').forEach((input) => {
    input.addEventListener('change', () => {
      const inst = state.indicators.find((i) => i.uid === input.dataset.uid);
      if (!inst) return;
      if (input.dataset.field === 'visible') inst.visible = input.checked;
      else if (input.dataset.field === 'color') inst.params.color = input.value;
      else inst.params[input.dataset.field] = Math.max(1, +input.value || 1);
      saveInstances(state.indicators);
      renderIndicators(); recompute();
    });
  });
  $('indList').querySelectorAll('[data-remove]').forEach((btn) => btn.onclick = () => {
    state.indicators = state.indicators.filter((i) => i.uid !== btn.dataset.remove);
    saveInstances(state.indicators);
    renderIndicators(); recompute();
  });
}

/* ---------- bloco direito: Radar × boleta paper ---------- */
function setRightTab(tab) {
  state.rightTab = tab; savePrefs(state);
  $('tabRadar').classList.toggle('on', tab === 'radar');
  $('tabBoleta').classList.toggle('on', tab === 'boleta');
  $('radarPane').hidden = tab !== 'radar';
  $('boletaPane').hidden = tab !== 'boleta';
  if (tab === 'boleta') renderBoletaPane();
}
function renderRadarPane() {
  if (!radarData) return;
  const rows = renderRadar($('radarList'), radarData, {
    q: $('radarQ').value, type: $('radarType').value,
    liq: +$('radarLiq').value || 0, limit: 60,
  }, (ticker) => selectTicker(ticker));
  $('radarMeta').textContent =
    `Snapshot ${fmtDateTime(Date.parse(radarData.generatedAt) / 1000)} · ` +
    `${radarData.withData}/${radarData.total} papéis com dados na fonte · ` +
    `mostrando ${rows.length} por score (triagem, não recomendação). Clique abre no gráfico.`;
}
function renderBoletaPane() {
  renderBoleta($('boletaBox'), paper,
    { ticker: state.ticker, lastPrice: lastBar()?.c ?? null },
    {
      onTrade: (side, qty) => {
        const res = applyTrade(paper, { ticker: state.ticker, side, qty, price: lastBar()?.c });
        if (res.error) { boletaMessage($('boletaBox'), res.error, true); return; }
        paper = res.paper; savePaper(paper); renderBoletaPane();
        boletaMessage($('boletaBox'),
          `${side === 'buy' ? 'Compra' : 'Venda'} paper registrada: ${Math.floor(+qty)} ${state.ticker}.`);
      },
      onReset: () => { paper = createPaper(); savePaper(paper); renderBoletaPane(); },
    });
}

/* ---------- relógio do candle + status ao vivo ---------- */
setInterval(() => {
  const c = candleCountdown(state.tf);
  $('candleCountdown').textContent = `candle fecha em ${c.label}`;
  if (state.live.nextAt && !state.live.inFlight) updateStatus();
}, 1000);

/* ---------- boot ---------- */
async function boot() {
  $('tfs').innerHTML = TFS.map((t) =>
    `<button type="button" data-tf="${t.id}" class="${state.tf === t.id ? 'on' : ''}">${t.label}</button>`).join('');
  $('tfs').querySelectorAll('button').forEach((btn) =>
    btn.onclick = () => { if (btn.dataset.tf !== state.tf) applyTf(btn.dataset.tf); });
  bindSearch(); bindTools(); renderIndicators();
  renderPatternsPlaceholder($('patternsBox'));
  renderStrategiesPlaceholder($('strategiesBox'));
  $('addInd').onclick = () => {
    state.indicators.push(makeInstance($('addIndType').value));
    saveInstances(state.indicators); renderIndicators(); recompute();
  };
  $('tabRadar').onclick = () => setRightTab('radar');
  $('tabBoleta').onclick = () => setRightTab('boleta');
  ['radarQ', 'radarType', 'radarLiq'].forEach((id) =>
    $(id).addEventListener('input', renderRadarPane));
  const sel = $('liveInterval');
  sel.value = String(state.live.intervalSec);
  sel.onchange = () => {
    state.live.intervalSec = +sel.value; savePrefs(state);
    if (state.live.intervalSec > 0) refreshLive('intervalo'); else scheduleLive();
  };
  $('liveRefresh').onclick = () => { state.live.error = ''; refreshLive('manual'); };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(liveTimer); state.live.nextAt = null; updateStatus(); }
    else if (state.live.intervalSec > 0) {
      if (!state.live.updatedAt || Date.now() - state.live.updatedAt >= state.live.intervalSec * 1000)
        refreshLive('visivel');
      else scheduleLive();
    }
  });
  new ResizeObserver(() => chart.resize()).observe($('chart'));
  setRightTab(state.rightTab);

  try { state.index = await loadIndex(); }
  catch (e) { showMsg(`<div>Índice de papéis não carregou (${escHtml(e.message)}).</div>`); }
  loadRadar().then((data) => { radarData = data; renderRadarPane(); })
    .catch((e) => { $('radarList').innerHTML =
      `<p class="muted">Radar não carregou: ${escHtml(e.message)}</p>`; });
  await selectTicker(state.ticker);

  if ('serviceWorker' in navigator)
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline é bônus */ });
  let installPrompt = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); installPrompt = e; $('installBtn').hidden = false;
  });
  $('installBtn').onclick = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null; $('installBtn').hidden = true;
  };
}
boot();
