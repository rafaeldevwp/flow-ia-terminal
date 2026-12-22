/* Estado da tela + persistência local (localStorage).
   Módulos de tela leem/escrevem aqui; nenhum busca rede por conta própria. */

export const TFS = [
  { id: '15m', label: '15m', stepSec: 900 },
  { id: '30m', label: '30m', stepSec: 1800 },
  { id: '60m', label: '60m', stepSec: 3600 },
  { id: '1d', label: '1D', stepSec: 86400 },
  { id: '1wk', label: '1S', stepSec: 604800 },
];
export const tfStep = (tf) => (TFS.find((t) => t.id === tf) || TFS[2]).stepSec;
export const tfLabel = (tf) => (TFS.find((t) => t.id === tf) || {}).label || tf;

const PREFIX = 'flow-ia-terminal:';
export function loadJSON(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
}
export function saveJSON(key, value) {
  try { globalThis.localStorage?.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* aparelho sem storage */ }
}

export function createState() {
  const prefs = loadJSON('prefs', {});
  return {
    ticker: prefs.ticker || 'PETR4',
    tf: TFS.some((t) => t.id === prefs.tf) ? prefs.tf : '60m',
    index: null,          // data-pro/index.json (universo da busca)
    snapshot: null,       // arquivo do papel aberto
    generatedAt: null,
    bars: [],
    view: { end: 0, count: 120 },
    cross: -1,
    tool: 'cursor',
    drawings: [],
    selectedDrawingId: null,
    indicators: null,     // instâncias (indicators.js); main inicializa
    rightTab: prefs.rightTab === 'boleta' ? 'boleta' : 'radar',
    live: {
      mode: 'snapshot',   // 'snapshot' | 'live'
      proxy: '', error: '', updatedAt: null, nextAt: null,
      inFlight: false, key: '',
      intervalSec: [0, 30, 60, 300].includes(prefs.intervalSec) ? prefs.intervalSec : 60,
    },
    liveCache: {},        // 'TICKER|tf' -> bars mesclados nesta sessão
    recents: Array.isArray(prefs.recents) ? prefs.recents.slice(0, 8) : [],
  };
}

export function savePrefs(state) {
  saveJSON('prefs', {
    ticker: state.ticker, tf: state.tf, rightTab: state.rightTab,
    intervalSec: state.live.intervalSec, recents: state.recents,
  });
}

export const fmtPrice = (v) =>
  v == null || !isFinite(v) ? '—' : Number(v).toFixed(2).replace('.', ',');
export const fmtPct = (v) =>
  v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '') + Number(v).toFixed(2).replace('.', ',') + '%';
export function fmtDateTime(sec) {
  if (!sec) return '—';
  return new Date(sec * 1000).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
}
export function fmtClock(ms) {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0')).join(':');
}
export const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
