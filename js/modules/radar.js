/* Radar embutido: núcleo adaptado de js/radar-core.js do Laboratório
   (mesma regra de score/filtro) em ES module + render da lista.
   É triagem/ranking do snapshot — não é recomendação. */
import { escHtml, fmtPct, fmtPrice } from './state.js';

export const WEIGHT_DEFS = [
  ['trend', 'Tendência', 25], ['momentum', 'Momentum', 20],
  ['volume', 'Volume', 15], ['breakout', 'Rompimento', 15],
  ['flow', 'Flow.IA', 15], ['liquidity', 'Liquidez', 10],
];
export const defaultWeights = () =>
  Object.fromEntries(WEIGHT_DEFS.map(([k, , w]) => [k, w]));

/* Score 0-100: média ponderada dos componentes gravados no snapshot. */
export function scoreOf(row, weights = defaultWeights()) {
  const c = row?.metrics?.components;
  if (!c) return null;
  let s = 0, tot = 0;
  for (const [k] of WEIGHT_DEFS) {
    const peso = +weights[k] || 0;
    s += (c[k] || 0) * peso; tot += peso;
  }
  return tot ? s / tot : 0;
}

export function typeLabel(row) {
  const map = { stock: 'Ação', unit: 'Unit', fii: 'FII', etf: 'ETF', bdr: 'BDR',
    'fi-agro': 'FI-Agro', 'fi-infra': 'FI-Infra', fip: 'FIP', fidc: 'FIDC', fund: 'Fundo' };
  return map[row.subType || row.type] || row.type || '—';
}
export function fmtMoney(v) {
  if (v == null) return '—';
  if (v >= 1e9) return 'R$ ' + (v / 1e9).toFixed(1).replace('.', ',') + ' bi';
  if (v >= 1e6) return 'R$ ' + (v / 1e6).toFixed(1).replace('.', ',') + ' mi';
  if (v >= 1e3) return 'R$ ' + (v / 1e3).toFixed(0) + ' mil';
  return 'R$ ' + v.toFixed(0);
}

/* opts: {q, type, sector, liq (R$/dia mín.), maxPrice, weights, limit}.
   Só linhas com métricas e sem anomalia; ordena por score desc. */
export function filterRows(data, opts = {}) {
  const q = String(opts.q || '').trim().toLowerCase();
  const liq = +opts.liq || 0;
  const maxP = +opts.maxPrice || Infinity;
  const weights = opts.weights || defaultWeights();
  const rows = (data?.rows || []).filter((r) => {
    if (!r.metrics || r.metrics.anomaly) return false;
    if (q && !(r.ticker.toLowerCase().includes(q) ||
        (r.name || '').toLowerCase().includes(q))) return false;
    if (opts.type && (r.subType || r.type) !== opts.type) return false;
    if (opts.sector && r.sector !== opts.sector) return false;
    if ((r.metrics.finVol20 || 0) < liq) return false;
    if (r.metrics.price > maxP) return false;
    return true;
  });
  rows.forEach((r) => { r._score = scoreOf(r, weights); });
  rows.sort((a, b) => (b._score ?? -1) - (a._score ?? -1));
  return opts.limit ? rows.slice(0, opts.limit) : rows;
}

export function groupBySector(rows) {
  const bySec = {};
  for (const r of rows || []) (bySec[r.sector || 'Sem setor na fonte'] ??= []).push(r);
  return Object.keys(bySec)
    .sort((a, b) => ((bySec[b][0]?._score) || 0) - ((bySec[a][0]?._score) || 0))
    .map((sector) => ({ sector, rows: bySec[sector] }));
}

/* Render da lista (DOM). onSelect(ticker) abre o papel no gráfico. */
export function renderRadar(container, data, opts, onSelect) {
  const rows = filterRows(data, { ...opts, limit: opts.limit || 60 });
  if (!rows.length) {
    container.innerHTML = '<p class="muted">Nenhum papel no filtro do snapshot do Radar.</p>';
    return rows;
  }
  container.innerHTML = rows.map((r) => {
    const m = r.metrics;
    const chgCls = (m.changePct ?? 0) >= 0 ? 'up' : 'down';
    return `<button type="button" class="radar-row" data-ticker="${escHtml(r.ticker)}">
      <span class="radar-main"><strong>${escHtml(r.ticker)}</strong>
        <small>${escHtml(typeLabel(r))} · ${escHtml(r.sector || '')}</small>
        ${m.pattern ? `<small class="radar-pattern">${escHtml(m.pattern)}</small>` : ''}</span>
      <span class="radar-side"><span class="radar-score">${r._score == null ? '—' : r._score.toFixed(0)}</span>
        <small>R$ ${fmtPrice(m.price)} · <span class="${chgCls}">${fmtPct(m.changePct)}</span></small>
        <small>vol ${fmtMoney(m.finVol20)}/dia</small></span>
    </button>`;
  }).join('');
  container.querySelectorAll('.radar-row').forEach((el) =>
    el.addEventListener('click', () => onSelect(el.dataset.ticker)));
  return rows;
}
