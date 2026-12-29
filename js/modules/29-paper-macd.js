/* FlowGraph v49 — Paper MACD diário × varredura Smart Money,
   promovido do protótipo corrigido/testado. Regra CONGELADA
   exatamente como testada nos cruzamentos
   (auditoria-prototipo-ux/cruzadas/resultados.json): MACD clássico
   do pool 12/26/9, só compras, filtro varredura sell-side SM
   conhecida nos últimos 12 candles, entrada na abertura seguinte,
   stop 1,5×ATR14 (Wilder, ATR do candle do sinal), alvo 2R,
   saída por tempo em 30 candles, custos 0,06%/lado + 5 bps/lado.
   Qualquer mudança de regra = nova versão + hash novo + paper zerado.
   Paper apenas: nenhuma ordem real é enviada. Registro oficial
   (20) só em flowgraph:paper-macd:; a exploração dos 259 líquidos
   (v45) usa chave separada flowgraph:paper-exploracao: e nunca
   contamina a validação oficial nem suas métricas.
   v48: VALIDAÇÃO PARALELA dos 259 (decisão do usuário em
   28/12/2026): mesma regra/hash, contam só sinais do fecho de
   29/12/2026 em diante (entrada a partir de 30/12); as abertas/
   pendentes de 28/12 ficam fora do placar. Chave própria
   flowgraph:paper-paralela259:. v49: régua nova aprovada pelo
   usuário em 28/12/2026 à noite ("100"), antes de qualquer sinal
   contar: com 30 fechadas só reprova se a média das 30 primeiras
   for < -0,25R, nunca aprova; julgamento em 100 fechadas —
   reprova se líquido C1 < +0,08R/op, C2 (custo dobrado) <= 0,
   excesso sobre controles <= 0 ou drawdown acima do limite.
   Reportar 20 oficiais / outras ações / BDRs separados. */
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
  const PARALELA = { signalFrom: '2026-12-29', entryAfter: '2026-12-29',
    meta: 100, marco30: 30, marco30Min: -0.25, minC1: 0.08,
    decididaEm: '2026-12-28', regua: '100' };
  function processTicker(ticker, barsIn, opts) {
    const signalFrom = (opts && opts.signalFrom) || RULE.startSignalFrom;
    const entryAfter = (opts && opts.entryAfter) || RULE.startAfter;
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
      const inPaper = dayKeySP(bars[i].t) >= signalFrom &&
        (!entryDate || entryDate > entryAfter);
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


  /* Placar da régua 100: C2 = custo dobrado (desconta de novo o
     custo C1 já embutido no netR). Excesso sobre controles não é
     calculado no aparelho: fica pendente para o julgamento. */
  function paralelaScore(closed, classify) {
    const sorted = [...closed].sort((a, b) => a.exitTime - b.exitTime);
    const m = metrics(sorted);
    const cost = RULE.costPctPerSide / 100 + RULE.slipBpsPerSide / 10000;
    const c2 = sorted.map(t => t.netR -
      (t.riskDist > 0 ? cost * (t.entry + t.exit) / t.riskDist : 0));
    const expC2 = c2.length ? c2.reduce((a, b) => a + b, 0) / c2.length : null;
    const first30 = sorted.slice(0, PARALELA.marco30);
    const media30 = first30.length === PARALELA.marco30
      ? first30.reduce((a, t) => a + t.netR, 0) / PARALELA.marco30 : null;
    let status = 'coletando';
    if (media30 != null && media30 < PARALELA.marco30Min) status = 'reprovou-30';
    else if (m.n >= PARALELA.meta) {
      status = (m.expNet < PARALELA.minC1 || expC2 <= 0)
        ? 'reprovou-100' : 'julgamento-100-pendente-controles';
    } else if (media30 != null) status = 'passou-30-segue';
    const groups = {};
    if (classify) sorted.forEach(t => {
      const g = classify(t.ticker);
      groups[g] = groups[g] || { n: 0, netR: 0 };
      groups[g].n++; groups[g].netR += t.netR;
    });
    Object.values(groups).forEach(g => { g.expNet = g.n ? g.netR / g.n : null; });
    return { ...m, expC2, media30, status, groups,
      excessoControles: null };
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
    closedBars, processTicker, metrics, paralelaScore, toCsv, dayKeySP, PARALELA,
    _ema: ema, _macd: macd, _atrWilder: atrWilder, _sweepsBuy: sweepsBuy };
})();

globalThis.PaperMacdCore = PaperMacdCore;

/* ---------------- UI (módulo oficial) ---------------- */
if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const LS = 'flowgraph:paper-macd:';
  const LSX = 'flowgraph:paper-exploracao:';
  const LSP = 'flowgraph:paper-paralela259:';
  const WORKER = 'https://flow-ia-dados.rafadibike.workers.dev';
  let results = [], lastFetch = null, fetching = false;
  let scope = 'exploracao'; /* usuário pediu os 259 carregando */
  let filterQ = '', filterState = 'todos', cacheAt = null;
  const OFFICIAL = new Set(PaperMacdCore.RULE.universe);
  function universo259() {
    const u = globalThis.FG_PAPER_UNIVERSO;
    if (Array.isArray(u) && u.length) return u;
    return PaperMacdCore.RULE.universe.map(t => ({ t, n: t, k: 'Ação', v: 0 }));
  }
  function metaDe(ticker) {
    return universo259().find(x => x.t === ticker) ||
      { t: ticker, n: ticker, k: 'Ação', v: 0 };
  }
  function scopeResults() {
    if (scope === 'oficial')
      return results.filter(r => OFFICIAL.has(r.ticker));
    if (scope === 'paralela')
      return results.map(r => ({ ...r,
        pending: r.par ? r.par.pending : null,
        open: r.par ? r.par.open : null,
        closed: r.par ? r.par.closed : [] }));
    return results;
  }
  let root = null, pmOpen = false, pmInited = false;

  const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d,
      maximumFractionDigits: d });
  const fmtR = v => v == null || !isFinite(v) ? '—'
    : (v > 0 ? '+' : '') + fmt(v) + 'R';
  const esc = s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const TEMPLATE = `
  <header class="pm-top">
    <button type="button" id="pmClose" class="pm-btn small"
      title="Voltar ao gráfico" aria-label="Voltar ao gráfico">← Gráfico</button>
    <div>
      <h1>Paper MACD diário × varredura</h1>
      <p class="pm-sub">Validação para frente, regra congelada ·
        <b>sem ordem real</b> · oficial nos 20 líquidos, exploração
        nos 259 (incl. BDRs) · início na primeira abertura após
        25/12/2026</p>
    </div>
    <span class="pm-spacer"></span>
    <button type="button" id="pmRefresh" class="pm-btn primary">↻ Atualizar</button>
  </header>
  <div class="pm-main">
  <div class="pm-tabs" role="tablist" aria-label="Universo do paper">
    <button type="button" id="pmTabExpl" class="pm-tab" role="tab"
      aria-selected="true">Exploração (259)</button>
    <button type="button" id="pmTabOfic" class="pm-tab" role="tab"
      aria-selected="false">Oficial (20) — validação</button>
    <button type="button" id="pmTabPar" class="pm-tab" role="tab"
      aria-selected="false">Paralela (259)</button>
  </div>
  <p id="pmScopeNote" class="pm-mut"></p>
  <p id="pmStatus" class="pm-status" role="status">Abra o módulo para
    buscar os candles diários reais.</p>
  <div id="pmProgress" class="pm-progress" hidden><i></i></div>
  <p id="pmAlert" class="pm-alert" role="alert"></p>
  <section class="pm-card">
    <h2>Regra congelada · hash <code id="pmHash">—</code></h2>
    <p>MACD clássico do pool <b>12/26/9</b> no diário, <b>só compras</b>:
      cruzamento da linha acima do sinal no fecho <b>e</b> varredura
      sell-side Smart Money conhecida nos <b>últimos 12 candles</b>.
      Entrada na <b>abertura do próximo pregão</b> (sinal pendente nunca
      vira fill retroativo), stop <b>1,5×ATR14</b> abaixo da abertura,
      alvo <b>2R</b>, saída por tempo em <b>30 candles</b>, uma posição
      por papel, stop antes do alvo no mesmo candle, gap sai na abertura.
      Custos <b>0,06%/lado + 5 bps/lado</b>. Só candle diário fechado
      gera sinal; candle vazio do Yahoo é descartado.</p>
    <p class="pm-mut">Backtest que originou (seleção entre 308 cruzamentos,
      não é prova): treino +0,170R/trade, fora da amostra +0,361R,
      327 trades. Qualquer mudança nesta regra vira nova versão, hash
      novo e paper zerado. Histórico anterior a 26/12/2026 é só
      backtest e nunca entra no resultado abaixo.</p>
    <label class="pm-fld"><span>Risco por trade (R$) — só dimensiona a
      quantidade exibida, não muda a regra</span>
      <input id="pmRisk" type="text" inputmode="decimal" value="500,00"
        autocomplete="off"></label>
    <p id="pmRiskError" class="pm-error" role="alert"></p>
  </section>
  <section class="pm-card" id="pmParCard" hidden>
    <h2>Placar da validação paralela (259)</h2>
    <p id="pmParStatus" class="pm-par-status" role="status"></p>
    <div id="pmParScore" class="pm-metrics"></div>
    <div class="pm-tblwrap"><table class="pm-tbl">
      <thead><tr><th>Grupo</th><th>Fechadas</th><th>R líquido</th>
        <th>R/op</th></tr></thead>
      <tbody id="pmParGroups"></tbody></table></div>
    <p class="pm-mut">Régua aprovada em 28/12/2026, antes de contar:
      só sinais do fecho de <b>29/12/2026 em diante</b> (entrada a
      partir da abertura de 30/12); abertas/pendentes de 28/12
      <b>não entram</b>. Marco de <b>30 fechadas só reprova</b> se a
      média das 30 primeiras for <b>&lt; −0,25R</b> — nunca aprova.
      Julgamento em <b>100 fechadas</b>: reprova se líquido C1
      <b>&lt; +0,08R/op</b>, C2 (custo dobrado) <b>≤ 0</b>, excesso
      sobre controles <b>≤ 0</b> ou drawdown acima do limite.
      BDR tem câmbio embutido; liquidez menor tem slippage real
      maior. A oficial dos 20 segue separada e intacta.</p>
  </section>
  <section class="pm-card">
    <h2 id="pmFunnelTitle">Funil do último fecho</h2>
    <div id="pmFunnel" class="pm-metrics"></div>
  </section>
  <section class="pm-card">
    <h2 id="pmMetricsTitle">Resultado do paper</h2>
    <div id="pmMetrics" class="pm-metrics"></div>
    <canvas id="pmCurve" class="pm-curve" aria-label="Curva de R acumulado"></canvas>
  </section>
  <section class="pm-card">
    <h2>Pendentes — entram na próxima abertura <span class="pm-mut">(toque no papel p/ gráfico)</span></h2>
    <div class="pm-tblwrap"><table class="pm-tbl">
      <thead><tr><th>Papel</th><th>Sinal</th><th>Fecho</th><th>Stop planejado</th>
        <th>Varredura</th><th>Qtd pelo risco</th></tr></thead>
      <tbody id="pmPendingBody"></tbody></table></div>
  </section>
  <section class="pm-card">
    <h2>Posições abertas <span class="pm-mut">(toque no papel p/ gráfico)</span></h2>
    <div class="pm-tblwrap"><table class="pm-tbl">
      <thead><tr><th>Papel</th><th>Entrada</th><th>Preço</th><th>Stop</th>
        <th>Alvo</th><th>Último fecho</th><th>Parcial</th><th>%</th><th>Qtd</th></tr></thead>
      <tbody id="pmOpenBody"></tbody></table></div>
  </section>
  <section class="pm-card">
    <h2>Log de trades fechados</h2>
    <div class="pm-tblwrap"><table class="pm-tbl">
      <thead><tr><th>Papel</th><th>Entrada</th><th>Preço</th><th>Saída</th>
        <th>Preço</th><th>Motivo</th><th>Candles</th><th>R bruto</th>
        <th>R líquido</th></tr></thead>
      <tbody id="pmLogBody"></tbody></table></div>
    <div class="pm-btnrow">
      <button type="button" id="pmCsv" class="pm-btn">Exportar CSV</button>
      <button type="button" id="pmReset" class="pm-btn danger">Resetar estado local</button>
    </div>
    <p class="pm-mut">Registro oficial salvo só neste aparelho
      (<code>flowgraph:paper-macd:</code>); exploração em chave
      separada (<code>flowgraph:paper-exploracao:</code>), sem tocar
      na validação. Alerta só com a página aberta.
      Reset apaga o estado local; trades gerados pela regra congelada
      são recalculados dos candles e não somem.</p>
  </section>
  <section class="pm-card">
    <h2 id="pmUniverseTitle">Universo (toque no papel p/ gráfico)</h2>
    <div class="pm-filtros">
      <input id="pmSearch" type="search" autocomplete="off"
        placeholder="Buscar papel (ex.: VLID3, EXXO34)" aria-label="Buscar papel">
      <select id="pmStateFilter" aria-label="Filtrar por estado">
        <option value="todos">Todos</option>
        <option value="aberta">Abertas</option>
        <option value="pendente">Pendentes</option>
        <option value="sem">Sem sinal</option>
        <option value="bdr">Só BDRs</option>
      </select>
    </div>
    <p id="pmUniverseCount" class="pm-mut"></p>
    <div class="pm-tblwrap"><table class="pm-tbl">
      <thead><tr><th>Papel</th><th>Tipo</th><th>Fecho</th><th>MACD × sinal</th>
        <th>Varredura 12</th><th>Estado</th><th>Fechadas</th></tr></thead>
      <tbody id="pmUniverseBody"></tbody></table></div>
  </section>
  </div>
  <div id="pmResetModal" class="pm-modal" hidden role="dialog"
    aria-modal="true" aria-labelledby="pmResetTitle">
    <div class="pm-modalbox">
      <h2 id="pmResetTitle">Resetar estado local?</h2>
      <p>Apaga o estado salvo neste aparelho (risco digitado e resumo).
        A regra congelada e os trades que ela gerar a partir de
        26/12/2026 continuam sendo recalculados dos candles reais.</p>
      <div class="pm-btnrow">
        <button type="button" id="pmResetCancel" class="pm-btn">Cancelar</button>
        <button type="button" id="pmResetConfirm" class="pm-btn danger">Resetar</button>
      </div>
    </div>
  </div>`;

  function syncEntries() {
    document.querySelectorAll('[data-pm-entry]').forEach(b => {
      b.classList.toggle('on', pmOpen);
      b.setAttribute('aria-pressed', String(pmOpen));
      if (b.getAttribute('role') === 'tab')
        b.setAttribute('aria-selected', String(pmOpen));
    });
  }
  function openPaper() {
    if (!root) return;
    if (globalThis.FlowBacktest && FlowBacktest.isOpen &&
        FlowBacktest.isOpen()) FlowBacktest.close();
    pmOpen = true;
    root.hidden = false;
    document.body.classList.add('pm-open');
    if (innerWidth <= 900) {
      document.body.dataset.mobile = 'paper-macd';
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
    }
    if (!pmInited) { pmInited = true; initState(); setScope(scope);
      if (loadCache()) {
        $('pmStatus').textContent = 'Cache local de ' +
          cacheAt.toLocaleString('pt-BR') + ' (' + results.length +
          ' papéis) — atualizando em segundo plano…';
        render();
      }
      refresh(); }
    else if (results.length) render();
    syncEntries();
  }
  function closePaper() {
    if (!root) return;
    pmOpen = false;
    root.hidden = true;
    document.body.classList.remove('pm-open');
    if (document.body.dataset.mobile === 'paper-macd') {
      document.body.dataset.mobile = 'grafico';
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
    }
    if (typeof resize === 'function') resize();
    syncEntries();
  }
  PaperMacdCore.refresh = refresh;
  PaperMacdCore.getResults = () => results;
  PaperMacdCore.open = openPaper;
  PaperMacdCore.close = closePaper;
  PaperMacdCore.isOpen = () => pmOpen;

  function buildView() {
    root = document.createElement('section');
    root.id = 'pmView';
    root.hidden = true;
    root.setAttribute('aria-label', 'Paper MACD diário × varredura');
    root.innerHTML = TEMPLATE;
    const main = document.getElementById('main');
    const rail = document.getElementById('wsRail');
    if (main) main.insertBefore(root, rail || null);
    else document.body.appendChild(root);
    if (rail && !rail.querySelector('[data-pm-entry]')) {
      const rb = document.createElement('button');
      rb.type = 'button';
      rb.setAttribute('data-pm-entry', 'rail');
      rb.setAttribute('aria-pressed', 'false');
      rb.title = 'Paper MACD diário × varredura — validação congelada, sem ordem real';
      rb.innerHTML = '<span class="ws-rail-ico" aria-hidden="true">📝</span>' +
        '<span class="ws-rail-label">Paper</span>';
      rb.onclick = () => { pmOpen ? closePaper() : openPaper(); };
      rail.appendChild(rb);
    }
    const tabs = document.getElementById('mobileTabs');
    if (tabs && !tabs.querySelector('[data-pm-entry]')) {
      const tb = document.createElement('button');
      tb.type = 'button'; tb.setAttribute('role', 'tab');
      tb.setAttribute('aria-selected', 'false');
      tb.setAttribute('data-pm-entry', 'tab');
      tb.setAttribute('data-mobile-tab', 'paper-macd');
      tb.textContent = 'Paper';
      tb.onclick = () => openPaper();
      tabs.appendChild(tb);
    }
    document.querySelectorAll('[data-mobile-tab]').forEach(b => {
      if (b.dataset.mobileTab === 'paper-macd') return;
      b.addEventListener('click', () => { if (pmOpen) closePaper(); });
    });
    document.querySelectorAll('[data-bt-entry]').forEach(b =>
      b.addEventListener('click', () => { if (pmOpen) closePaper(); }));
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        const menu = document.querySelector('.menu-pop[data-more]');
        if (!menu || menu.querySelector('[data-pm-more]')) return;
        const btn = document.createElement('button');
        btn.type = 'button'; btn.setAttribute('data-pm-more', '1');
        btn.textContent = '📝 Paper MACD × varredura';
        btn.onclick = () => {
          if (typeof closeMenus === 'function') closeMenus();
          openPaper();
        };
        menu.appendChild(btn);
      }).observe(document.body, { childList: true });
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && pmOpen &&
          !/INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || ''))
        closePaper();
    });
    bindRowLinks();
    $('pmClose').onclick = closePaper;
    $('pmRefresh').onclick = refresh;
    $('pmTabExpl').onclick = () => setScope('exploracao');
    $('pmTabOfic').onclick = () => setScope('oficial');
    $('pmTabPar').onclick = () => setScope('paralela');
    $('pmSearch').addEventListener('input', e => {
      filterQ = e.target.value.trim().toUpperCase(); renderUniverse();
    });
    $('pmStateFilter').addEventListener('change', e => {
      filterState = e.target.value; renderUniverse();
    });
    $('pmHash').textContent = PaperMacdCore.RULE_HASH;
    $('pmRisk').addEventListener('change', onRiskChange);
    $('pmCsv').onclick = exportCsv;
    $('pmReset').onclick = () => { $('pmResetModal').hidden = false; };
    $('pmResetCancel').onclick = () => { $('pmResetModal').hidden = true; };
    $('pmResetConfirm').onclick = () => {
      try {
        Object.keys(localStorage).filter(k => k.startsWith(LS))
          .forEach(k => localStorage.removeItem(k));
      } catch (e) {}
      $('pmResetModal').hidden = true;
      $('pmAlert').textContent = 'Estado local apagado. O paper é ' +
        'recalculado da regra congelada a partir da primeira abertura ' +
        'após 25/12/2026 — reset não apaga trades já gerados pela regra.';
      refresh();
    };
    window.addEventListener('resize', () => {
      if (pmOpen && results.length) render();
    });
    const q = new URLSearchParams(location.search);
    if (q.get('module') === 'paper-macd') openPaper();
  }

  function setScope(next) {
    scope = next;
    $('pmTabExpl').classList.toggle('on', scope === 'exploracao');
    $('pmTabOfic').classList.toggle('on', scope === 'oficial');
    $('pmTabPar').classList.toggle('on', scope === 'paralela');
    $('pmTabExpl').setAttribute('aria-selected', String(scope === 'exploracao'));
    $('pmTabOfic').setAttribute('aria-selected', String(scope === 'oficial'));
    $('pmTabPar').setAttribute('aria-selected', String(scope === 'paralela'));
    if (results.length) render();
  }
  function compact(r) {
    const { rawBars, ...rest } = r; return rest;
  }
  function saveCache() {
    try {
      localStorage.setItem(LSX + 'cache', JSON.stringify({
        hash: PaperMacdCore.RULE_HASH, savedAt: Date.now(),
        results: results.map(compact) }));
    } catch (e) {}
  }
  function loadCache() {
    try {
      const c = JSON.parse(localStorage.getItem(LSX + 'cache') || 'null');
      if (c && c.hash === PaperMacdCore.RULE_HASH &&
          Array.isArray(c.results) && c.results.length) {
        results = c.results; cacheAt = new Date(c.savedAt);
        return true;
      }
    } catch (e) {}
    return false;
  }
  function initState() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS + 'state') || 'null');
      if (saved && saved.hash !== PaperMacdCore.RULE_HASH)
        $('pmAlert').textContent = '⚠ A regra mudou desde o último acesso ' +
          '(hash diferente): o paper anterior foi zerado — nova versão, ' +
          'nova validação.';
      if (saved && saved.risk) $('pmRisk').value = saved.risk;
    } catch (e) {}
  }
  function onRiskChange() {
    const v = PaperMacdCore.parseNumBR($('pmRisk').value);
    if (!isFinite(v) || v <= 0) {
      $('pmRiskError').textContent = 'Risco por trade: digite um número ' +
        'positivo (aceita vírgula, ex.: 500,00). Nada foi aplicado.';
      $('pmRisk').classList.add('invalid');
      return;
    }
    $('pmRiskError').textContent = '';
    $('pmRisk').classList.remove('invalid');
    $('pmRisk').value = v.toLocaleString('pt-BR',
      { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    saveState();
    if (results.length) render();
  }
  function riskBRL() {
    const v = PaperMacdCore.parseNumBR($('pmRisk').value);
    return isFinite(v) && v > 0 ? v : null;
  }
  function qtyFor(riskDist) {
    const r = riskBRL();
    if (!r || !riskDist) return null;
    return Math.floor(r / riskDist / 100) * 100;
  }
  function exportCsv() {
    const blob = new Blob(['\ufeff' +
      PaperMacdCore.toCsv(scopeResults())],
      { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = scope === 'oficial'
      ? 'paper-macd-varredura-oficial-20.csv'
      : scope === 'paralela'
        ? 'paper-macd-varredura-paralela-259.csv'
        : 'paper-macd-varredura-exploracao-259.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    $('pmAlert').textContent = 'CSV exportado com hash da regra ' +
      PaperMacdCore.RULE_HASH + '.';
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
    $('pmRefresh').disabled = true;
    const uni = universo259();
    const total = uni.length;
    /* oficiais primeiro: a validação aparece antes da exploração */
    const queue = [
      ...PaperMacdCore.RULE.universe,
      ...uni.map(x => x.t).filter(t => !OFFICIAL.has(t))];
    const out = [], errors = [];
    const prog = $('pmProgress'), bar = prog.querySelector('i');
    prog.hidden = false; bar.style.width = '0%';
    $('pmStatus').textContent = 'Buscando candles diários reais ' +
      '(Yahoo, delay ~15 min): 0/' + total + ' papéis…';
    let lastRender = 0;
    async function worker() {
      while (queue.length) {
        const ticker = queue.shift();
        try {
          const { bars, route } = await fetchTicker(ticker);
          const closed = PaperMacdCore.closedBars(bars, Date.now());
          const r = PaperMacdCore.processTicker(ticker, closed);
          const rp = PaperMacdCore.processTicker(ticker, closed,
            PaperMacdCore.PARALELA);
          r.par = { pending: rp.pending, open: rp.open,
            closed: rp.closed };
          r.route = route; r.rawBars = bars.length;
          out.push(r);
        } catch (e) {
          errors.push(ticker);
          out.push({ ticker, error: String(e.message || e),
            closed: [], par: { pending: null, open: null, closed: [] },
            funnel: { macdSignals: 0, passSweep: 0 } });
        }
        bar.style.width = Math.round(out.length / total * 100) + '%';
        $('pmStatus').textContent = 'Buscando… ' + out.length + '/' +
          total + ' papéis' + (errors.length
            ? ' · ' + errors.length + ' sem dado até aqui' : '');
        if (Date.now() - lastRender > 700 && out.length < total) {
          lastRender = Date.now();
          results = sortResults(out); render();
        }
      }
    }
    await Promise.all(Array.from({ length: 8 }, worker));
    results = sortResults(out);
    lastFetch = new Date(); cacheAt = lastFetch;
    fetching = false;
    $('pmRefresh').disabled = false;
    prog.hidden = true;
    const ok = out.filter(r => !r.error);
    const lastDate = ok.map(r => r.lastDate).filter(Boolean).sort().pop();
    $('pmStatus').innerHTML = (errors.length
      ? '⚠ ' + errors.length + ' de ' + total + ' papel(is) sem dados (' +
        esc(errors.slice(0, 12).join(', ')) +
        (errors.length > 12 ? '…' : '') + '). '
      : '') + 'Fonte Yahoo Finance · delay ~15 min · ' + ok.length +
      '/' + total + ' papéis · último fecho: <b>' +
      esc(lastDate || '—') + '</b> · atualizado às ' +
      lastFetch.toLocaleTimeString('pt-BR') +
      ' <button type="button" id="pmRetry" class="pm-btn small">' +
      'Atualizar</button>';
    const rb = $('pmRetry');
    if (rb) rb.onclick = refresh;
    saveState(); saveCache();
    render();
    const pendOf = out.filter(r => r.pending && OFFICIAL.has(r.ticker));
    const pendEx = out.filter(r => r.pending && !OFFICIAL.has(r.ticker));
    if (pendOf.length || pendEx.length)
      $('pmAlert').textContent = '🔔 Sinal pendente para a próxima ' +
        'abertura: ' +
        [pendOf.length ? 'oficial ' + pendOf.map(r => r.ticker).join(', ') : '',
         pendEx.length ? 'exploração ' + pendEx.map(r => r.ticker).join(', ') : '']
          .filter(Boolean).join(' · ') +
        ' (alerta só com a página aberta; nenhuma ordem real).';
    else if (!$('pmAlert').textContent.startsWith('⚠'))
      $('pmAlert').textContent = '';
    /* v46: alarme de paper novo compara com a base do aparelho */
    try {
      if (globalThis.FGPaperAlarme && FGPaperAlarme.onResults)
        FGPaperAlarme.onResults(out);
    } catch (e) {}
  }
  function sortResults(list) {
    const order = new Map(universo259().map((x, i) => [x.t, i]));
    return [...list].sort((a, b) =>
      (order.get(a.ticker) ?? 999) - (order.get(b.ticker) ?? 999));
  }

  function saveState() {
    try {
      localStorage.setItem(LS + 'state', JSON.stringify({
        hash: PaperMacdCore.RULE_HASH, savedAt: Date.now(),
        risk: $('pmRisk').value,
        summary: results.filter(r => OFFICIAL.has(r.ticker)).map(r => ({ ticker: r.ticker,
          lastDate: r.lastDate, error: r.error || null,
          pending: !!r.pending, open: !!r.open,
          closed: r.closed.length })) }));
      const par = results.filter(r => !r.error);
      const parClosed = par.flatMap(r => r.par ? r.par.closed : []);
      const pm = PaperMacdCore.metrics(parClosed);
      localStorage.setItem(LSP + 'state', JSON.stringify({
        hash: PaperMacdCore.RULE_HASH, savedAt: Date.now(),
        definicao: PaperMacdCore.PARALELA,
        placar: { fechadas: pm.n, netR: pm.netR, expNet: pm.expNet,
          win: pm.win, dd: pm.dd,
          abertas: par.filter(r => r.par && r.par.open).length,
          pendentes: par.filter(r => r.par && r.par.pending).length } }));
    } catch (e) {}
  }

  /* v47 — clicar/tocar num papel das listas abre o gráfico dele
     no diário (linhas do paper + linha Agora já vêm do módulo
     33-paper-grafico). O detalhe do universo vira botão ⓘ próprio,
     sem conflito com a navegação da linha. */
  function tickerBtn(ticker) {
    return '<button type="button" class="pm-tickerbtn" ' +
      'data-pm-chart="' + esc(ticker) + '" aria-label="Abrir ' +
      'gráfico de ' + esc(ticker) + ' no diário" title="Abrir ' +
      'gráfico de ' + esc(ticker) + ' no diário"><b>' +
      esc(ticker) + '</b></button>';
  }
  function rowAttrs(ticker) {
    return ' class="pm-rowlink" data-ticker="' + esc(ticker) +
      '" tabindex="0" title="Abrir gráfico de ' + esc(ticker) +
      ' no diário"';
  }
  function openChart(ticker) {
    ticker = String(ticker || '').toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!ticker) return;
    closePaper();
    if (typeof selectTicker === 'function') {
      /* diário: selectTicker aplica state.tf ao carregar */
      if (typeof state !== 'undefined' && state) state.tf = '1d';
      selectTicker(ticker);
    } else {
      location.search = '?ticker=' + encodeURIComponent(ticker);
    }
  }
  PaperMacdCore.openChart = openChart;
  function bindRowLinks() {
    if (!root || root._pmRowLinks) return;
    root._pmRowLinks = true;
    root.addEventListener('click', e => {
      const t = e.target;
      const detail = t.closest ? t.closest('[data-pm-detail]') : null;
      if (detail) {
        const row = detail.closest('tr');
        const d = row && row.nextElementSibling;
        if (d) {
          d.hidden = !d.hidden;
          detail.setAttribute('aria-expanded', String(!d.hidden));
        }
        return;
      }
      const btn = t.closest ? t.closest('[data-pm-chart]') : null;
      if (btn) { openChart(btn.getAttribute('data-pm-chart')); return; }
      if (t.closest && t.closest('button,a,input,select,textarea,' +
          'label')) return;
      const row = t.closest ? t.closest('.pm-rowlink') : null;
      if (row) openChart(row.getAttribute('data-ticker'));
    });
    root.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const row = e.target;
      if (!row || !row.classList ||
          !row.classList.contains('pm-rowlink')) return;
      e.preventDefault();
      openChart(row.getAttribute('data-ticker'));
    });
  }

  function render() {
    const scoped = scopeResults();
    const ok = scoped.filter(r => !r.error);
    const expl = scope === 'exploracao';
    const par = scope === 'paralela';
    $('pmScopeNote').textContent = par
      ? 'Validação paralela: os 259 líquidos, mesma regra congelada, ' +
        'contando só sinais do fecho de 29/12/2026 em diante. ' +
        'Acelera a amostra; a oficial dos 20 segue separada.'
      : expl
      ? 'Exploração: 259 líquidos (195 ações/units + 64 BDRs, volume ' +
        '≥ R$ 1 mi/dia). Não é a validação oficial — liquidez menor ' +
        'tem slippage real maior e BDR tem câmbio embutido.'
      : 'Oficial: os 20 líquidos da validação congelada. É este ' +
        'resultado que conta como prova para frente.';
    $('pmFunnelTitle').textContent = 'Funil do último fecho — ' +
      (par ? 'paralela (259)' : expl ? 'exploração (259)' : 'oficial (20)');
    $('pmMetricsTitle').textContent = par
      ? 'Resultado da validação paralela (259)'
      : expl
      ? 'Resultado da exploração (259) — não é a validação oficial'
      : 'Resultado do paper oficial (20) — validação';
    $('pmUniverseTitle').textContent = 'Universo — ' +
      (expl || par ? '259 líquidos incl. BDRs' : '20 líquidos oficiais') +
      ' (toque no papel p/ gráfico)';
    $('pmParCard').hidden = !par;
    const allClosed = ok.flatMap(r => r.closed);
    const m = PaperMacdCore.metrics(allClosed);
    const pend = ok.filter(r => r.pending);
    const open = ok.filter(r => r.open);
    const cross = ok.filter(r => r.crossToday);
    const sweep = ok.filter(r => r.sweepRecent);
    $('pmFunnel').innerHTML =
      '<div><b>' + ok.length + '</b><span>papéis com dados</span></div>' +
      '<div><b>' + cross.length + '</b><span>cruzaram MACD no último fecho</span></div>' +
      '<div><b>' + sweep.length + '</b><span>varredura recente (12)</span></div>' +
      '<div><b>' + pend.length + '</b><span>pendentes p/ próxima abertura</span></div>' +
      '<div><b>' + open.length + '</b><span>posições abertas</span></div>' +
      '<div><b>' + m.n + '</b><span>fechadas no paper</span></div>';
    $('pmMetrics').innerHTML =
      '<div><b>' + fmtR(m.netR) + '</b><span>R líquido total</span></div>' +
      '<div><b>' + fmtR(m.expNet) + '</b><span>expectativa/trade</span></div>' +
      '<div><b>' + (m.win == null ? '—' : fmt(m.win * 100, 1) + '%') +
        '</b><span>acerto</span></div>' +
      '<div><b>' + fmt(m.pf) + '</b><span>profit factor</span></div>' +
      '<div><b>' + fmtR(m.dd) + '</b><span>drawdown máx.</span></div>' +
      '<div><b>' + fmtR(m.grossR) + '</b><span>R bruto total</span></div>';
    drawCurve(m.curve);
    if (par) {
      const ps = PaperMacdCore.paralelaScore(allClosed, t =>
        OFFICIAL.has(t) ? 'oficiais' : metaDe(t).k === 'BDR' ? 'bdrs' : 'outras');
      const statusTxt = {
        'coletando': 'Coletando — julgamento só em 100 fechadas ' +
          '(30 só reprova, nunca aprova).',
        'passou-30-segue': 'Marco de 30: não reprovou (média das 30 ' +
          'primeiras ' + fmtR(ps.media30) + ' ≥ −0,25R). Segue ' +
          'coletando — 30 nunca aprova.',
        'reprovou-30': 'Marco de 30: REPROVOU (média das 30 primeiras ' +
          fmtR(ps.media30) + ' < −0,25R).',
        'reprovou-100': '100 fechadas: REPROVOU na régua (C1 ' +
          fmtR(ps.expNet) + '/op, C2 ' + fmtR(ps.expC2) + '/op).',
        'julgamento-100-pendente-controles': '100 fechadas: C1 e C2 ' +
          'passam; falta o excesso sobre controles para julgar.'
      }[ps.status];
      $('pmParStatus').textContent = statusTxt;
      $('pmParScore').innerHTML =
        '<div><b>' + ps.n + '/100</b><span>fechadas (julgamento)</span></div>' +
        '<div><b>' + fmtR(ps.netR) + '</b><span>R líquido acumulado (C1)</span></div>' +
        '<div><b>' + fmtR(ps.expNet) + '</b><span>R/op C1 (reprova &lt; +0,08R em 100)</span></div>' +
        '<div><b>' + fmtR(ps.expC2) + '</b><span>R/op C2 custo dobrado (reprova ≤ 0)</span></div>' +
        '<div><b>—</b><span>excesso sobre controles (reprova ≤ 0)</span></div>' +
        '<div><b>' + (ps.media30 == null ? ps.n + '/30' : fmtR(ps.media30)) +
          '</b><span>' + (ps.media30 == null
            ? 'fechadas até o marco de 30 (só reprova)'
            : 'média das 30 primeiras (reprova &lt; −0,25R)') + '</span></div>' +
        '<div><b>' + fmtR(ps.dd) + '</b><span>drawdown máx.</span></div>' +
        '<div><b>' + open.length + ' / ' + pend.length +
          '</b><span>abertas / pendentes</span></div>';
      const gRows = [['oficiais', '20 oficiais'], ['outras', 'Outras ações'],
        ['bdrs', 'BDRs']];
      $('pmParGroups').innerHTML = gRows.map(([k, label]) => {
        const g = ps.groups[k] || { n: 0, netR: 0, expNet: null };
        return '<tr><td>' + label + '</td><td>' + g.n + '</td><td>' +
          fmtR(g.netR) + '</td><td>' + fmtR(g.expNet) + '</td></tr>';
      }).join('');
    }

    $('pmPendingBody').innerHTML = pend.length ? pend.map(r => {
      const p = r.pending, q = qtyFor(1.5 * (p.atr || 0));
      return '<tr' + rowAttrs(r.ticker) + '><td>' +
        tickerBtn(r.ticker) + bdrBadge(r.ticker) + '</td><td>' + p.signalDate +
        '</td><td>' + fmt(p.signalClose) + '</td><td>abertura − 1,5×ATR (' +
        fmt(p.atr) + ')</td><td>' + (p.sweepDate || '—') + ' · ' +
        fmt(p.sweepLevel) + '</td><td>' + (q ? q + ' ações' : '—') +
        '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="pm-mut">Nenhum sinal ' +
      'pendente no último fecho.</td></tr>';

    $('pmOpenBody').innerHTML = open.length ? open.map(r => {
      const p = r.open, q = qtyFor(p.riskDist);
      const mtm = r.lastClose != null
        ? (r.lastClose - p.entry) / p.riskDist : null;
      const mtmPct = r.lastClose != null
        ? (r.lastClose / p.entry - 1) * 100 : null;
      return '<tr' + rowAttrs(r.ticker) + '><td>' +
        tickerBtn(r.ticker) + bdrBadge(r.ticker) + '</td><td>' + p.entryDate +
        '</td><td>' + fmt(p.entry) + '</td><td>' + fmt(p.stop) +
        '</td><td>' + fmt(p.target) + '</td><td>' + fmt(r.lastClose) +
        '</td><td class="' + (mtm >= 0 ? 'pm-pos' : 'pm-neg') + '">' +
        fmtR(mtm) + '</td><td class="' + (mtmPct >= 0 ? 'pm-pos' : 'pm-neg') +
        '">' + (mtmPct == null ? '—' : (mtmPct > 0 ? '+' : '') +
        fmt(mtmPct, 2) + '%') + '</td><td>' + (q ? q + ' ações' : '—') +
        '</td></tr>';
    }).join('') : '<tr><td colspan="9" class="pm-mut">Nenhuma posição ' +
      'aberta.</td></tr>';

    const sorted = [...allClosed].sort((a, b) => b.exitTime - a.exitTime);
    $('pmLogBody').innerHTML = sorted.length ? sorted.map(t =>
      '<tr><td><b>' + t.ticker + '</b></td><td>' + t.entryDate +
      '</td><td>' + fmt(t.entry) + '</td><td>' + t.exitDate +
      '</td><td>' + fmt(t.exit) + '</td><td>' + t.reason +
      (t.ambiguous ? ' (ambíguo)' : '') + '</td><td>' + t.barsHeld +
      '</td><td>' + fmtR(t.grossR) + '</td><td class="' +
      (t.netR >= 0 ? 'pm-pos' : 'pm-neg') + '">' + fmtR(t.netR) +
      '</td></tr>').join('')
      : '<tr><td colspan="9" class="pm-mut">Nenhum trade fechado ainda — ' +
        'o paper começou na primeira abertura após 25/12/2026. ' +
        'Histórico anterior é backtest, não entra aqui.</td></tr>';

    renderUniverse();
  }
  function bdrBadge(ticker) {
    return metaDe(ticker).k === 'BDR'
      ? ' <span class="pm-badge">BDR · câmbio</span>' : '';
  }
  function renderUniverse() {
    if (!$('pmUniverseBody')) return;
    const scoped = scopeResults();
    const rows = scoped.filter(r => {
      if (filterQ && !r.ticker.includes(filterQ) &&
          !metaDe(r.ticker).n.toUpperCase().includes(filterQ)) return false;
      if (filterState === 'aberta') return !!r.open;
      if (filterState === 'pendente') return !!r.pending;
      if (filterState === 'sem') return !r.open && !r.pending && !r.error;
      if (filterState === 'bdr') return metaDe(r.ticker).k === 'BDR';
      return true;
    });
    $('pmUniverseCount').textContent = 'Mostrando ' + rows.length +
      ' de ' + scoped.length + ' papéis carregados' +
      (cacheAt ? ' · dados de ' + cacheAt.toLocaleString('pt-BR') : '');
    $('pmUniverseBody').innerHTML = rows.length ? rows.map(r => {
      const meta = metaDe(r.ticker);
      const tipo = meta.k === 'BDR' ? 'BDR · câmbio' : meta.k;
      if (r.error) return '<tr' + rowAttrs(r.ticker) + '><td>' +
        tickerBtn(r.ticker) + '</td><td>' + tipo +
        '</td><td colspan="5" class="pm-neg">' +
        'sem dados: ' + esc(r.error) + '</td></tr>';
      const state = r.pending ? 'pendente' : r.open ? 'aberta'
        : r.crossToday && r.sweepRecent ? 'sinal (ocupado?)'
        : r.crossToday ? 'MACD cruzou, sem varredura'
        : r.sweepRecent ? 'varredura recente, sem cruzamento'
        : '—';
      return '<tr' + rowAttrs(r.ticker) + '><td>' +
        tickerBtn(r.ticker) +
        ' <button type="button" class="pm-detailbtn" ' +
        'data-pm-detail aria-expanded="false" aria-label="Detalhe ' +
        'de ' + esc(r.ticker) + '" title="Detalhe de ' +
        esc(r.ticker) + '">ⓘ</button>' +
        (OFFICIAL.has(r.ticker) && scope === 'exploracao'
          ? ' <span class="pm-badge oficial">oficial</span>' : '') +
        '</td><td>' + tipo + '</td><td>' +
        fmt(r.lastClose) + '</td><td>' + (r.macdAbove ? 'acima' : 'abaixo') +
        (r.crossToday ? ' · cruzou ↑' : '') + '</td><td>' +
        (r.sweepRecent ? 'sim · ' + (r.sweepDate || '') : 'não') +
        '</td><td>' + state + '</td><td>' + r.closed.length +
        '</td></tr><tr class="pm-detail" hidden><td colspan="7">' +
        detailHtml(r) + '</td></tr>';
    }).join('')
      : '<tr><td colspan="7" class="pm-mut">Nenhum papel bate com o ' +
        'filtro/busca.</td></tr>';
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
    const cv = $('pmCurve'), ctx = cv.getContext('2d');
    const w = cv.clientWidth || 600, h = 140;
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.scale(dpr, dpr);
    const light = document.body.classList.contains('chart-light');
    ctx.strokeStyle = light ? '#d5dbe8' : '#2a3350';
    ctx.beginPath(); ctx.moveTo(0, h - 20); ctx.lineTo(w, h - 20);
    ctx.stroke();
    if (curve.length < 2) {
      ctx.fillStyle = light ? '#5b657a' : '#8a94a8';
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
    ctx.fillStyle = light ? '#5b657a' : '#8a94a8';
    ctx.font = '11px system-ui';
    ctx.fillText(fmtR(max), 8, 14);
    ctx.fillText(fmtR(min), 8, h - 4);
  }

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', buildView);
  else buildView();
}
