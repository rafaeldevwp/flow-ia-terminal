/* Camada de dados: snapshot local + atualização Yahoo (delay ~15 min)
   via cascata de proxies — núcleo adaptado do Gráfico Pro atual
   (prototipo-grafico-pro.html, bloco LIVE-CORE), agora módulo testável.
   Para trocar os proxies públicos por um Worker próprio (Cloudflare),
   preencha LIVE_WORKER_URL: ele recebe ?url=<url do Yahoo codificada>
   e devolve o JSON com CORS liberado; vira a primeira rota. */

export const LIVE_WORKER_URL = '';
export const LIVE_TF_PARAMS = {
  '15m': { interval: '15m', range: '5d' },
  '30m': { interval: '30m', range: '1mo' },
  '60m': { interval: '60m', range: '3mo' },
  '1d': { interval: '1d', range: '2y' },
  '1wk': { interval: '1d', range: '2y' },
};

export function yahooChartUrl(ticker, tf) {
  const p = LIVE_TF_PARAMS[tf] || LIVE_TF_PARAMS['60m'];
  return 'https://query1.finance.yahoo.com/v8/finance/chart/' +
    encodeURIComponent(ticker + '.SA') + '?interval=' + p.interval +
    '&range=' + p.range + '&includePrePost=false';
}

export function liveProxyUrls(inner, workerUrl = LIVE_WORKER_URL) {
  const enc = encodeURIComponent(inner), out = [];
  if (workerUrl) out.push({ name: 'worker', kind: 'yahoo', url: workerUrl + (workerUrl.includes('?') ? '&' : '?') + 'url=' + enc });
  /* Testado em 22/12/2026 com Origin do Pages: corsproxy.link responde
     200 com ACAO:* em ~1s; allorigins instável (timeout/522) fica como
     reserva; codetabs (521) e corsproxy.io (401) foram removidos. */
  out.push({ name: 'corsproxy.link', kind: 'yahoo', url: 'https://corsproxy.link/?' + enc });
  out.push({ name: 'allorigins', kind: 'yahoo', url: 'https://api.allorigins.win/raw?url=' + enc });
  out.push({ name: 'allorigins-get', kind: 'yahoo', url: 'https://api.allorigins.win/get?url=' + enc });
  return out;
}

/* brapi: CORS aberto, mas sem token só libera estes papéis. */
export const BRAPI_FREE = ['PETR4', 'VALE3', 'ITUB4', 'MGLU3'];
export function liveRoutes(ticker, tf, workerUrl = LIVE_WORKER_URL) {
  const routes = liveProxyUrls(yahooChartUrl(ticker, tf), workerUrl);
  if (BRAPI_FREE.includes(ticker)) {
    const p = LIVE_TF_PARAMS[tf] || LIVE_TF_PARAMS['60m'];
    routes.push({ name: 'brapi', kind: 'brapi',
      url: 'https://brapi.dev/api/quote/' + ticker + '?range=' + p.range + '&interval=' + p.interval });
  }
  return routes;
}

const r4 = (v) => Math.round(v * 10000) / 10000;
function cleanBar(t, o, h, l, c, v) {
  if (![t, o, h, l, c].every((x) => x != null && isFinite(x)) || h < l) return null;
  return { t, o: r4(o), h: r4(Math.max(h, o, c)), l: r4(Math.min(l, o, c)),
           c: r4(c), v: isFinite(v) ? v : 0 };
}

export function parseBrapi(json) {
  const r = json && json.results && json.results[0];
  if (!r || !Array.isArray(r.historicalDataPrice)) return null;
  const bars = [], seen = new Set();
  for (const x of r.historicalDataPrice) {
    if (!x || seen.has(x.date)) continue;
    const b = cleanBar(x.date, x.open, x.high, x.low, x.close, x.volume);
    if (b) { seen.add(x.date); bars.push(b); }
  }
  bars.sort((a, b) => a.t - b.t);
  return bars.length ? { bars, symbol: r.symbol || '' } : null;
}

/* Aceita o JSON do Yahoo direto ou embrulhado (allorigins /get). */
export function unwrapYahooJson(json) {
  if (json && typeof json.contents === 'string') {
    try { return JSON.parse(json.contents); } catch { return null; }
  }
  if (json && json.contents && typeof json.contents === 'object') return json.contents;
  return json;
}

export function parseYahooChart(json) {
  const root = unwrapYahooJson(json);
  const res = root && root.chart && root.chart.result && root.chart.result[0];
  if (!res || !Array.isArray(res.timestamp)) return null;
  const q = (res.indicators && res.indicators.quote && res.indicators.quote[0]) || {};
  const bars = [], seen = new Set();
  res.timestamp.forEach((t, i) => {
    if (seen.has(t)) return;
    const b = cleanBar(t, q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i], q.volume?.[i]);
    if (b) { seen.add(t); bars.push(b); }
  });
  bars.sort((a, b) => a.t - b.t);
  return bars.length
    ? { bars, symbol: res.meta?.symbol || '', regularMarketPrice: res.meta?.regularMarketPrice ?? null }
    : null;
}

/* Mescla sem duplicar: candle de mesmo t é atualizado (parcial), novos
   entram ordenados; a vista acompanha se estava no fim. */
export function mergeBars(oldBars, newBars, viewEnd) {
  const map = new Map((oldBars || []).map((b) => [b.t, b]));
  let added = 0, updated = 0, insertedBeforeView = 0;
  const oldLen = (oldBars || []).length;
  const atEnd = viewEnd == null || viewEnd >= oldLen - 0.5;
  for (const b of newBars || []) {
    const prev = map.get(b.t);
    if (prev) {
      if (prev.o !== b.o || prev.h !== b.h || prev.l !== b.l || prev.c !== b.c || prev.v !== b.v) updated++;
      map.set(b.t, b);
    } else {
      added++; map.set(b.t, b);
      const idx = (oldBars || []).findIndex((x) => x.t > b.t);
      if (!atEnd && idx >= 0 && idx < viewEnd) insertedBeforeView++;
    }
  }
  const bars = [...map.values()].sort((a, b) => a.t - b.t);
  let end = viewEnd == null ? bars.length : viewEnd + insertedBeforeView;
  if (atEnd) end = bars.length;
  return { bars, added, updated, viewEnd: Math.max(0, Math.min(bars.length, end)) };
}

export const rowsToBars = (rows) =>
  (rows || []).map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] || 0 }));

/* Semanal derivado do diário (agrupa por semana, fuso -3 aproximado). */
export function toWeekly(rows) {
  const out = []; let cur = null, key = null;
  for (const r of rows || []) {
    const k = Math.floor((r[0] - 3 * 86400) / (7 * 86400));
    if (k !== key) {
      key = k;
      cur = { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] || 0 };
      out.push(cur);
    } else {
      cur.h = Math.max(cur.h, r[2]); cur.l = Math.min(cur.l, r[3]);
      cur.c = r[4]; cur.v += r[5] || 0;
    }
  }
  return out;
}
export const barsToWeekly = (bars) => toWeekly((bars || []).map((b) => [b.t, b.o, b.h, b.l, b.c, b.v]));

/* Contador do candle: segundos até fechar o candle corrente do TF
   (relógio local; 1D fecha à meia-noite, 1S no domingo à meia-noite). */
export function candleCountdown(tf, nowMs = Date.now()) {
  const now = new Date(nowMs);
  let end;
  if (tf === '1d' || tf === '1wk') {
    end = new Date(now); end.setHours(24, 0, 0, 0);
    if (tf === '1wk') end.setDate(end.getDate() + ((7 - end.getDay()) % 7));
  } else {
    const stepMs = { '15m': 900, '30m': 1800, '60m': 3600 }[tf] * 1000 || 3600000;
    end = new Date(Math.ceil(nowMs / stepMs) * stepMs);
    if (end.getTime() === nowMs) end = new Date(nowMs + stepMs);
  }
  const seconds = Math.max(0, Math.round((end.getTime() - nowMs) / 1000));
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  const label = h > 0
    ? h + 'h' + String(m).padStart(2, '0')
    : String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  return { seconds, label };
}

/* Corrida paralela entre rotas: a primeira válida vence e cancela as
   outras (a cascata sequencial travava ~40s com proxy pendurado).
   Um retry paciente após 2,5s. fetchFn injetável para teste. */
export async function fetchLive(ticker, tf, opts = {}) {
  const fetchFn = opts.fetchFn || globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 15000;
  const routes = liveRoutes(ticker, tf, opts.workerUrl ?? LIVE_WORKER_URL);
  if (opts.preferProxy) routes.sort((a, b) => (b.name === opts.preferProxy) - (a.name === opts.preferProxy));

  async function raceOnce() {
    const ctrls = routes.map(() => new AbortController());
    if (opts.onControllers) opts.onControllers(ctrls);
    const errors = [];
    const attempts = routes.map((route, i) => new Promise((resolve, reject) => {
      const killer = setTimeout(() => ctrls[i].abort(), timeoutMs);
      fetchFn(route.url, { signal: ctrls[i].signal, cache: 'no-store' })
        .then(async (r) => {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const parsed = route.kind === 'brapi' ? parseBrapi(await r.json()) : parseYahooChart(await r.json());
          if (!parsed) throw new Error('sem candles');
          if (parsed.symbol && !parsed.symbol.startsWith(ticker))
            throw new Error('símbolo divergente ' + parsed.symbol);
          resolve({ parsed, proxy: route.name });
        })
        .catch((e) => {
          errors.push(route.name + ': ' + (e?.name === 'AbortError' ? 'timeout' : String(e?.message || e)));
          reject(e);
        })
        .finally(() => clearTimeout(killer));
    }));
    try {
      const winner = await Promise.any(attempts);
      ctrls.forEach((c) => c.abort());
      return winner;
    } catch {
      throw new Error(errors.join(' · ') || 'sem rota');
    }
  }
  try { return await raceOnce(); }
  catch (e) {
    if (opts.isCancelled?.()) throw e;
    await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 2500));
    if (opts.isCancelled?.()) throw new Error('cancelado');
    return raceOnce();
  }
}

export async function loadIndex(fetchFn = globalThis.fetch) {
  const r = await fetchFn('data-pro/index.json');
  if (!r.ok) throw new Error('índice HTTP ' + r.status);
  return r.json();
}
export async function loadSnapshot(ticker, fetchFn = globalThis.fetch) {
  const r = await fetchFn('data-pro/' + encodeURIComponent(ticker) + '.json');
  if (!r.ok) throw new Error('sem snapshot (' + r.status + ')');
  return r.json();
}
export async function loadRadar(fetchFn = globalThis.fetch) {
  const r = await fetchFn('data-radar/radar.json');
  if (!r.ok) throw new Error('radar HTTP ' + r.status);
  return r.json();
}
