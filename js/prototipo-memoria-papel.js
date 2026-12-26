/* Memória do Papel — protótipo. Motor de análogos por papel/TF.
   Regra congelada v1: vetor de estado no fecho, k=30 vizinhos do passado
   do próprio papel, purga/embargo de 20 candles (desfecho completo conhecido),
   vizinhos selecionados sem sobreposição de 10 candles entre si.
   Não prevê: mostra a distribuição do que aconteceu depois de situações
   parecidas. Sem leitura quando amostra/semelhança são insuficientes. */
const MemoriaPapelCore = (() => {
  'use strict';
  const RULE = {
    version: 'memoria-papel-1',
    k: 30, embargo: 20, neighborGap: 10, warmup: 100,
    horizons: [5, 10, 20], minNeighbors: 15, minCandidates: 60,
    maxMeanDist: 4.2,
    features: [
      ['ret5Atr', 1.0], ['ret10Atr', 1.0], ['ret20Atr', 0.8],
      ['posRange60', 1.2], ['distEma21Atr', 1.0], ['distEma80Atr', 0.8],
      ['slopeEma21Atr', 0.8], ['rsiCent', 0.7], ['atrRel', 0.6],
      ['volRelLog', 0.5], ['structure', 1.0],
      ['distSupAtr', 0.7], ['distResAtr', 0.7]
    ],
    strategy: { probMin: 0.65, horizon: 10, minNeighbors: 20,
      stopAtr: 1.5, targetR: 2, timeStop: 20, costSide: 0.0011 },
    universe: ['PETR4','VALE3','ITUB4','BBDC4','ABEV3','B3SA3','WEGE3',
      'RENT3','SUZB3','BBAS3','ITSA4','RADL3','LREN3','ASAI3','UGPA3',
      'VBBR3','RAIL3','BEEF3','GGBR4','CSAN3']
  };
  function hashRule() {
    const s = JSON.stringify(RULE); let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  const RULE_HASH = hashRule();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const median = a => { if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const quantile = (a, q) => { if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y);
    return s[clamp(Math.floor(q * s.length), 0, s.length - 1)]; };

  function parseNumBR(v) {
    if (typeof v === 'number') return v;
    let s = String(v == null ? '' : v).trim().replace(/\s/g, '');
    if (!s) return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function cleanBars(bars) {
    return (bars || []).filter(b => b && isFinite(b.t) &&
      [b.o, b.h, b.l, b.c].every(v => typeof v === 'number' &&
        isFinite(v) && v > 0) && b.h >= b.l)
      .map(b => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c,
        v: typeof b.v === 'number' && isFinite(b.v) && b.v >= 0 ? b.v : 0 }))
      .sort((a, b) => a.t - b.t);
  }
  function barsFromYahoo(json) {
    const r = json && json.chart && json.chart.result &&
      json.chart.result[0];
    if (!r || !r.timestamp || !r.indicators || !r.indicators.quote ||
        !r.indicators.quote[0]) return [];
    const q = r.indicators.quote[0], out = [];
    for (let i = 0; i < r.timestamp.length; i++) {
      out.push({ t: r.timestamp[i] * 1000, o: q.open[i], h: q.high[i],
        l: q.low[i], c: q.close[i], v: q.volume ? q.volume[i] : 0 });
    }
    return cleanBars(out);
  }
  function emaSeries(vals, period) {
    const k = 2 / (period + 1), out = new Array(vals.length).fill(null);
    let prev = null;
    for (let i = 0; i < vals.length; i++) {
      prev = prev == null ? vals[i] : vals[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }
  function atrSeries(bars, period = 14) {
    const out = new Array(bars.length).fill(null); let prev = null;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i], pc = i ? bars[i - 1].c : b.c;
      const tr = Math.max(b.h - b.l, Math.abs(b.h - pc),
        Math.abs(b.l - pc));
      prev = prev == null ? tr : (prev * (period - 1) + tr) / period;
      out[i] = prev;
    }
    return out;
  }
  function rsiSeries(closes, period = 14) {
    const out = new Array(closes.length).fill(50);
    let gain = 0, loss = 0;
    for (let i = 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      if (i <= period) { gain += Math.max(d, 0) / period;
        loss += Math.max(-d, 0) / period; }
      else { gain = (gain * (period - 1) + Math.max(d, 0)) / period;
        loss = (loss * (period - 1) + Math.max(-d, 0)) / period; }
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
    return out;
  }
  /* pivôs k=2 conhecidos 2 candles depois */
  function pivots(bars, k = 2) {
    const highs = [], lows = [];
    for (let i = k; i < bars.length - k; i++) {
      let isH = true, isL = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (bars[j].h >= bars[i].h) isH = false;
        if (bars[j].l <= bars[i].l) isL = false;
      }
      if (isH) highs.push({ i, known: i + k, price: bars[i].h });
      if (isL) lows.push({ i, known: i + k, price: bars[i].l });
    }
    return { highs, lows };
  }

  /* Vetores de estado de toda a série (só passado em cada índice). */
  function featureVectors(bars) {
    const n = bars.length, closes = bars.map(b => b.c);
    const ema21 = emaSeries(closes, 21), ema80 = emaSeries(closes, 80);
    const atr = atrSeries(bars), rsi = rsiSeries(closes);
    const piv = pivots(bars, 2);
    const out = new Array(n).fill(null);
    for (let i = RULE.warmup; i < n; i++) {
      const b = bars[i], a = atr[i];
      if (!a || a <= 0) continue;
      let mn = Infinity, mx = -Infinity;
      for (let j = i - 59; j <= i; j++) {
        mn = Math.min(mn, bars[j].l); mx = Math.max(mx, bars[j].h);
      }
      const atrPcts = [];
      for (let j = Math.max(0, i - 59); j <= i; j++)
        if (atr[j]) atrPcts.push(atr[j] / bars[j].c);
      const vols = [];
      for (let j = Math.max(0, i - 19); j <= i; j++) vols.push(bars[j].v);
      const medVol = median(vols) || 0;
      const lastKnown = arr => { let lo = 0, hi = arr.length;
        while (lo < hi) { const mid = (lo + hi) >> 1;
          if (arr[mid].known <= i) lo = mid + 1; else hi = mid; }
        return lo; };
      const kh = piv.highs.slice(Math.max(0, lastKnown(piv.highs) - 2),
        lastKnown(piv.highs));
      const kl = piv.lows.slice(Math.max(0, lastKnown(piv.lows) - 2),
        lastKnown(piv.lows));
      let structure = 0;
      if (kh.length === 2) structure += Math.sign(kh[1].price - kh[0].price);
      if (kl.length === 2) structure += Math.sign(kl[1].price - kl[0].price);
      structure /= 2;
      let sup = -Infinity, res = Infinity;
      for (let x = lastKnown(piv.lows) - 1; x >= 0; x--) {
        const p = piv.lows[x]; if (p.i < i - 120) break;
        if (p.price < b.c) sup = Math.max(sup, p.price);
      }
      if (!isFinite(sup)) sup = mn;
      for (let x = lastKnown(piv.highs) - 1; x >= 0; x--) {
        const p = piv.highs[x]; if (p.i < i - 120) break;
        if (p.price > b.c) res = Math.min(res, p.price);
      }
      if (!isFinite(res)) res = mx;
      const f = {
        ret5Atr: clamp((b.c - closes[i - 5]) / a, -4, 4),
        ret10Atr: clamp((b.c - closes[i - 10]) / a, -5, 5),
        ret20Atr: clamp((b.c - closes[i - 20]) / a, -6, 6),
        posRange60: mx > mn ? ((b.c - mn) / (mx - mn)) * 2 - 1 : 0,
        distEma21Atr: clamp((b.c - ema21[i]) / a, -4, 4),
        distEma80Atr: clamp((b.c - ema80[i]) / a, -6, 6),
        slopeEma21Atr: clamp((ema21[i] - ema21[i - 5]) / a, -2, 2),
        rsiCent: clamp((rsi[i] - 50) / 25, -2, 2),
        atrRel: clamp((a / b.c) / (median(atrPcts) || a / b.c) - 1, -1, 2),
        volRelLog: medVol > 0 ? clamp(Math.log((b.v + 1) / (medVol + 1)),
          -2, 2) : 0,
        structure,
        distSupAtr: clamp((b.c - sup) / a, 0, 4),
        distResAtr: clamp((res - b.c) / a, 0, 4)
      };
      out[i] = RULE.features.map(([name, w]) => f[name] * w);
      out[i]._raw = f;
    }
    return { vectors: out, atr, ema21, ema80, rsi };
  }
  function dist(va, vb) {
    let s = 0;
    for (let i = 0; i < va.length; i++) { const d = va[i] - vb[i]; s += d * d; }
    return Math.sqrt(s);
  }

  /* Leitura no índice i: vizinhos só do passado, desfecho completo
     conhecido (j + embargo <= i), sem sobreposição entre vizinhos. */
  function readingAt(bars, feat, i, opts = {}) {
    const k = opts.k || RULE.k;
    const vectors = feat.vectors, atr = feat.atr;
    if (i < RULE.warmup || !vectors[i])
      return { ok: false, reason: 'histórico insuficiente para o scan',
        neighbors: [], candidates: 0 };
    const lastCand = i - RULE.embargo;
    const cand = [];
    for (let j = RULE.warmup; j <= lastCand; j++) {
      if (!vectors[j]) continue;
      cand.push({ j, d: dist(vectors[i], vectors[j]) });
    }
    if (cand.length < RULE.minCandidates)
      return { ok: false, reason: 'amostra histórica pequena (' +
        cand.length + ' candidatos)', neighbors: [],
        candidates: cand.length };
    cand.sort((a, b) => a.d - b.d);
    const neighbors = [];
    for (const c of cand) {
      if (neighbors.some(m => Math.abs(m.j - c.j) < RULE.neighborGap))
        continue;
      neighbors.push(c);
      if (neighbors.length >= k) break;
    }
    const meanDist = neighbors.reduce((s, m) => s + m.d, 0) /
      Math.max(1, neighbors.length);
    if (neighbors.length < RULE.minNeighbors || meanDist > RULE.maxMeanDist)
      return { ok: false, reason: 'sem leitura: situações parecidas ' +
        'insuficientes (vizinhos ' + neighbors.length +
        ', distância média ' + meanDist.toFixed(2) + ')',
        neighbors, candidates: cand.length, meanDist };
    const horizons = {};
    for (const h of RULE.horizons) {
      const rets = [], mfes = [], maes = []; let up = 0;
      for (const m of neighbors) {
        const j = m.j, base = bars[j].c;
        const ret = bars[j + h].c / base - 1;
        rets.push(ret); if (ret > 0) up++;
        let hi = -Infinity, lo = Infinity;
        for (let x = j + 1; x <= j + h; x++) {
          hi = Math.max(hi, bars[x].h); lo = Math.min(lo, bars[x].l);
        }
        mfes.push((hi - base) / (atr[j] || base * 0.01));
        maes.push((lo - base) / (atr[j] || base * 0.01));
      }
      horizons[h] = { probUp: up / neighbors.length, up,
        n: neighbors.length, medianRet: median(rets),
        q25Ret: quantile(rets, 0.25), q75Ret: quantile(rets, 0.75),
        medianMfeAtr: median(mfes), medianMaeAtr: median(maes) };
    }
    const trajectories = neighbors.map(m => {
      const base = bars[m.j].c, pts = [0];
      for (let x = 1; x <= 20; x++) pts.push(bars[m.j + x].c / base - 1);
      return { j: m.j, t: bars[m.j].t, d: m.d, pts,
        ret10: bars[m.j + 10].c / base - 1 };
    });
    return { ok: true, i, t: bars[i].t, close: bars[i].c,
      candidates: cand.length, neighbors, meanDist,
      quality: 1 / (1 + meanDist), horizons, trajectories,
      state: vectors[i]._raw };
  }

  /* Personalidade: pernas por pivôs k=5, correções, rompimento. */
  function personality(bars, feat) {
    const atr = feat.atr, piv = pivots(bars, 5);
    const pts = [...piv.highs.map(p => ({ ...p, kind: 'H' })),
      ...piv.lows.map(p => ({ ...p, kind: 'L' }))]
      .sort((a, b) => a.i - b.i);
    const legs = [];
    for (let x = 1; x < pts.length; x++) {
      const a = pts[x - 1], b = pts[x];
      if (a.kind === b.kind) continue;
      const sizeAtr = Math.abs(b.price - a.price) / (atr[b.i] || 1);
      legs.push({ dir: b.price > a.price ? 1 : -1, sizeAtr,
        bars: b.i - a.i, pct: Math.abs(b.price / a.price - 1) });
    }
    const ups = legs.filter(l => l.dir > 0), downs = legs.filter(l => l.dir < 0);
    let breakN = 0, breakFollow = 0, rejN = 0, rejBack = 0;
    for (let i = 20; i < bars.length - 10; i++) {
      let mx = -Infinity;
      for (let j = i - 20; j < i; j++) mx = Math.max(mx, bars[j].h);
      if (bars[i].c > mx && bars[i - 1].c <= mx) {
        breakN++; if (bars[i + 10].c > bars[i].c) breakFollow++;
      }
      if (bars[i].h > mx && bars[i].c < mx) {
        rejN++; if (bars[i + 10].c < bars[i].c) rejBack++;
      }
    }
    const med = (arr, f) => arr.length ? median(arr.map(f)) : null;
    return { legs: legs.length,
      upLegAtr: med(ups, l => l.sizeAtr), downLegAtr: med(downs, l => l.sizeAtr),
      upLegBars: med(ups, l => l.bars), downLegBars: med(downs, l => l.bars),
      upLegPct: med(ups, l => l.pct), downLegPct: med(downs, l => l.pct),
      breakN, breakFollowPct: breakN ? breakFollow / breakN : null,
      rejN, rejBackPct: rejN ? rejBack / rejN : null };
  }

  /* Probabilidade de alta no horizonte, mesmo critério de vizinhos
     da leitura completa, sem montar trajetórias. */
  function probUpAt(bars, feat, i, horizon) {
    const vectors = feat.vectors;
    if (i < RULE.warmup || !vectors[i]) return null;
    const lastCand = i - RULE.embargo;
    if (lastCand - RULE.warmup + 1 < RULE.minCandidates) return null;
    const cand = [];
    for (let j = RULE.warmup; j <= lastCand; j++) {
      if (!vectors[j]) continue;
      cand.push({ j, d: dist(vectors[i], vectors[j]) });
    }
    if (cand.length < RULE.minCandidates) return null;
    cand.sort((a, b) => a.d - b.d);
    const neighbors = [];
    for (const c of cand) {
      if (neighbors.some(m => Math.abs(m.j - c.j) < RULE.neighborGap))
        continue;
      neighbors.push(c);
      if (neighbors.length >= RULE.k) break;
    }
    if (neighbors.length < RULE.strategy.minNeighbors) return null;
    const meanDist = neighbors.reduce((s2, m) => s2 + m.d, 0) /
      neighbors.length;
    if (meanDist > RULE.maxMeanDist) return null;
    let up = 0;
    for (const m of neighbors)
      if (bars[m.j + horizon].c > bars[m.j].c) up++;
    return up / neighbors.length;
  }

  /* Estratégia congelada sobre leituras pré-calculadas por índice. */
  function runStrategy(bars, feat, opts = {}) {
    const probs = opts.probs || null;
    const probMin = opts.probMin != null ? opts.probMin
      : RULE.strategy.probMin;
    const costSide = opts.costSide != null ? opts.costSide
      : RULE.strategy.costSide;
    const trades = []; let pos = null, signals = 0, readings = 0;
    const probCache = new Map();
    const probAt = i => probs ? probs[i] : (() => {
      if (!probCache.has(i))
        probCache.set(i, probUpAt(bars, feat, i, 10));
      return probCache.get(i);
    })();
    for (let i = RULE.warmup; i < bars.length - 1; i++) {
      if (pos) {
        const b = bars[i];
        let exit = null, reason = null;
        if (b.o <= pos.stop) { exit = b.o; reason = 'gap-stop'; }
        else if (b.o >= pos.target) { exit = b.o; reason = 'gap-alvo'; }
        else if (b.l <= pos.stop && b.h >= pos.target) {
          exit = pos.stop; reason = 'stop (ambíguo)'; }
        else if (b.l <= pos.stop) { exit = pos.stop; reason = 'stop'; }
        else if (b.h >= pos.target) { exit = pos.target; reason = 'alvo'; }
        else if (i - pos.entryIdx >= RULE.strategy.timeStop) {
          exit = b.c; reason = 'tempo'; }
        if (exit != null) {
          const risk = pos.entry - pos.stop;
          const grossR = (exit - pos.entry) / risk;
          const costR = costSide * (pos.entry + exit) / risk;
          trades.push({ ...pos, exitIdx: i, exitT: b.t, exit,
            reason, grossR, netR: grossR - costR, costR,
            barsHeld: i - pos.entryIdx });
          pos = null;
        }
        continue;
      }
      const p = probAt(i);
      if (p == null) continue;
      readings++;
      if (p < probMin) continue;
      signals++;
      const entryIdx = i + 1, entry = bars[entryIdx].o;
      const stop = entry - RULE.strategy.stopAtr * feat.atr[i];
      if (!(entry > stop) || (entry - stop) / entry < 0.002) continue;
      pos = { signalIdx: i, signalT: bars[i].t, prob: p,
        entryIdx, entryT: bars[entryIdx].t, entry, stop,
        target: entry + RULE.strategy.targetR * (entry - stop) };
    }
    return { trades, signals, readings, open: pos };
  }
  function tradeMetrics(trades) {
    if (!trades.length) return { n: 0 };
    const net = trades.map(t => t.netR), gross = trades.map(t => t.grossR);
    const wins = net.filter(v => v > 0), losses = net.filter(v => v <= 0);
    let cum = 0, peak = 0, dd = 0;
    for (const v of net) { cum += v; peak = Math.max(peak, cum);
      dd = Math.min(dd, cum - peak); }
    const sorted = [...net].sort((a, b) => b - a);
    const total = net.reduce((s, v) => s + v, 0);
    return { n: trades.length, winRate: wins.length / trades.length,
      payoff: losses.length && wins.length
        ? (wins.reduce((s, v) => s + v, 0) / wins.length) /
          Math.abs(losses.reduce((s, v) => s + v, 0) / losses.length)
        : null,
      expGross: gross.reduce((s, v) => s + v, 0) / trades.length,
      expNet: total / trades.length, netR: total,
      pf: losses.length ? wins.reduce((s, v) => s + v, 0) /
        Math.abs(losses.reduce((s, v) => s + v, 0)) : null,
      dd, top3Share: total > 0
        ? sorted.slice(0, 3).reduce((s, v) => s + v, 0) / total : null };
  }

  return { RULE, RULE_HASH, parseNumBR, cleanBars, barsFromYahoo,
    featureVectors, readingAt, probUpAt, personality, runStrategy, tradeMetrics,
    median, quantile, _ema: emaSeries, _atr: atrSeries, _rsi: rsiSeries };
})();
globalThis.MemoriaPapelCore = MemoriaPapelCore;

/* ---------------- UI do protótipo ---------------- */
if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const LS = 'proto-memoria-papel:';
  const WORKER = 'https://flow-ia-dados.rafadibike.workers.dev';
  /* selo preenchido após os backtests (valores reais, ver relatório) */
  const SEAL = window.MEMORIA_SEAL || null;
  let bars = [], feat = null, reading = null, cursor = null,
    ticker = 'PETR4', tf = '1d', route = '—', selectedExample = null;
  const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d,
      maximumFractionDigits: d });
  const pct = (v, d = 1) => v == null || !isFinite(v) ? '—'
    : (v > 0 ? '+' : '') + fmt(v * 100, d) + '%';
  const esc = s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dateBR = t => new Date(t).toLocaleDateString('pt-BR',
    { timeZone: 'America/Sao_Paulo' });

  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(LS + 'theme', t); } catch (e) {}
    if (reading) drawCone();
  }
  async function fetchBars() {
    const range = tf === '60m' ? '2y' : tf === '1wk' ? '10y' : '5y';
    const inner = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
      ticker + '.SA?interval=' + tf + '&range=' + range +
      '&includePrePost=false';
    const routes = [
      { name: 'proxy próprio', url: WORKER + '/?url=' +
        encodeURIComponent(inner) },
      { name: 'corsproxy', url: 'https://corsproxy.link/?' +
        encodeURIComponent(inner) },
      { name: 'allorigins', url: 'https://api.allorigins.win/raw?url=' +
        encodeURIComponent(inner) }];
    let lastErr = null;
    for (const r of routes) {
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 20000);
        const resp = await fetch(r.url, { signal: ctl.signal });
        clearTimeout(to);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const b = MemoriaPapelCore.barsFromYahoo(await resp.json());
        if (b.length < 130) throw new Error('histórico curto (' +
          b.length + ' candles)');
        route = r.name;
        return b;
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('sem dados');
  }
  /* só candle fechado: descarta o último se ainda está formando */
  function closedOnly(b) {
    if (!b.length) return b;
    const span = tf === '60m' ? 3600e3 : tf === '1wk' ? 7 * 86400e3
      : 86400e3;
    const last = b[b.length - 1];
    return Date.now() < last.t + span ? b.slice(0, -1) : b;
  }
  async function scan() {
    $('mpStatus').textContent = 'Varrendo o passado de ' + ticker +
      ' (' + tf + ')…';
    $('mpError').textContent = '';
    try {
      bars = closedOnly(await fetchBars());
      feat = MemoriaPapelCore.featureVectors(bars);
      cursor = bars.length - 1;
      const slider = $('mpCursor');
      slider.min = MemoriaPapelCore.RULE.warmup + 30;
      slider.max = cursor; slider.value = cursor;
      try { localStorage.setItem(LS + 'state',
        JSON.stringify({ ticker, tf })); } catch (e) {}
      render();
    } catch (e) {
      $('mpStatus').textContent = '';
      $('mpError').innerHTML = 'Não carregou ' + esc(ticker) + ': ' +
        esc(e.message || e) + ' <button type="button" id="mpRetry" ' +
        'class="mp-btn small">Tentar de novo</button>';
      const rb = $('mpRetry'); if (rb) rb.onclick = scan;
    }
  }
  function currentK() {
    const v = MemoriaPapelCore.parseNumBR($('mpK').value);
    return isFinite(v) ? Math.round(v) : NaN;
  }
  function render() {
    if (!bars.length) return;
    const k = currentK();
    reading = MemoriaPapelCore.readingAt(bars, feat, cursor, { k });
    const pers = MemoriaPapelCore.personality(
      bars.slice(0, cursor + 1),
      MemoriaPapelCore.featureVectors(bars.slice(0, cursor + 1)));
    const replay = cursor < bars.length - 1;
    $('mpStatus').innerHTML = 'Fonte Yahoo via ' + esc(route) +
      ' · delay ~15 min · ' + bars.length + ' candles fechados · leitura em <b>' +
      dateBR(bars[cursor].t) + '</b>' + (replay
        ? ' · <b>replay: scan só até o cursor</b>' : '') +
      ' · regra <code>' + MemoriaPapelCore.RULE_HASH + '</code>';
    $('mpCursorLabel').textContent = 'Cursor (replay): ' +
      dateBR(bars[cursor].t) + ' · fecho R$ ' + fmt(bars[cursor].c);
    if (!reading.ok) {
      $('mpReading').innerHTML = '<p class="mp-noread">Sem leitura — ' +
        esc(reading.reason) + '. O indicador prefere calar a inventar.</p>';
      $('mpExamples').innerHTML = '';
      drawCone();
    } else {
      const h = reading.horizons;
      const row = x => '<tr><td>' + x + ' candles</td><td><b>' +
        fmt(h[x].probUp * 100, 0) + '%</b> subiu (' + h[x].up + '/' +
        h[x].n + ')</td><td>' + pct(h[x].medianRet) + '</td><td>' +
        pct(h[x].q25Ret) + ' a ' + pct(h[x].q75Ret) + '</td><td>+' +
        fmt(h[x].medianMfeAtr, 1) + ' ATR</td><td>' +
        fmt(h[x].medianMaeAtr, 1) + ' ATR</td></tr>';
      $('mpReading').innerHTML =
        '<p class="mp-big">Situações parecidas no passado de <b>' +
        esc(ticker) + '</b>: em 10 candles, <b>' +
        fmt(h[10].probUp * 100, 0) + '%</b> das vezes o preço estava ' +
        'acima (mediana ' + pct(h[10].medianRet) + ').</p>' +
        '<p class="mp-mut">' + reading.neighbors.length +
        ' análogos de ' + reading.candidates + ' candidatos · distância ' +
        'média ' + fmt(reading.meanDist) + ' · qualidade da semelhança ' +
        fmt(reading.quality * 100, 0) + '% · purga de ' +
        MemoriaPapelCore.RULE.embargo + ' candles (desfecho já conhecido ' +
        'na data da leitura). Distribuição histórica, não previsão.</p>' +
        '<div class="mp-tblwrap"><table class="mp-tbl"><thead><tr>' +
        '<th>Horizonte</th><th>Prob. alta</th><th>Mediana</th>' +
        '<th>Quartis</th><th>MFE med.</th><th>MAE med.</th></tr></thead>' +
        '<tbody>' + row(5) + row(10) + row(20) + '</tbody></table></div>';
      const top3 = reading.trajectories.slice(0, 3);
      $('mpExamples').innerHTML = top3.map((t, idx) =>
        '<button type="button" class="mp-example" data-ex="' + idx +
        '"><b>' + dateBR(t.t) + '</b> · semelhança dist. ' + fmt(t.d) +
        ' · 10 candles depois: ' + pct(t.ret10) + '</button>').join('');
      document.querySelectorAll('[data-ex]').forEach(btn => {
        btn.onclick = () => {
          selectedExample = selectedExample === +btn.dataset.ex
            ? null : +btn.dataset.ex;
          document.querySelectorAll('[data-ex]').forEach(b =>
            b.classList.toggle('on',
              +b.dataset.ex === selectedExample));
          drawCone();
        };
      });
      drawCone();
    }
    $('mpPersonality').innerHTML =
      '<div class="mp-metrics">' +
      metric('Perna de alta típica', fmt(pers.upLegAtr, 1) + ' ATR · ' +
        fmt(pers.upLegBars, 0) + ' candles · ' + pct(pers.upLegPct)) +
      metric('Perna de baixa típica', fmt(pers.downLegAtr, 1) + ' ATR · ' +
        fmt(pers.downLegBars, 0) + ' candles · ' + pct(pers.downLegPct)) +
      metric('Rompimento de máxima 20: continuou em 10',
        pers.breakFollowPct == null ? '—'
          : fmt(pers.breakFollowPct * 100, 0) + '% de ' + pers.breakN) +
      metric('Rejeição em máxima 20: caiu em 10',
        pers.rejBackPct == null ? '—'
          : fmt(pers.rejBackPct * 100, 0) + '% de ' + pers.rejN) +
      '</div><p class="mp-mut">Personalidade medida só com candles até ' +
      'o cursor (' + pers.legs + ' pernas por pivôs).</p>';
  }
  const metric = (label, value) => '<div class="mp-metric"><span>' +
    esc(label) + '</span><b>' + esc(value) + '</b></div>';
  function drawCone() {
    const cv = $('mpCone'); if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, hgt = cv.clientHeight;
    if (!w || !hgt) return;
    cv.width = w * dpr; cv.height = hgt * dpr;
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const dark = document.documentElement.dataset.theme !== 'light';
    ctx.fillStyle = dark ? '#0d1322' : '#ffffff';
    ctx.fillRect(0, 0, w, hgt);
    if (!reading || !reading.ok) {
      ctx.fillStyle = dark ? '#8a94a8' : '#5b6577';
      ctx.font = '13px system-ui';
      ctx.fillText('Sem cone: sem leitura neste ponto.', 14, 24);
      return;
    }
    const trajs = reading.trajectories;
    let mn = 0, mx = 0;
    for (const t of trajs) for (const p of t.pts) {
      mn = Math.min(mn, p); mx = Math.max(mx, p);
    }
    const pad = (mx - mn) * 0.08 + 0.005; mn -= pad; mx += pad;
    const X = i => 34 + (w - 48) * i / 20;
    const Y = v => 10 + (hgt - 34) * (mx - v) / (mx - mn);
    ctx.strokeStyle = dark ? '#26314d' : '#d8dee9';
    ctx.beginPath(); ctx.moveTo(34, Y(0)); ctx.lineTo(w - 14, Y(0));
    ctx.stroke();
    ctx.fillStyle = dark ? '#8a94a8' : '#5b6577';
    ctx.font = '11px system-ui';
    ctx.fillText(pct(mx, 0), 2, Y(mx) + 10);
    ctx.fillText('0%', 12, Y(0) - 3);
    ctx.fillText(pct(mn, 0), 2, Y(mn));
    ctx.fillText('candles →', w - 74, hgt - 6);
    /* faixa interquartil */
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
      const v = MemoriaPapelCore.quantile(trajs.map(t => t.pts[i]), 0.75);
      i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v));
    }
    for (let i = 20; i >= 0; i--) {
      const v = MemoriaPapelCore.quantile(trajs.map(t => t.pts[i]), 0.25);
      ctx.lineTo(X(i), Y(v));
    }
    ctx.closePath();
    ctx.fillStyle = dark ? 'rgba(56,189,248,.16)' : 'rgba(2,132,199,.14)';
    ctx.fill();
    for (const t of trajs) {
      ctx.beginPath();
      t.pts.forEach((p, i) => i ? ctx.lineTo(X(i), Y(p))
        : ctx.moveTo(X(i), Y(p)));
      ctx.strokeStyle = dark ? 'rgba(148,163,184,.28)'
        : 'rgba(100,116,139,.30)';
      ctx.lineWidth = 1; ctx.stroke();
    }
    if (selectedExample != null && trajs[selectedExample]) {
      const t = trajs[selectedExample];
      ctx.beginPath();
      t.pts.forEach((p, i) => i ? ctx.lineTo(X(i), Y(p))
        : ctx.moveTo(X(i), Y(p)));
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.4; ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
      const v = MemoriaPapelCore.median(trajs.map(t => t.pts[i]));
      i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v));
    }
    ctx.strokeStyle = dark ? '#38bdf8' : '#0284c7';
    ctx.lineWidth = 2.4; ctx.stroke();
  }
  function init() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS + 'state') || 'null');
      if (saved && saved.ticker) ticker = saved.ticker;
      if (saved && saved.tf) tf = saved.tf;
      const th = localStorage.getItem(LS + 'theme');
      if (th) document.documentElement.dataset.theme = th;
    } catch (e) {}
    $('mpTicker').value = ticker;
    $('mpTf').value = tf;
    if (SEAL) $('mpSeal').innerHTML = SEAL;
    $('mpScan').onclick = () => {
      const t = $('mpTicker').value.trim().toUpperCase();
      const k = currentK();
      if (!/^[A-Z0-9]{4,8}$/.test(t)) {
        $('mpError').textContent = 'Papel inválido: digite o código, ' +
          'ex.: PETR4.'; return;
      }
      if (!isFinite(k) || k < 10 || k > 60) {
        $('mpError').textContent = 'Vizinhos (k): digite um número ' +
          'entre 10 e 60 (aceita vírgula). Nada foi executado.';
        $('mpK').classList.add('invalid'); return;
      }
      $('mpK').classList.remove('invalid');
      ticker = t; tf = $('mpTf').value; selectedExample = null;
      scan();
    };
    $('mpTf').onchange = () => { tf = $('mpTf').value;
      selectedExample = null; scan(); };
    $('mpCursor').addEventListener('input', e => {
      cursor = +e.target.value; selectedExample = null; render();
    });
    $('mpStepBack').onclick = () => { cursor = Math.max(
      +$('mpCursor').min, cursor - 1);
      $('mpCursor').value = cursor; render(); };
    $('mpStepFwd').onclick = () => { cursor = Math.min(
      bars.length - 1, cursor + 1);
      $('mpCursor').value = cursor; render(); };
    $('mpTheme').onclick = () => setTheme(
      document.documentElement.dataset.theme === 'light'
        ? 'dark' : 'light');
    window.addEventListener('resize', drawCone);
    scan();
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', init);
  else init();
}
