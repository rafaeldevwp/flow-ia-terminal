/* Indicadores básicos configuráveis: cálculo puro (testável) + registro
   de tipos. Não decide compra/venda — só calcula e descreve linhas. */
import { loadJSON, saveJSON } from './state.js';

export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (!values.length || period < 1) return out;
  const k = 2 / (period + 1);
  let prev = values[0];
  out[0] = period <= 1 ? prev : null;
  for (let i = 1; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = i >= period - 1 ? prev : null;
  }
  return out;
}

export function bollinger(values, period = 20, mult = 2) {
  const mid = sma(values, period);
  const upper = new Array(values.length).fill(null);
  const lower = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (values[j] - mid[i]) ** 2;
    const sd = Math.sqrt(sq / period);
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
  }
  return { mid, upper, lower };
}

/* VWAP da sessão (dia) corrente para intraday; no diário/semanal,
   VWAP acumulado da janela visível de dados. */
export function vwap(bars, tf) {
  const out = new Array(bars.length).fill(null);
  let pv = 0, vol = 0, day = null;
  bars.forEach((b, i) => {
    const d = new Date((b.t - 3 * 3600) * 1000).toISOString().slice(0, 10);
    if (tf !== '1d' && tf !== '1wk' && d !== day) { pv = 0; vol = 0; day = d; }
    const tp = (b.h + b.l + b.c) / 3;
    pv += tp * (b.v || 0); vol += b.v || 0;
    out[i] = vol > 0 ? pv / vol : null;
  });
  return out;
}

export function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(values, fast = 12, slow = 26, signal = 9) {
  const ef = ema(values, fast), es = ema(values, slow);
  const line = values.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const first = line.findIndex((v) => v != null);
  const sig = new Array(values.length).fill(null);
  const hist = new Array(values.length).fill(null);
  if (first >= 0) {
    const tail = ema(line.slice(first).map((v) => v ?? 0), signal);
    tail.forEach((v, j) => { if (v != null) sig[first + j] = v; });
    for (let i = 0; i < values.length; i++)
      if (line[i] != null && sig[i] != null) hist[i] = line[i] - sig[i];
  }
  return { line, signal: sig, hist };
}

const closes = (bars) => bars.map((b) => b.c);

/* panel: 'price' (sobre o gráfico) ou nome do painel inferior. */
export const IND_TYPES = {
  ema: { label: 'EMA', panel: 'price', defaults: { period: 9, color: '#f5c542' },
    fields: [{ key: 'period', label: 'Período', min: 2, max: 400 }],
    calc: (bars, p) => ({ lines: [{ key: 'ema', values: ema(closes(bars), p.period) }] }) },
  sma: { label: 'SMA', panel: 'price', defaults: { period: 20, color: '#4da3ff' },
    fields: [{ key: 'period', label: 'Período', min: 2, max: 400 }],
    calc: (bars, p) => ({ lines: [{ key: 'sma', values: sma(closes(bars), p.period) }] }) },
  bollinger: { label: 'Bollinger', panel: 'price', defaults: { period: 20, mult: 2, color: '#b388ff' },
    fields: [{ key: 'period', label: 'Período', min: 2, max: 200 },
             { key: 'mult', label: 'Desvios', min: 0.5, max: 4, step: 0.5 }],
    calc: (bars, p) => { const b = bollinger(closes(bars), p.period, p.mult);
      return { lines: [{ key: 'upper', values: b.upper }, { key: 'mid', values: b.mid }, { key: 'lower', values: b.lower }] }; } },
  vwap: { label: 'VWAP', panel: 'price', defaults: { color: '#ff8a65' }, fields: [],
    calc: (bars, p, tf) => ({ lines: [{ key: 'vwap', values: vwap(bars, tf) }] }) },
  vol: { label: 'Volume', panel: 'vol', defaults: { period: 20, color: '#8a94a6' },
    fields: [{ key: 'period', label: 'Média', min: 2, max: 200 }],
    calc: (bars, p) => ({ bars: bars.map((b) => b.v || 0),
      lines: [{ key: 'ma', values: sma(bars.map((b) => b.v || 0), p.period) }] }) },
  rsi: { label: 'RSI', panel: 'rsi', defaults: { period: 14, color: '#26c6da' },
    fields: [{ key: 'period', label: 'Período', min: 2, max: 100 }],
    calc: (bars, p) => ({ lines: [{ key: 'rsi', values: rsi(closes(bars), p.period) }], guides: [30, 70] }) },
  macd: { label: 'MACD', panel: 'macd', defaults: { fast: 12, slow: 26, signal: 9, color: '#4da3ff' },
    fields: [{ key: 'fast', label: 'Rápida', min: 2, max: 100 },
             { key: 'slow', label: 'Lenta', min: 3, max: 200 },
             { key: 'signal', label: 'Sinal', min: 2, max: 100 }],
    calc: (bars, p) => { const m = macd(closes(bars), p.fast, p.slow, p.signal);
      return { hist: m.hist, lines: [{ key: 'macd', values: m.line },
        { key: 'signal', values: m.signal, color: '#ff5c7a' }] }; } },
};

let uidSeq = 0;
export function makeInstance(type, params = {}) {
  const def = IND_TYPES[type];
  if (!def) throw new Error('indicador desconhecido: ' + type);
  return { uid: 'ind' + (++uidSeq) + Date.now().toString(36), type,
           params: { ...def.defaults, ...params }, visible: true };
}
export function instanceLabel(inst) {
  const def = IND_TYPES[inst.type];
  const nums = def.fields.map((f) => inst.params[f.key]).join('/');
  return def.label + (nums ? ' ' + nums : '');
}
export function defaultInstances() {
  return [makeInstance('ema', { period: 9, color: '#f5c542' }),
          makeInstance('ema', { period: 21, color: '#4da3ff' }),
          makeInstance('ema', { period: 80, color: '#ff5c7a' }),
          makeInstance('vol'), makeInstance('rsi')];
}
export function loadInstances() {
  const saved = loadJSON('indicadores', null);
  if (Array.isArray(saved) && saved.length)
    return saved.filter((i) => IND_TYPES[i.type])
      .map((i) => ({ ...i, params: { ...IND_TYPES[i.type].defaults, ...i.params } }));
  return defaultInstances();
}
export const saveInstances = (list) => saveJSON('indicadores', list);

/* Calcula todas as instâncias visíveis: Map uid -> resultado do calc. */
export function computeAll(instances, bars, tf) {
  const out = new Map();
  for (const inst of instances || []) {
    if (!inst.visible) continue;
    try { out.set(inst.uid, IND_TYPES[inst.type].calc(bars, inst.params, tf)); }
    catch { out.set(inst.uid, { lines: [] }); }
  }
  return out;
}
