/* Protótipo Paper MACD diário × varredura Smart Money (25/12/2026).
   Regra CONGELADA exatamente como testada nos cruzamentos
   (auditoria-prototipo-ux/cruzadas/resultados.json): MACD clássico
   do pool 12/26/9, só compras, filtro varredura sell-side SM
   conhecida nos últimos 12 candles, entrada na abertura seguinte,
   stop 1,5×ATR14 (Wilder, ATR do candle do sinal), alvo 2R,
   saída por tempo em 30 candles, custos 0,06%/lado + 5 bps/lado.
   Qualquer mudança de regra = nova versão + hash novo + paper zerado.
   Paper apenas: nenhuma ordem real é enviada. Escrita só em
   proto-paper-macd:. Oficial v38 intacta. */
'use strict';

const PaperMacdCore = (() => {
  const RULE = {
    version: 'paper-macd-v1',
    strategy: 'classic_macd', tf: '1d', side: 'long-only',
    macd: [12, 26, 9], stopAtr: 1.5, targetR: 2, maxBars: 30,
    atrPeriod: 14, sweepWindow: 12,
    sm: { kInt: 2, kExt: 5, eqAtr: 0.10, eqPct: 0.15, eqMinGap: 5,
      sweepAtr: 0.05, acceptAtr: 0.25 },
    costPctPerSide: 0.06, slipBpsPerSide: 5,
    entry: 'next-open', stopFirstSameBar: true,
    startAfter: '2026-12-25', startSignalFrom: '2026-12-23',
    universe: ['PETR4','VALE3','ITUB4','BBDC4','ABEV3','B3SA3','WEGE3',
      'RENT3','SUZB3','BBAS3','ITSA4','RADL3','LREN3','ASAI3','UGPA3',
      'VBBR3','RAIL3','BEEF3','GGBR4','CSAN3']
  };
  function fnv(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  const RULE_HASH = fnv(JSON.stringify(RULE));

  function parseNumBR(s) {
    if (typeof s === 'number') return s;
    s = String(s == null ? '' : s).trim().replace(/\s+/g, '');
    if (!s) return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const v = Number(s);
    return isFinite(v) ? v : NaN;
  }

  /* candle null do Yahoo (feriado/sem negócio) é descartado:
     isFinite(null) é true e já quebrou o Smart Money no aparelho */
  function cleanBars(bars) {
    if (!Array.isArray(bars)) return [];
    const out = [];
    bars.forEach(b => {
      if (!b) return;
      const { t, o, h, l, c } = b;
      if (![t, o, h, l, c].every(v =>
          typeof v === 'number' && isFinite(v))) return;
      if (t <= 0 || o <= 0 || h <= 0 || l <= 0 || c <= 0) return;
      out.push({ t, o, c, h: Math.max(h, o, c), l: Math.min(l, o, c),
        v: typeof b.v === 'number' && isFinite(b.v) && b.v > 0 ? b.v : 0 });
    });
    out.sort((a, b) => a.t - b.t);
    return out.filter((b, i) => i === 0 || b.t !== out[i - 1].t);
  }
  function barsFromYahoo(json) {
    const res = json && json.chart && json.chart.result &&
      json.chart.result[0];
    if (!res || !Array.isArray(res.timestamp) || !res.indicators ||
        !res.indicators.quote || !res.indicators.quote[0])
      throw new Error('sem candles');
    const q = res.indicators.quote[0];
    const bars = cleanBars(res.timestamp.map((t, i) => ({
      t, o: q.open && q.open[i], h: q.high && q.high[i],
      l: q.low && q.low[i], c: q.close && q.close[i],
      v: q.volume && q.volume[i] })));
    if (!bars.length) throw new Error('sem candles');
    return bars;
  }

  /* EMA/MACD/ATR idênticos ao LabIndicators do pool testado */
  function ema(values, period) {
    const out = new Array(values.length).fill(null);
    const k = 2 / (period + 1); let prev = null;
    for (let i = 0; i < values.length; i++) {
      if (values[i] == null) continue;
      prev = prev == null ? values[i] : values[i] * k + prev * (1 - k);
      if (i >= period - 1) out[i] = prev;
    }
    return out;
  }
  function macd(closes, f, s, sig) {
    const ef = ema(closes, f), es = ema(closes, s);
    const line = closes.map((_, i) =>
      ef[i] != null && es[i] != null ? ef[i] - es[i] : null);
    const signal = ema(line, sig);
    return { line, signal };
  }
  function atrWilder(bars, period) {
    const out = new Array(bars.length).fill(null);
    let prev = null;
    const tr = bars.map((b, i) => i === 0 ? b.h - b.l
      : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c),
        Math.abs(b.l - bars[i - 1].c)));
    for (let i = 0; i < bars.length; i++) {
      if (i < period) {
        if (i === period - 1) {
          prev = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
          out[i] = prev;
        }
        continue;
      }
      prev = (prev * (period - 1) + tr[i]) / period;
      out[i] = prev;
    }
    return out;
  }
  /* ATR do Smart Money (média simples do TR), usado só na varredura */
  function atrSma(bars, period) {
    const out = new Array(bars.length).fill(NaN);
    const tr = bars.map((b, i) => i === 0 ? b.h - b.l
      : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c),
        Math.abs(b.l - bars[i - 1].c)));
    let sum = 0;
    for (let i = 0; i < bars.length; i++) {
      sum += tr[i];
      if (i >= period) sum -= tr[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }
  function atrPrev(atr, bars, i) {
    if (i > 0 && isFinite(atr[i - 1])) return atr[i - 1];
    if (isFinite(atr[i])) return atr[i];
    return Math.max(1e-9, bars[i].h - bars[i].l);
  }
  function pivots(bars, k) {
    const out = [], n = bars.length;
    for (let i = k; i < n - k; i++) {
      let isHigh = true, isLow = true;
      for (let j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (bars[j].h > bars[i].h ||
            (bars[j].h === bars[i].h && j < i)) isHigh = false;
        if (bars[j].l < bars[i].l ||
            (bars[j].l === bars[i].l && j < i)) isLow = false;
      }
      if (isHigh) out.push({ kind: 'high', idx: i, price: bars[i].h,
        knownIdx: i + k });
      if (isLow) out.push({ kind: 'low', idx: i, price: bars[i].l,
        knownIdx: i + k });
    }
    return out;
  }
  function equalLevels(bars, pivs, atr, p) {
    const out = [];
    ['high', 'low'].forEach(kind => {
      const list = pivs.filter(x => x.kind === kind);
      let group = [];
      const flush = () => {
        if (group.length >= 2) {
          const level = kind === 'high'
            ? Math.max(...group.map(g => g.price))
            : Math.min(...group.map(g => g.price));
          out.push({ kind, level, pivots: group.slice(),
            knownIdx: group[group.length - 1].knownIdx });
        }
        group = [];
      };
      list.forEach(pv => {
        if (!group.length) { group = [pv]; return; }
        const prev = group[group.length - 1];
        const level = kind === 'high'
          ? Math.max(...group.map(g => g.price), pv.price)
          : Math.min(...group.map(g => g.price), pv.price);
        const a = atrPrev(atr, bars, pv.knownIdx);
        const tol = Math.min(p.eqAtr * a, (p.eqPct / 100) * level);
        let closeBeyond = false;
        for (let i = prev.idx + 1; i < pv.idx; i++) {
          if (kind === 'high' ? bars[i].c > level
              : bars[i].c < level) { closeBeyond = true; break; }
        }
        if (pv.idx - prev.idx >= p.eqMinGap &&
            Math.abs(pv.price - prev.price) <= tol && !closeBeyond)
          group.push(pv);
        else { flush(); group = [pv]; }
      });
      flush();
    });
    return out;
  }
  function poolOutcome(bars, atr, pool, p) {
    const high = pool.kind === 'high';
    for (let i = pool.knownIdx + 1; i < bars.length; i++) {
      const b = bars[i], a = atrPrev(atr, bars, i);
      const beyond = high ? b.h - pool.level : pool.level - b.l;
      const closeBeyond = high ? b.c - pool.level : pool.level - b.c;
      if (beyond < p.sweepAtr * a && closeBeyond <= 0) continue;
      if (closeBeyond <= 0)
        return { outcome: 'sweep', idx: i, knownIdx: i,
          extreme: high ? b.h : b.l };
      if (closeBeyond >= p.acceptAtr * a)
        return { outcome: 'accept', idx: i, knownIdx: i };
      const nx = bars[i + 1];
      if (!nx) return { outcome: 'pending', idx: i, knownIdx: i };
      const back = high ? nx.c <= pool.level : nx.c >= pool.level;
      if (back) return { outcome: 'sweep', idx: i, knownIdx: i + 1,
        extreme: high ? Math.max(b.h, nx.h) : Math.min(b.l, nx.l) };
      return { outcome: 'accept', idx: i + 1, knownIdx: i + 1 };
    }
    return null;
  }
  /* varreduras sell-side (a favor de compra) com knownIdx */
  function sweepsBuy(bars) {
    const p = RULE.sm;
    const atr = atrSma(bars, 14);
    const pivInt = pivots(bars, p.kInt), pivExt = pivots(bars, p.kExt);
    const pools = [];
    pivExt.forEach(pv => pools.push({ kind: pv.kind, level: pv.price,
      knownIdx: pv.knownIdx, idx: pv.idx }));
    equalLevels(bars, pivInt, atr, p).forEach(eq => pools.push({
      kind: eq.kind, level: eq.level, knownIdx: eq.knownIdx,
      idx: eq.pivots[0].idx }));
    const out = [];
    pools.forEach(pool => {
      if (pool.kind !== 'low') return;
      const oc = poolOutcome(bars, atr, pool, p);
      if (oc && oc.outcome === 'sweep')
        out.push({ knownIdx: oc.knownIdx, idx: oc.idx,
          level: pool.level, extreme: oc.extreme });
    });
    return out.sort((a, b) => a.knownIdx - b.knownIdx);
  }

  function dayKeySP(t) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric',
      month: '2-digit', day: '2-digit' }).format(new Date(t * 1000));
  }
  /* só candle diário fechado gera sinal/gestão: dia anterior, ou
     hoje depois das 18h de SP (fecho + delay declarado) */
  function closedBars(bars, nowMs) {
    const now = new Date(nowMs);
    const today = dayKeySP(nowMs / 1000);
    const hour = parseInt(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Sao_Paulo', hour: '2-digit',
      hour12: false }).format(now), 10) % 24;
    return bars.filter(b => {
      const d = dayKeySP(b.t);
      return d < today || (d === today && hour >= 18);
    });
  }

  /* Processa um papel: sinais a partir do fecho anterior à primeira
     abertura após startAfter; entrada só em abertura > startAfter.
     Devolve pendente/aberta/fechadas + estado do último fecho. */
  function processTicker(ticker, barsIn) {
    const bars = cleanBars(barsIn);
    const closes = bars.map(b => b.c);
    const m = macd(closes, ...RULE.macd);
    const atr = atrWilder(bars, RULE.atrPeriod);
    const sweeps = sweepsBuy(bars);
    const sweepAt = i => sweeps.some(s =>
      s.knownIdx <= i && s.knownIdx > i - RULE.sweepWindow);
    const lastSweepAt = i => {
      const list = sweeps.filter(s => s.knownIdx <= i);
      return list.length ? list[list.length - 1] : null;
    };
    const slip = RULE.slipBpsPerSide / 10000;
    const cost = RULE.costPctPerSide / 100;
    const closed = [], funnel = { macdSignals: 0, passSweep: 0,
      skippedBusy: 0, rejected: 0 };
    let pos = null, pending = null;
    for (let i = 1; i < bars.length; i++) {
      /* gestão da posição aberta neste candle */
      if (pos && i >= pos.entryIdx) {
        const b = bars[i], held = i - pos.entryIdx + 1;
        const hitStop = b.l <= pos.stop;
        const hitTarget = b.h >= pos.target;
        let rawExit = null, reason = null, kind = null;
        if (hitStop) {
          rawExit = Math.min(pos.stop, b.o); reason = 'stop'; kind = 'stop';
        } else if (hitTarget) {
          rawExit = Math.max(pos.target, b.o);
          reason = 'alvo'; kind = 'alvo';
        } else if (held >= RULE.maxBars) {
          rawExit = b.c; reason = 'tempo'; kind = 'mercado';
        }
        if (reason) {
          const exit = kind === 'alvo' ? rawExit : rawExit * (1 - slip);
          const grossR = (rawExit - pos.rawEntry) / pos.riskDist;
          const netR = ((exit - pos.entry) -
            cost * (pos.entry + exit)) / pos.riskDist;
          closed.push({ ...pos, exitIdx: i, exitTime: b.t,
            exitDate: dayKeySP(b.t), rawExit, exit, reason,
            ambiguous: hitStop && hitTarget, barsHeld: held,
            grossR, netR });
          pos = null;
        }
      }
      /* sinal no fecho de i (entrada na abertura de i+1) */
      const cross = m.line[i] != null && m.signal[i] != null &&
        m.line[i - 1] != null && m.signal[i - 1] != null &&
        m.line[i] > m.signal[i] && m.line[i - 1] <= m.signal[i - 1];
      if (!cross) continue;
      const entryDate = i + 1 < bars.length
        ? dayKeySP(bars[i + 1].t) : null;
      const inPaper = entryDate
        ? entryDate > RULE.startAfter
        : dayKeySP(bars[i].t) >= RULE.startSignalFrom;
      if (!inPaper) continue;
      funnel.macdSignals++;
      if (!sweepAt(i)) continue;
      funnel.passSweep++;
      if (pos || pending) { funnel.skippedBusy++; continue; }
      const sw = lastSweepAt(i);
      const signal = { ticker, signalIdx: i, signalTime: bars[i].t,
        signalDate: dayKeySP(bars[i].t), signalClose: bars[i].c,
        atr: atr[i], sweepKnownIdx: sw ? sw.knownIdx : null,
        sweepDate: sw ? dayKeySP(bars[sw.knownIdx].t) : null,
        sweepLevel: sw ? sw.level : null };
      if (i + 1 >= bars.length) { pending = signal; continue; }
      const rawEntry = bars[i + 1].o;
      const stop = rawEntry - RULE.stopAtr * atr[i];
      const riskDist = rawEntry - stop;
      if (!(riskDist >= rawEntry * 0.001) || stop >= rawEntry) {
        funnel.rejected++; continue;
      }
      const entry = rawEntry * (1 + slip);
      pos = { ...signal, entryIdx: i + 1, entryTime: bars[i + 1].t,
        entryDate, rawEntry, entry, stop, riskDist,
        target: entry + RULE.targetR * riskDist };
      /* candle de entrada também é gerido (stop/alvo intrabar):
         volta um passo para a gestão enxergar i+1 */
      i = i; /* gestão roda no próximo i do loop = entryIdx */
    }
    const last = bars.length - 1;
    const lastCross = last >= 1 && m.line[last] != null &&
      m.signal[last] != null && m.line[last - 1] != null &&
      m.signal[last - 1] != null && m.line[last] > m.signal[last] &&
      m.line[last - 1] <= m.signal[last - 1];
    const swLast = last >= 0 ? lastSweepAt(last) : null;
    return { ticker, bars: bars.length,
      lastDate: last >= 0 ? dayKeySP(bars[last].t) : null,
      lastClose: last >= 0 ? bars[last].c : null,
      macdLine: last >= 0 ? m.line[last] : null,
      macdSignal: last >= 0 ? m.signal[last] : null,
      macdAbove: last >= 0 && m.line[last] != null &&
        m.signal[last] != null && m.line[last] > m.signal[last],
      crossToday: !!lastCross,
      sweepRecent: last >= 0 && sweepAt(last),
      sweepDate: swLast ? dayKeySP(bars[swLast.knownIdx].t) : null,
      sweepLevel: swLast ? swLast.level : null,
      pending, open: pos, closed, funnel };
  }

  function metrics(closed) {
    const n = closed.length;
    if (!n) return { n: 0, win: null, expNet: null, expGross: null,
      netR: 0, grossR: 0, pf: null, dd: 0, curve: [0] };
    let cum = 0, peak = 0, dd = 0, wins = 0, gain = 0, loss = 0;
    const curve = [0];
    [...closed].sort((a, b) => a.exitTime - b.exitTime).forEach(t => {
      cum += t.netR; curve.push(cum);
      peak = Math.max(peak, cum); dd = Math.min(dd, cum - peak);
      if (t.netR > 0) { wins++; gain += t.netR; }
      else loss -= t.netR;
    });
    const grossR = closed.reduce((a, t) => a + t.grossR, 0);
    return { n, win: wins / n, expNet: cum / n, expGross: grossR / n,
      netR: cum, grossR, pf: loss > 0 ? gain / loss : null, dd, curve };
  }

  function toCsv(results) {
    const num = v => v == null || !isFinite(v) ? ''
      : String(v).replace('.', ',');
    const rows = [['papel','estado','data_sinal','data_entrada',
      'entrada','stop','alvo','data_saida','saida','motivo',
      'R_bruto','R_liquido','candles','hash_regra'].join(';')];
    results.forEach(r => {
      r.closed.forEach(t => rows.push([r.ticker, 'fechada',
        t.signalDate, t.entryDate, num(t.entry), num(t.stop),
        num(t.target), t.exitDate, num(t.exit), t.reason,
        num(t.grossR), num(t.netR), t.barsHeld, RULE_HASH].join(';')));
      if (r.open) rows.push([r.ticker, 'aberta', r.open.signalDate,
        r.open.entryDate, num(r.open.entry), num(r.open.stop),
        num(r.open.target), '', '', '', '', '', '', RULE_HASH].join(';'));
      if (r.pending) rows.push([r.ticker, 'pendente',
        r.pending.signalDate, '', '', '', '', '', '', '', '', '', '',
        RULE_HASH].join(';'));
    });
    return rows.join('\n');
  }

  return { RULE, RULE_HASH, parseNumBR, cleanBars, barsFromYahoo,
    closedBars, processTicker, metrics, toCsv, dayKeySP,
    _ema: ema, _macd: macd, _atrWilder: atrWilder, _sweepsBuy: sweepsBuy };
})();

globalThis.PaperMacdCore = PaperMacdCore;

/* ---------------- UI ---------------- */
if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const LS = 'proto-paper-macd:';
  const WORKER = 'https://flow-ia-dados.rafadibike.workers.dev';
  let results = [], lastFetch = null, fetching = false;

  const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d,
      maximumFractionDigits: d });
  const fmtR = v => v == null || !isFinite(v) ? '—'
    : (v > 0 ? '+' : '') + fmt(v) + 'R';
  const esc = s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(LS + 'theme', t); } catch (e) {}
    $('themeBtn').textContent = t === 'dark' ? '☀ Claro' : '☾ Escuro';
  }
  function riskBRL() {
    const v = PaperMacdCore.parseNumBR($('riskInput').value);
    return isFinite(v) && v > 0 ? v : null;
  }
  function qtyFor(riskDist) {
    const r = riskBRL();
    if (!r || !riskDist) return null;
    return Math.floor(r / riskDist / 100) * 100;
  }

  async function fetchTicker(ticker) {
    const inner = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
      ticker + '.SA?interval=1d&range=5y&includePrePost=false';
    const routes = [
      { name: 'proxy próprio', url: WORKER + '/?url=' +
        encodeURIComponent(inner) },
      { name: 'corsproxy', url: 'https://corsproxy.link/?' +
        encodeURIComponent(inner) },
      { name: 'allorigins', url: 'https://api.allorigins.win/raw?url=' +
        encodeURIComponent(inner) }
    ];
    let lastErr = null;
    for (const route of routes) {
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 20000);
        const resp = await fetch(route.url, { signal: ctl.signal });
        clearTimeout(to);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const bars = PaperMacdCore.barsFromYahoo(await resp.json());
        return { bars, route: route.name };
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('sem dados');
  }

  async function refresh() {
    if (fetching) return;
    fetching = true;
    $('refreshBtn').disabled = true;
    $('status').textContent = 'Buscando candles diários reais (Yahoo, ' +
      'delay ~15 min)…';
    const out = [], errors = [];
    const queue = [...PaperMacdCore.RULE.universe];
    async function worker() {
      while (queue.length) {
        const ticker = queue.shift();
        try {
          const { bars, route } = await fetchTicker(ticker);
          const closed = PaperMacdCore.closedBars(bars, Date.now());
          const r = PaperMacdCore.processTicker(ticker, closed);
          r.route = route; r.rawBars = bars.length;
          out.push(r);
        } catch (e) {
          errors.push(ticker + ': ' + (e.message || e));
          out.push({ ticker, error: String(e.message || e),
            closed: [], funnel: { macdSignals: 0, passSweep: 0 } });
        }
        $('status').textContent = 'Buscando… ' + out.length + '/20 papéis';
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    out.sort((a, b) => PaperMacdCore.RULE.universe.indexOf(a.ticker) -
      PaperMacdCore.RULE.universe.indexOf(b.ticker));
    results = out;
    lastFetch = new Date();
    fetching = false;
    $('refreshBtn').disabled = false;
    const ok = out.filter(r => !r.error);
    const lastDate = ok.map(r => r.lastDate).filter(Boolean).sort().pop();
    $('status').innerHTML = errors.length
      ? '⚠ ' + errors.length + ' papel(is) sem dados (' +
        esc(errors.join(' · ')) + '). Último fecho carregado: <b>' +
        esc(lastDate || '—') + '</b>. <button type="button" ' +
        'id="retryBtn" class="btn small">Tentar de novo</button>'
      : 'Fonte Yahoo Finance via ' + esc(ok[0] ? ok[0].route : '—') +
        ' · delay ~15 min · último fecho: <b>' + esc(lastDate || '—') +
        '</b> · atualizado às ' +
        lastFetch.toLocaleTimeString('pt-BR');
    const rb = $('retryBtn');
    if (rb) rb.onclick = refresh;
    saveState();
    render();
    const pend = out.filter(r => r.pending);
    if (pend.length)
      $('alert').textContent = '🔔 Sinal pendente para a próxima ' +
        'abertura: ' + pend.map(r => r.ticker).join(', ') +
        ' (alerta só com a página aberta; nenhuma ordem real).';
    else $('alert').textContent = '';
  }

  function saveState() {
    try {
      localStorage.setItem(LS + 'state', JSON.stringify({
        hash: PaperMacdCore.RULE_HASH, savedAt: Date.now(),
        risk: $('riskInput').value,
        summary: results.map(r => ({ ticker: r.ticker,
          lastDate: r.lastDate, error: r.error || null,
          pending: !!r.pending, open: !!r.open,
          closed: r.closed.length })) }));
    } catch (e) {}
  }

  function render() {
    const ok = results.filter(r => !r.error);
    const allClosed = ok.flatMap(r => r.closed);
    const m = PaperMacdCore.metrics(allClosed);
    const pend = ok.filter(r => r.pending);
    const open = ok.filter(r => r.open);
    const cross = ok.filter(r => r.crossToday);
    const sweep = ok.filter(r => r.sweepRecent);
    $('funnel').innerHTML =
      '<div><b>' + ok.length + '</b><span>papéis com dados</span></div>' +
      '<div><b>' + cross.length + '</b><span>cruzaram MACD no último fecho</span></div>' +
      '<div><b>' + sweep.length + '</b><span>varredura recente (12)</span></div>' +
      '<div><b>' + pend.length + '</b><span>pendentes p/ próxima abertura</span></div>' +
      '<div><b>' + open.length + '</b><span>posições abertas</span></div>' +
      '<div><b>' + m.n + '</b><span>fechadas no paper</span></div>';
    $('metrics').innerHTML =
      '<div><b>' + fmtR(m.netR) + '</b><span>R líquido total</span></div>' +
      '<div><b>' + fmtR(m.expNet) + '</b><span>expectativa/trade</span></div>' +
      '<div><b>' + (m.win == null ? '—' : fmt(m.win * 100, 1) + '%') +
        '</b><span>acerto</span></div>' +
      '<div><b>' + fmt(m.pf) + '</b><span>profit factor</span></div>' +
      '<div><b>' + fmtR(m.dd) + '</b><span>drawdown máx.</span></div>' +
      '<div><b>' + fmtR(m.grossR) + '</b><span>R bruto total</span></div>';
    drawCurve(m.curve);

    $('pendingBody').innerHTML = pend.length ? pend.map(r => {
      const p = r.pending, q = qtyFor(1.5 * (p.atr || 0));
      return '<tr><td><b>' + r.ticker + '</b></td><td>' + p.signalDate +
        '</td><td>' + fmt(p.signalClose) + '</td><td>abertura − 1,5×ATR (' +
        fmt(p.atr) + ')</td><td>' + (p.sweepDate || '—') + ' · ' +
        fmt(p.sweepLevel) + '</td><td>' + (q ? q + ' ações' : '—') +
        '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="mut">Nenhum sinal ' +
      'pendente no último fecho.</td></tr>';

    $('openBody').innerHTML = open.length ? open.map(r => {
      const p = r.open, q = qtyFor(p.riskDist);
      const mtm = r.lastClose != null
        ? (r.lastClose - p.entry) / p.riskDist : null;
      return '<tr><td><b>' + r.ticker + '</b></td><td>' + p.entryDate +
        '</td><td>' + fmt(p.entry) + '</td><td>' + fmt(p.stop) +
        '</td><td>' + fmt(p.target) + '</td><td>' + fmt(r.lastClose) +
        '</td><td class="' + (mtm >= 0 ? 'pos' : 'neg') + '">' +
        fmtR(mtm) + '</td><td>' + (q ? q + ' ações' : '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="8" class="mut">Nenhuma posição ' +
      'aberta.</td></tr>';

    const sorted = [...allClosed].sort((a, b) => b.exitTime - a.exitTime);
    $('logBody').innerHTML = sorted.length ? sorted.map(t =>
      '<tr><td><b>' + t.ticker + '</b></td><td>' + t.entryDate +
      '</td><td>' + fmt(t.entry) + '</td><td>' + t.exitDate +
      '</td><td>' + fmt(t.exit) + '</td><td>' + t.reason +
      (t.ambiguous ? ' (ambíguo)' : '') + '</td><td>' + t.barsHeld +
      '</td><td>' + fmtR(t.grossR) + '</td><td class="' +
      (t.netR >= 0 ? 'pos' : 'neg') + '">' + fmtR(t.netR) +
      '</td></tr>').join('')
      : '<tr><td colspan="9" class="mut">Nenhum trade fechado ainda — ' +
        'o paper começou na primeira abertura após 25/12/2026. ' +
        'Histórico anterior é backtest, não entra aqui.</td></tr>';

    $('universeBody').innerHTML = results.map(r => {
      if (r.error) return '<tr><td><b>' + r.ticker +
        '</b></td><td colspan="5" class="neg">sem dados: ' +
        esc(r.error) + '</td></tr>';
      const state = r.pending ? 'pendente' : r.open ? 'aberta'
        : r.crossToday && r.sweepRecent ? 'sinal (ocupado?)'
        : r.crossToday ? 'MACD cruzou, sem varredura'
        : r.sweepRecent ? 'varredura recente, sem cruzamento'
        : '—';
      return '<tr class="urow" data-ticker="' + r.ticker +
        '" tabindex="0"><td><b>' + r.ticker + '</b></td><td>' +
        fmt(r.lastClose) + '</td><td>' + (r.macdAbove ? 'acima' : 'abaixo') +
        (r.crossToday ? ' · cruzou ↑' : '') + '</td><td>' +
        (r.sweepRecent ? 'sim · ' + (r.sweepDate || '') : 'não') +
        '</td><td>' + state + '</td><td>' + r.closed.length +
        '</td></tr><tr class="detail" hidden><td colspan="6">' +
        detailHtml(r) + '</td></tr>';
    }).join('');
    document.querySelectorAll('.urow').forEach(row => {
      const toggle = () => {
        const d = row.nextElementSibling;
        if (d) d.hidden = !d.hidden;
      };
      row.addEventListener('click', toggle);
      row.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      });
    });
  }
  function detailHtml(r) {
    return 'Último fecho ' + (r.lastDate || '—') + ' · MACD ' +
      fmt(r.macdLine, 3) + ' × sinal ' + fmt(r.macdSignal, 3) +
      ' · varredura sell-side mais recente conhecida em ' +
      (r.sweepDate || '—') + ' (nível ' + fmt(r.sweepLevel) + ')' +
      ' · funil no paper: ' + r.funnel.macdSignals +
      ' sinais MACD → ' + r.funnel.passSweep + ' com varredura → ' +
      r.closed.length + ' fechadas' +
      (r.open ? ' · aberta desde ' + r.open.entryDate + ' a ' +
        fmt(r.open.entry) + ', stop ' + fmt(r.open.stop) + ', alvo ' +
        fmt(r.open.target) : '') +
      (r.pending ? ' · pendente: sinal em ' + r.pending.signalDate +
        ', entra na próxima abertura' : '') +
      ' · fonte via ' + esc(r.route || '—') + '.';
  }
  function drawCurve(curve) {
    const cv = $('curve'), ctx = cv.getContext('2d');
    const w = cv.clientWidth || 600, h = 140;
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.scale(dpr, dpr);
    const dark = document.documentElement.dataset.theme !== 'light';
    ctx.strokeStyle = dark ? '#2a3350' : '#d5dbe8';
    ctx.beginPath(); ctx.moveTo(0, h - 20); ctx.lineTo(w, h - 20);
    ctx.stroke();
    if (curve.length < 2) {
      ctx.fillStyle = dark ? '#8a94a8' : '#5b657a';
      ctx.font = '12px system-ui';
      ctx.fillText('Curva aparece após o primeiro trade fechado.', 8, 24);
      return;
    }
    const min = Math.min(0, ...curve), max = Math.max(0, ...curve);
    const span = (max - min) || 1;
    const X = i => 8 + (w - 16) * i / (curve.length - 1);
    const Y = v => 10 + (h - 30) * (1 - (v - min) / span);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.beginPath();
    curve.forEach((v, i) => i ? ctx.lineTo(X(i), Y(v))
      : ctx.moveTo(X(i), Y(v)));
    ctx.stroke();
    ctx.fillStyle = dark ? '#8a94a8' : '#5b657a';
    ctx.font = '11px system-ui';
    ctx.fillText(fmtR(max), 8, 14);
    ctx.fillText(fmtR(min), 8, h - 4);
  }

  document.addEventListener('DOMContentLoaded', () => {
    let theme = 'dark';
    try { theme = localStorage.getItem(LS + 'theme') || 'dark'; } catch (e) {}
    applyTheme(theme);
    $('hash').textContent = PaperMacdCore.RULE_HASH;
    try {
      const saved = JSON.parse(localStorage.getItem(LS + 'state') || 'null');
      if (saved && saved.hash !== PaperMacdCore.RULE_HASH)
        $('alert').textContent = '⚠ A regra mudou desde o último acesso ' +
          '(hash diferente): o paper anterior foi zerado — nova versão, ' +
          'nova validação.';
      if (saved && saved.risk) $('riskInput').value = saved.risk;
    } catch (e) {}
    $('themeBtn').onclick = () => applyTheme(
      document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    $('refreshBtn').onclick = refresh;
    $('riskInput').addEventListener('change', () => {
      const v = PaperMacdCore.parseNumBR($('riskInput').value);
      if (!isFinite(v) || v <= 0) {
        $('riskError').textContent = 'Risco por trade: digite um número ' +
          'positivo (aceita vírgula, ex.: 500,00). Nada foi aplicado.';
        $('riskInput').classList.add('invalid');
        return;
      }
      $('riskError').textContent = '';
      $('riskInput').classList.remove('invalid');
      $('riskInput').value = v.toLocaleString('pt-BR',
        { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      saveState(); render();
    });
    $('csvBtn').onclick = () => {
      const blob = new Blob(['\ufeff' + PaperMacdCore.toCsv(results)],
        { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'paper-macd-varredura.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      $('alert').textContent = 'CSV exportado com hash da regra ' +
        PaperMacdCore.RULE_HASH + '.';
    };
    $('resetBtn').onclick = () => { $('resetModal').hidden = false; };
    $('resetCancel').onclick = () => { $('resetModal').hidden = true; };
    $('resetConfirm').onclick = () => {
      try {
        Object.keys(localStorage)
          .filter(k => k.startsWith(LS) && k !== LS + 'theme')
          .forEach(k => localStorage.removeItem(k));
      } catch (e) {}
      $('resetModal').hidden = true;
      $('alert').textContent = 'Estado local apagado. O paper é ' +
        'recalculado da regra congelada a partir da primeira abertura ' +
        'após 25/12/2026 — reset não apaga trades já gerados pela regra.';
      refresh();
    };
    window.addEventListener('resize', () => {
      if (results.length) render();
    });
    refresh();
  });
}
