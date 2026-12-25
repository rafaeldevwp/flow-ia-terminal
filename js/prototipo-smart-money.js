/* FlowGraph — protótipo Smart Money (SMC/ICT como hipótese de
   leitura de preço, sem prova de detectar instituições).
   Motor determinístico em OHLCV fechado, sem lookahead: toda marca
   tem pivot_time (candle-fonte) e known_time (candle em que passa a
   ser conhecida). Nada aqui é rotulado "institucional", não há
   narrativas sem regra falseável como sinal e nenhuma
   ordem real é enviada. Oficial v37 intacta; escrita só em
   proto-smart-money:. */
'use strict';

const SmartMoneyCore = (() => {
  const DEFAULTS = {
    kInt: 2,            /* pivô interno: conhecido 2 candles depois */
    kExt: 5,            /* pivô externo */
    eqAtr: 0.10,        /* equal highs/lows: tolerância × ATR */
    eqPct: 0.15,        /* ... e % do preço (as duas) */
    eqMinGap: 5,        /* candles mínimos entre pivôs iguais */
    sweepAtr: 0.05,     /* pavio além do nível p/ varredura */
    acceptAtr: 0.25,    /* fechamento além p/ aceitação imediata */
    dispRange: 1.2,     /* displacement: range × ATR */
    dispBody: 60,       /* displacement: corpo % do range */
    fvgMin: 0.05,       /* FVG mínimo × ATR */
    zoneExpire: 60,     /* candles até zona expirar */
    maxZones: 3,        /* zonas ativas exibidas por lado */
    costPct: 0.06,      /* custo % por lado (estratégia) */
    slipBps: 5          /* slippage bps por lado (estratégia) */
  };

  function parseNumBR(s) {
    if (typeof s === 'number') return s;
    s = String(s == null ? '' : s).trim().replace(/\s+/g, '');
    if (!s) return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const v = Number(s);
    return isFinite(v) ? v : NaN;
  }

  /* Limpeza de candles: o Yahoo ao vivo devolve null em OHLC/volume
     (feriado, candle sem negócio) e isFinite(null) é true — sem este
     filtro o null entrava na série e quebrava a análise inteira
     (defeito visto no aparelho em 25/12/2026). Só número de verdade,
     positivo; h/l normalizados; volume inválido vira 0. */
  function cleanBars(bars) {
    if (!Array.isArray(bars)) return [];
    const out = [];
    bars.forEach(b => {
      if (!b) return;
      const { t, o, h, l, c } = b;
      if (![t, o, h, l, c].every(v =>
          typeof v === 'number' && isFinite(v))) return;
      if (t <= 0 || o <= 0 || h <= 0 || l <= 0 || c <= 0) return;
      out.push({ t, o, c,
        h: Math.max(h, o, c), l: Math.min(l, o, c),
        v: typeof b.v === 'number' && isFinite(b.v) && b.v > 0
          ? b.v : 0 });
    });
    return out;
  }
  /* payload bruto do Yahoo chart -> candles limpos */
  function barsFromYahoo(json) {
    const res = json && json.chart && json.chart.result &&
      json.chart.result[0];
    if (!res || !Array.isArray(res.timestamp) ||
        !res.indicators || !res.indicators.quote ||
        !res.indicators.quote[0])
      throw new Error('sem candles');
    const q = res.indicators.quote[0];
    const bars = cleanBars(res.timestamp.map((t, i) => ({
      t, o: q.open && q.open[i], h: q.high && q.high[i],
      l: q.low && q.low[i], c: q.close && q.close[i],
      v: q.volume && q.volume[i] })));
    if (!bars.length) throw new Error('sem candles');
    return bars;
  }

  /* ATR14 (média simples do TR); atr[i] só é conhecido no fecho de i,
     decisões no candle i usam atr[i-1] ("até o candle anterior") */
  function atrSeries(bars, period) {
    const n = bars.length, out = new Array(n).fill(NaN);
    const tr = bars.map((b, i) => i === 0 ? b.h - b.l
      : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c),
        Math.abs(b.l - bars[i - 1].c)));
    let sum = 0;
    for (let i = 0; i < n; i++) {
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

  /* pivôs fractais (mesma regra da ferramenta Estrutura oficial):
     k candles de cada lado; pivô em i só é conhecido em i+k */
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

  function isDisplacement(bars, atr, i, dir, p) {
    const b = bars[i], range = b.h - b.l;
    if (range <= 0) return false;
    const a = atrPrev(atr, bars, i);
    const body = Math.abs(b.c - b.o);
    if (range < p.dispRange * a) return false;
    if (body < (p.dispBody / 100) * range) return false;
    if (dir > 0) return b.c > b.o && b.c >= b.l + 0.75 * range;
    return b.c < b.o && b.c <= b.h - 0.75 * range;
  }

  /* BOS/CHoCH/MSS sobre pivôs confirmados; rompimento só no fecho.
     MSS = CHoCH causado por candle de displacement. */
  function structure(bars, pivs, atr, p) {
    const byConfirm = new Map();
    pivs.forEach(pv => {
      if (!byConfirm.has(pv.knownIdx)) byConfirm.set(pv.knownIdx, []);
      byConfirm.get(pv.knownIdx).push(pv);
    });
    let trend = 0, swingHigh = null, swingLow = null;
    const events = [], swings = [];
    for (let i = 0; i < bars.length; i++) {
      (byConfirm.get(i) || []).forEach(pv => {
        swings.push(pv);
        if (pv.kind === 'high') {
          if (!swingHigh || pv.price >= swingHigh.price) swingHigh = pv;
          else if (trend === -1) swingHigh = pv;
        } else {
          if (!swingLow || pv.price <= swingLow.price) swingLow = pv;
          else if (trend === 1) swingLow = pv;
        }
      });
      const c = bars[i].c;
      if (swingHigh && c > swingHigh.price) {
        const disp = isDisplacement(bars, atr, i, 1, p);
        events.push({ type: trend === -1
            ? (disp ? 'MSS' : 'CHoCH') : 'BOS',
          dir: 1, level: swingHigh.price, pivotIdx: swingHigh.idx,
          breakIdx: i, knownIdx: i, displacement: disp });
        trend = 1; swingHigh = null;
      } else if (swingLow && c < swingLow.price) {
        const disp = isDisplacement(bars, atr, i, -1, p);
        events.push({ type: trend === 1
            ? (disp ? 'MSS' : 'CHoCH') : 'BOS',
          dir: -1, level: swingLow.price, pivotIdx: swingLow.idx,
          breakIdx: i, knownIdx: i, displacement: disp });
        trend = -1; swingLow = null;
      }
    }
    return { events, trend, swings };
  }

  /* equal highs/lows: pivôs do mesmo lado, ≥5 candles, dentro de
     0,10×ATR e 0,15%, sem fechamento além do nível entre eles */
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

  /* desfecho de um pool de liquidez a partir do candle seguinte ao
     known_time: varredura (pavio além + fecho de volta no mesmo ou
     no seguinte) × aceitação (2 fechos além ou fecho ≥0,25×ATR) */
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

  /* FVG de 3 candles ≥0,05×ATR; conhecido no fecho do 3º candle */
  function fvgScan(bars, atr, p) {
    const out = [];
    for (let i = 2; i < bars.length; i++) {
      const a = atrPrev(atr, bars, i);
      if (bars[i].l > bars[i - 2].h &&
          bars[i].l - bars[i - 2].h >= p.fvgMin * a)
        out.push({ kind: 'FVG', dir: 1, bottom: bars[i - 2].h,
          top: bars[i].l, idx: i - 1, knownIdx: i,
          sourceIdxs: [i - 2, i - 1, i] });
      if (bars[i].h < bars[i - 2].l &&
          bars[i - 2].l - bars[i].h >= p.fvgMin * a)
        out.push({ kind: 'FVG', dir: -1, bottom: bars[i].h,
          top: bars[i - 2].l, idx: i - 1, knownIdx: i,
          sourceIdxs: [i - 2, i - 1, i] });
    }
    return out;
  }

  /* OB: último candle contrário antes do displacement que causa
     BOS/MSS; zona = pavio completo desse candle */
  function obFromDisplacement(bars, ev) {
    const d = ev.breakIdx;
    for (let i = d - 1; i >= Math.max(0, d - 12); i--) {
      const b = bars[i];
      const contrary = ev.dir > 0 ? b.c < b.o : b.c > b.o;
      if (contrary)
        return { kind: 'OB', dir: ev.dir, bottom: b.l, top: b.h,
          idx: i, knownIdx: d, sourceIdxs: [i, d] };
    }
    return null;
  }

  /* ciclo de vida da zona a partir do candle seguinte ao known_time.
     FVG: mitigada em 50%, invalidada por fecho distal.
     OB: mitigada no toque, consumida em 50%, invalidada idem.
     Expira em zoneExpire candles. Devolve estado final + histórico. */
  function zoneLifecycle(bars, zone, p) {
    const mid = (zone.top + zone.bottom) / 2;
    const hist = [{ state: 'ativa', idx: zone.knownIdx }];
    let state = 'ativa', stateIdx = zone.knownIdx;
    const end = Math.min(bars.length - 1,
      zone.knownIdx + p.zoneExpire);
    for (let i = zone.knownIdx + 1; i <= end; i++) {
      const b = bars[i];
      const invalid = zone.dir > 0 ? b.c < zone.bottom
        : b.c > zone.top;
      if (invalid) {
        state = 'invalidada'; stateIdx = i;
        hist.push({ state, idx: i }); break;
      }
      const touched = zone.dir > 0 ? b.l <= zone.top : b.h >= zone.bottom;
      const half = zone.dir > 0 ? b.l <= mid : b.h >= mid;
      if (zone.kind === 'OB' && half && state !== 'consumida') {
        state = 'consumida'; stateIdx = i;
        hist.push({ state, idx: i });
      } else if (touched && state === 'ativa' &&
          (zone.kind === 'OB' || half)) {
        state = 'mitigada'; stateIdx = i;
        hist.push({ state, idx: i });
      }
      if (i === end && bars.length - 1 > end) {
        state = 'expirada'; stateIdx = i;
        hist.push({ state, idx: i });
      }
    }
    return { state, stateIdx, hist };
  }

  function premiumDiscount(bars, extPivs, upto) {
    const known = extPivs.filter(x => x.knownIdx <= upto);
    const highs = known.filter(x => x.kind === 'high');
    const lows = known.filter(x => x.kind === 'low');
    let hi, lo, fonte;
    if (highs.length && lows.length) {
      hi = highs[highs.length - 1].price;
      lo = lows[lows.length - 1].price;
      if (hi < lo) [hi, lo] = [lo, hi];
      fonte = 'range externo (últimos pivôs k=5 confirmados)';
    } else {
      const w = bars.slice(Math.max(0, upto - 59), upto + 1);
      hi = Math.max(...w.map(b => b.h));
      lo = Math.min(...w.map(b => b.l));
      fonte = 'range de 60 candles (sem pivô externo confirmado)';
    }
    const eq = (hi + lo) / 2;
    const last = bars[upto].c;
    const pos = hi > lo ? (last - lo) / (hi - lo) : 0.5;
    return { hi, lo, eq, pos,
      zone: pos < 0.45 ? 'discount' : pos > 0.55 ? 'premium'
        : 'equilibrium', fonte };
  }

  const fmtP = v => typeof v === 'number' && isFinite(v)
    ? v.toLocaleString('pt-BR',
      { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—';

  /* análise completa até o fim da série entregue (replay entrega a
     série truncada: marca só existe se knownIdx <= cursor) */
  function analyze(barsIn, params, tf) {
    const bars = cleanBars(barsIn);
    const p = Object.assign({}, DEFAULTS, params || {});
    const atr = atrSeries(bars, 14);
    const pivInt = pivots(bars, p.kInt);
    const pivExt = pivots(bars, p.kExt);
    const stInt = structure(bars, pivInt, atr, p);
    const stExt = structure(bars, pivExt, atr, p);
    const marks = [];
    let seq = 0;
    const add = m => { m.id = 'm' + (++seq); m.tf = tf || '';
      marks.push(m); return m; };

    /* estrutura externa + interna (só eventos; pivôs viram liquidez) */
    stExt.events.forEach(ev => add({ layer: 'estrutura',
      type: ev.type + ' externo', dir: ev.dir, idx: ev.pivotIdx,
      knownIdx: ev.knownIdx, price: ev.level, state: 'ativa',
      sourceIdxs: [ev.pivotIdx, ev.breakIdx],
      rule: 'Fecho além do pivô externo (k=' + p.kExt + ') em ' +
        fmtP(ev.level) + (ev.displacement ? ' com displacement' : ''),
      explain: ev.type === 'BOS'
        ? 'Rompimento a favor da tendência externa. Leitura de ' +
          'estrutura — não prova compra institucional.'
        : 'Primeiro rompimento contra a tendência externa' +
          (ev.type === 'MSS' ? ' com candle de deslocamento' : '') +
          '. Não prova compra institucional.' }));
    stInt.events.forEach(ev => add({ layer: 'estrutura',
      type: ev.type + ' interno', dir: ev.dir, idx: ev.pivotIdx,
      knownIdx: ev.knownIdx, price: ev.level, state: 'ativa',
      sourceIdxs: [ev.pivotIdx, ev.breakIdx],
      rule: 'Fecho além do pivô interno (k=' + p.kInt + ') em ' +
        fmtP(ev.level) + (ev.displacement ? ' com displacement' : ''),
      explain: 'Estrutura menor (gatilho). Não prova fluxo ' +
        'institucional.' }));

    /* liquidez: pools externos + equal highs/lows */
    const pools = [];
    pivExt.forEach(pv => pools.push({ kind: pv.kind, level: pv.price,
      knownIdx: pv.knownIdx, idx: pv.idx, equal: false,
      sourceIdxs: [pv.idx] }));
    equalLevels(bars, pivInt, atr, p).forEach(eq => pools.push({
      kind: eq.kind, level: eq.level, knownIdx: eq.knownIdx,
      idx: eq.pivots[0].idx, equal: true,
      sourceIdxs: eq.pivots.map(x => x.idx) }));
    pools.forEach(pool => {
      const oc = poolOutcome(bars, atr, pool, p);
      pool.outcome = oc;
      const side = pool.kind === 'high' ? 'buy-side' : 'sell-side';
      const state = !oc ? 'ativa'
        : oc.outcome === 'sweep' ? 'varrida'
        : oc.outcome === 'accept' ? 'aceita' : 'ativa';
      add({ layer: 'liquidez',
        type: (pool.equal ? 'Equal ' +
          (pool.kind === 'high' ? 'highs' : 'lows') + ' · ' : '') +
          'Liquidez ' + side,
        dir: pool.kind === 'high' ? -1 : 1, idx: pool.idx,
        knownIdx: pool.knownIdx, price: pool.level, state,
        stateIdx: oc ? oc.knownIdx : null,
        sourceIdxs: pool.sourceIdxs,
        rule: (pool.equal
          ? 'Pivôs iguais dentro de ' + p.eqAtr + '×ATR e ' +
            p.eqPct + '%, ≥' + p.eqMinGap + ' candles, sem fecho além'
          : 'Pivô externo confirmado (k=' + p.kExt + ')') +
          ' em ' + fmtP(pool.level),
        explain: 'Onde stops prováveis se acumulam pela leitura SMC. ' +
          'Hipótese de leitura — não prova ordem institucional ' +
          'naquele nível.' });
      if (oc && oc.outcome === 'sweep')
        add({ layer: 'varredura',
          type: 'Varredura ' + side, dir: pool.kind === 'high' ? -1 : 1,
          idx: oc.idx, knownIdx: oc.knownIdx, price: pool.level,
          extreme: oc.extreme, state: 'confirmada',
          sourceIdxs: pool.sourceIdxs.concat([oc.idx]),
          rule: 'Pavio ≥' + p.sweepAtr + '×ATR além de ' +
            fmtP(pool.level) + ' e fecho de volta dentro (mesmo ' +
            'candle ou seguinte)',
          explain: 'Preço buscou o nível e voltou: na hipótese SMC, ' +
            'stops foram acionados sem aceitação. Não prova compra ' +
            'institucional.' });
      if (oc && oc.outcome === 'accept')
        add({ layer: 'varredura',
          type: 'Aceitação além de ' + side,
          dir: pool.kind === 'high' ? 1 : -1,
          idx: oc.idx, knownIdx: oc.knownIdx, price: pool.level,
          state: 'confirmada',
          sourceIdxs: pool.sourceIdxs.concat([oc.idx]),
          rule: '2 fechos além de ' + fmtP(pool.level) +
            ' ou fecho ≥' + p.acceptAtr + '×ATR além',
          explain: 'Não foi varredura: o preço aceitou o outro lado ' +
            'do nível. Rompimento, não armadilha confirmada.' });
    });

    /* displacement isolado (sem BOS/MSS já marcado) */
    bars.forEach((b, i) => {
      [1, -1].forEach(dir => {
        if (!isDisplacement(bars, atr, i, dir, p)) return;
        const inEvent = stInt.events.some(ev =>
          ev.breakIdx === i && ev.dir === dir && ev.displacement);
        if (inEvent) return;
        add({ layer: 'displacement', type: 'Displacement ' +
            (dir > 0 ? 'altista' : 'baixista'),
          dir, idx: i, knownIdx: i, price: b.c, state: 'confirmada',
          sourceIdxs: [i],
          rule: 'Range ≥' + p.dispRange + '×ATR, corpo ≥' +
            p.dispBody + '%, fecho nos 25% extremos',
          explain: 'Candle de deslocamento forte. Sozinho não prova ' +
            'fluxo institucional; ganha peso se rompe estrutura.' });
      });
    });

    /* zonas FVG + OB, com inversão (IFVG/breaker) uma vez */
    const zones = [];
    fvgScan(bars, atr, p).forEach(z => zones.push(z));
    stInt.events.filter(ev => ev.displacement)
      .forEach(ev => { const ob = obFromDisplacement(bars, ev);
        if (ob) zones.push(ob); });
    const zoneMarks = [];
    zones.forEach(z => {
      const lc = zoneLifecycle(bars, z, p);
      z.state = lc.state; z.stateIdx = lc.stateIdx; z.hist = lc.hist;
      zoneMarks.push(add({ layer: z.kind === 'FVG' ? 'fvg' : 'ob',
        type: z.kind + (z.dir > 0 ? ' altista' : ' baixista'),
        dir: z.dir, idx: z.idx, knownIdx: z.knownIdx,
        zone: { top: z.top, bottom: z.bottom }, state: lc.state,
        stateIdx: lc.stateIdx, sourceIdxs: z.sourceIdxs,
        rule: z.kind === 'FVG'
          ? 'Gap de 3 candles ≥' + p.fvgMin + '×ATR entre ' +
            fmtP(z.bottom) + ' e ' + fmtP(z.top) +
            '; mitigada em 50%, invalidada por fecho distal, ' +
            'expira em ' + p.zoneExpire + ' candles'
          : 'Último candle contrário antes do displacement; zona ' +
            fmtP(z.bottom) + '–' + fmtP(z.top) +
            '; mitigada no toque, consumida em 50%, invalidada ' +
            'por fecho distal, expira em ' + p.zoneExpire + ' candles',
        explain: z.kind === 'FVG'
          ? 'Faixa que o preço atravessou rápido; retorno a ela é ' +
            'zona de observação, não suporte garantido.'
          : 'Candle anterior ao deslocamento; retorno à faixa é ' +
            'zona de observação, não prova de ordem institucional ' +
            'esperando ali.' }));
      if (lc.state === 'invalidada') {
        const inv = { kind: z.kind === 'FVG' ? 'IFVG' : 'Breaker',
          dir: -z.dir, top: z.top, bottom: z.bottom,
          idx: z.idx, knownIdx: lc.stateIdx,
          sourceIdxs: z.sourceIdxs.concat([lc.stateIdx]) };
        const lc2 = zoneLifecycle(bars, inv, p);
        inv.state = lc2.state; inv.stateIdx = lc2.stateIdx;
        inv.hist = lc2.hist; zones.push(inv);
        zoneMarks.push(add({ layer: 'ob',
          type: inv.kind + (inv.dir > 0 ? ' altista' : ' baixista'),
          dir: inv.dir, idx: inv.idx, knownIdx: inv.knownIdx,
          zone: { top: inv.top, bottom: inv.bottom },
          state: lc2.state, stateIdx: lc2.stateIdx,
          sourceIdxs: inv.sourceIdxs,
          rule: z.kind + ' invalidada por fecho distal vira zona ' +
            'invertida na mesma faixa',
          explain: 'A zona falhou e passa a ser lida ao contrário. ' +
            'Continua sendo hipótese, sem prova institucional.' }));
      }
    });

    const pd = bars.length
      ? premiumDiscount(bars, pivExt, bars.length - 1) : null;
    if (pd) add({ layer: 'premium',
      type: 'Premium/Discount: ' + pd.zone, dir: 0,
      idx: bars.length - 1, knownIdx: bars.length - 1,
      price: pd.eq, zone: { top: pd.hi, bottom: pd.lo },
      state: 'ativa', sourceIdxs: [bars.length - 1],
      rule: pd.fonte + '; equilibrium ' + fmtP(pd.eq) +
        '; posição ' + Math.round(pd.pos * 100) +
        '% do range (discount <45%, premium >55%)',
      explain: 'Onde o preço está dentro do range externo. ' +
        'Comprar em premium paga caro pelo mesmo risco; não é ' +
        'sinal sozinho.' });

    marks.sort((a, b) => a.knownIdx - b.knownIdx || a.idx - b.idx);
    return { marks, zones, pools, atr, pivInt, pivExt,
      eventsInt: stInt.events, eventsExt: stExt.events,
      trendInt: stInt.trend, trendExt: stExt.trend, premium: pd,
      params: p };
  }

  /* viés diário: HH/HL confirmado (k=5) + posição vs equilibrium
     de 60 sessões. Sem score: devolve os fatos e o conflito. */
  function biasDaily(dailyIn, params) {
    const daily = cleanBars(dailyIn);
    const p = Object.assign({}, DEFAULTS, params || {});
    if (!daily || daily.length < 70)
      return { bias: 0, label: 'sem histórico diário suficiente',
        facts: [] };
    const atr = atrSeries(daily, 14);
    const pivs = pivots(daily, p.kExt);
    const st = structure(daily, pivs, atr, p);
    const highs = pivs.filter(x => x.kind === 'high');
    const lows = pivs.filter(x => x.kind === 'low');
    const hh = highs.length >= 2 &&
      highs[highs.length - 1].price > highs[highs.length - 2].price;
    const hl = lows.length >= 2 &&
      lows[lows.length - 1].price > lows[lows.length - 2].price;
    const lh = highs.length >= 2 &&
      highs[highs.length - 1].price < highs[highs.length - 2].price;
    const ll = lows.length >= 2 &&
      lows[lows.length - 1].price < lows[lows.length - 2].price;
    const w = daily.slice(-60);
    const hi = Math.max(...w.map(b => b.h));
    const lo = Math.min(...w.map(b => b.l));
    const eq = (hi + lo) / 2;
    const last = daily[daily.length - 1].c;
    const facts = [
      'estrutura externa 1D: ' + (st.trend === 1 ? 'alta'
        : st.trend === -1 ? 'baixa' : 'indefinida'),
      'topos/fundos: ' + (hh && hl ? 'HH/HL' : lh && ll ? 'LH/LL'
        : 'mistos'),
      'fecho ' + fmtP(last) + (last > eq ? ' acima' : ' abaixo') +
        ' do equilibrium de 60 sessões (' + fmtP(eq) + ')'];
    let bias = 0;
    if (st.trend === 1 && hh && hl && last > eq) bias = 1;
    if (st.trend === -1 && lh && ll && last < eq) bias = -1;
    return { bias, trend: st.trend, hh, hl, lh, ll, eq, hi, lo,
      last, facts,
      label: bias === 1 ? 'comprador' : bias === -1 ? 'vendedor'
        : 'neutro/conflitante' };
  }

  const sessionKey = t => Math.floor((t - 3 * 3600) / 86400);

  /* estratégia congelável (hipótese): viés 1D + sweep 60m +
     displacement/MSS com FVG em até 6 candles; limite no topo do
     FVG (espelho: fundo), válido 12 candles; stop além do sweep;
     alvo menor entre liquidez externa e 2R, mínimo 1,5R;
     invalidação por fecho além do fundo do FVG; time-stop 10
     sessões; stop antes do alvo no mesmo candle; gap sai na
     abertura; custos/slippage declarados. */
  function strategy(bars60In, dailyIn, params) {
    const bars60 = cleanBars(bars60In), daily = cleanBars(dailyIn);
    const p = Object.assign({}, DEFAULTS, params || {});
    const funnel = { candles: bars60.length, vies: 0, sweeps: 0,
      displacementFvg: 0, alvoOk: 0, ordens: 0, fills: 0, trades: 0 };
    const trades = [];
    if (bars60.length < 80 || !daily || daily.length < 70) {
      const zero = { trades: 0, winRate: 0, netR: 0,
        profitFactor: 0, maxDD_R: 0 };
      return { funnel, trades, total: zero, treino: zero,
        foraAmostra: zero, note: 'histórico insuficiente',
        premissas: 'histórico insuficiente para testar' };
    }
    const an = analyze(bars60, p, '60m');
    const sweeps = an.marks.filter(m => m.layer === 'varredura' &&
      m.type.startsWith('Varredura'));
    const fvgs = an.zones.filter(z => z.kind === 'FVG');
    const dispEvents = an.eventsInt.filter(ev => ev.displacement &&
      (ev.type === 'MSS' || ev.type === 'BOS'));
    const extPools = an.pools.filter(pl => !pl.equal);
    let busyUntil = -1;

    sweeps.forEach(sw => {
      const dir = sw.dir; /* sweep sell-side => dir +1 */
      funnel.sweeps++;
      const bias = biasDaily(
        daily.filter(d => sessionKey(d.t) < sessionKey(
          bars60[sw.knownIdx].t)), p);
      if (bias.bias !== dir) return;
      funnel.vies++;
      if (sw.knownIdx <= busyUntil) return;
      const ev = dispEvents.find(e => e.dir === dir &&
        e.breakIdx > sw.knownIdx && e.breakIdx <= sw.knownIdx + 6);
      if (!ev) return;
      const fvg = fvgs.find(z => z.dir === dir &&
        z.knownIdx >= ev.breakIdx && z.knownIdx <= ev.breakIdx + 1);
      if (!fvg) return;
      funnel.displacementFvg++;
      const atrAt = atrPrev(an.atr, bars60, ev.breakIdx);
      const entry = dir > 0 ? fvg.top : fvg.bottom;
      const stop = dir > 0 ? sw.extreme - 0.10 * atrAt
        : sw.extreme + 0.10 * atrAt;
      const risk = Math.abs(entry - stop);
      if (risk <= 0 || risk < 0.2 * atrAt) return;
      const liq = extPools
        .filter(pl => pl.knownIdx <= ev.breakIdx &&
          (dir > 0 ? pl.kind === 'high' && pl.level > entry
                   : pl.kind === 'low' && pl.level < entry))
        .sort((a, b) => dir > 0 ? a.level - b.level
          : b.level - a.level)[0];
      let target = entry + dir * 2 * risk;
      if (liq) target = dir > 0 ? Math.min(target, liq.level)
        : Math.max(target, liq.level);
      if (Math.abs(target - entry) < 1.5 * risk) return;
      funnel.alvoOk++;
      funnel.ordens++;
      /* ordem limite válida 12 candles a partir do seguinte */
      let fillIdx = -1, fillPrice = entry;
      for (let i = fvg.knownIdx + 1;
           i <= Math.min(bars60.length - 1, fvg.knownIdx + 12); i++) {
        const b = bars60[i];
        const invalid = dir > 0 ? b.c < fvg.bottom : b.c > fvg.top;
        const touched = dir > 0 ? b.l <= entry : b.h >= entry;
        if (invalid) break; /* cancela sem fill, mesmo se tocou */
        if (touched) {
          fillIdx = i;
          fillPrice = dir > 0 ? Math.min(b.o, entry)
            : Math.max(b.o, entry);
          break;
        }
      }
      if (fillIdx < 0) return;
      funnel.fills++;
      const riskReal = Math.abs(fillPrice - stop);
      let exitIdx = -1, exitPrice = 0, reason = '';
      const entrySession = sessionKey(bars60[fillIdx].t);
      const sessions = new Set();
      for (let i = fillIdx + 1; i < bars60.length; i++) {
        const b = bars60[i];
        sessions.add(sessionKey(b.t));
        const gapStop = dir > 0 ? b.o <= stop : b.o >= stop;
        const gapTarget = dir > 0 ? b.o >= target : b.o <= target;
        if (gapStop) { exitIdx = i; exitPrice = b.o;
          reason = 'gap pelo stop'; break; }
        if (gapTarget) { exitIdx = i; exitPrice = b.o;
          reason = 'gap pelo alvo'; break; }
        const hitStop = dir > 0 ? b.l <= stop : b.h >= stop;
        const hitTarget = dir > 0 ? b.h >= target : b.l <= target;
        if (hitStop) { exitIdx = i; exitPrice = stop;
          reason = 'stop'; break; }
        if (hitTarget) { exitIdx = i; exitPrice = target;
          reason = 'alvo'; break; }
        if (dir > 0 ? b.c < fvg.bottom : b.c > fvg.top) {
          const nx = bars60[i + 1];
          exitIdx = nx ? i + 1 : i;
          exitPrice = nx ? nx.o : b.c;
          reason = 'invalidação FVG'; break;
        }
        if (sessions.size >= 10 && sessionKey(b.t) !== entrySession) {
          /* fecha no último candle da 10ª sessão */
          const nx = bars60[i + 1];
          if (!nx || sessionKey(nx.t) !== sessionKey(b.t)) {
            exitIdx = i; exitPrice = b.c; reason = 'time-stop';
            break;
          }
        }
      }
      if (exitIdx < 0) {
        exitIdx = bars60.length - 1;
        exitPrice = bars60[exitIdx].c;
        reason = 'fim dos dados (forçado)';
      }
      const grossR = dir * (exitPrice - fillPrice) / riskReal;
      const costR = ((fillPrice + exitPrice) *
        (p.costPct / 100 + p.slipBps / 10000)) / riskReal;
      trades.push({ dir, sweepIdx: sw.idx, signalIdx: ev.breakIdx,
        fvgKnownIdx: fvg.knownIdx, fillIdx, exitIdx, entry: fillPrice,
        stop, target, exit: exitPrice, reason,
        grossR, costR, netR: grossR - costR,
        entryT: bars60[fillIdx].t, exitT: bars60[exitIdx].t });
      busyUntil = exitIdx;
    });
    funnel.trades = trades.length;
    const cut = Math.floor(bars60.length * 0.7);
    const summarize = list => {
      const net = list.reduce((s, t) => s + t.netR, 0);
      const wins = list.filter(t => t.netR > 0);
      const gp = wins.reduce((s, t) => s + t.netR, 0);
      const gl = Math.abs(list.filter(t => t.netR <= 0)
        .reduce((s, t) => s + t.netR, 0));
      let peak = 0, acc = 0, dd = 0;
      list.forEach(t => { acc += t.netR; peak = Math.max(peak, acc);
        dd = Math.min(dd, acc - peak); });
      return { trades: list.length,
        winRate: list.length ? wins.length / list.length * 100 : 0,
        netR: net, profitFactor: gl > 0 ? gp / gl : (gp > 0 ? Infinity : 0),
        maxDD_R: dd };
    };
    return { funnel, trades,
      total: summarize(trades),
      treino: summarize(trades.filter(t => t.fillIdx < cut)),
      foraAmostra: summarize(trades.filter(t => t.fillIdx >= cut)),
      cutIdx: cut,
      premissas: 'limite no topo/fundo do FVG válido 12 candles; ' +
        'stop 0,10×ATR além do sweep; alvo menor entre liquidez ' +
        'externa e 2R (mínimo 1,5R); invalidação por fecho além ' +
        'do FVG; time-stop 10 sessões; stop antes do alvo no ' +
        'mesmo candle; gap sai na abertura; custo ' + p.costPct +
        '%/lado + slippage ' + p.slipBps + ' bps/lado' };
  }

  return { DEFAULTS, parseNumBR, cleanBars, barsFromYahoo,
    atrSeries, atrPrev, pivots,
    isDisplacement, structure, equalLevels, poolOutcome, fvgScan,
    obFromDisplacement, zoneLifecycle, premiumDiscount, analyze,
    biasDaily, strategy, sessionKey };
})();
if (typeof globalThis !== 'undefined')
  globalThis.SmartMoneyCore = SmartMoneyCore;

/* ---------- interface do protótipo ---------- */
if (typeof document !== 'undefined') {
  const C = SmartMoneyCore;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (v, d = 2) => isFinite(v) ? v.toLocaleString('pt-BR',
    { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
  const fmtDate = t => new Date(t * 1000).toLocaleString('pt-BR',
    { day: '2-digit', month: '2-digit', year: '2-digit',
      hour: '2-digit', minute: '2-digit' });
  const state = { ticker: 'PETR4', tf: '60m', bars: [], daily: [],
    fonte: '', analysis: null, bias: null, params: { ...C.DEFAULTS },
    viewEnd: 0, viewCount: 130, replay: false, cursor: 0,
    playing: null, selected: null, highlight: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(
      'proto-smart-money:prefs') || 'null');
    if (saved) {
      if (saved.tema) document.documentElement.dataset.theme = saved.tema;
      if (saved.ticker) { state.ticker = saved.ticker;
        $('ticker').value = saved.ticker; }
      if (saved.tf) { state.tf = saved.tf; $('tf').value = saved.tf; }
      if (saved.layers) document.querySelectorAll('[data-layer]')
        .forEach(el => { el.checked = !!saved.layers[el.dataset.layer]; });
    }
  } catch (e) {}
  function savePrefs() {
    try {
      const layers = {};
      document.querySelectorAll('[data-layer]')
        .forEach(el => { layers[el.dataset.layer] = el.checked; });
      localStorage.setItem('proto-smart-money:prefs', JSON.stringify({
        tema: document.documentElement.dataset.theme,
        ticker: state.ticker, tf: state.tf, layers }));
    } catch (e) {}
  }
  function syncTemaBtn() {
    $('temaBtn').textContent =
      document.documentElement.dataset.theme === 'claro'
        ? '🌙 Escuro' : '☀️ Claro';
  }
  $('temaBtn').onclick = () => {
    const d = document.documentElement;
    d.dataset.theme = d.dataset.theme === 'claro' ? 'escuro' : 'claro';
    syncTemaBtn(); savePrefs(); draw();
  };
  syncTemaBtn();

  function setErr(el, msg) {
    el.classList.toggle('invalid', !!msg);
    const e = el.closest('.fld')?.querySelector('.ferr');
    if (e) { e.hidden = !msg; e.textContent = msg || ''; }
  }
  function showError(msg, retry) {
    $('errorBox').hidden = !msg;
    $('formError').textContent = msg || '';
    $('retryBtn').hidden = !retry;
  }
  function readParams() {
    const fields = [['pEqAtr', 'eqAtr', 'Equal ×ATR', 0.01, 1],
      ['pSweepAtr', 'sweepAtr', 'Varredura ×ATR', 0.01, 1],
      ['pDispRange', 'dispRange', 'Displacement ×ATR', 0.5, 3],
      ['pFvgMin', 'fvgMin', 'FVG mínimo ×ATR', 0.01, 1],
      ['pCostPct', 'costPct', 'Custo %/lado', 0, 5],
      ['pSlipBps', 'slipBps', 'Slippage bps', 0, 200]];
    const out = { ...C.DEFAULTS }, errs = [];
    fields.forEach(([id, key, label, min, max]) => {
      const el = $(id), v = C.parseNumBR(el.value);
      if (!isFinite(v) || v < min || v > max) {
        setErr(el, label + ': digite um número entre ' +
          String(min).replace('.', ',') + ' e ' +
          String(max).replace('.', ',') + ' (aceita vírgula).');
        errs.push(label);
      } else { setErr(el, ''); out[key] = v; }
    });
    return { params: out, errs };
  }

  function toWeekly(bars) {
    const out = []; let cur = null, key = null;
    bars.forEach(b => {
      const d = new Date(b.t * 1000);
      const monday = new Date(Date.UTC(d.getUTCFullYear(),
        d.getUTCMonth(), d.getUTCDate() -
        ((d.getUTCDay() + 6) % 7)));
      const k = monday.getTime();
      if (k !== key) { key = k; cur = { ...b }; out.push(cur); }
      else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l);
        cur.c = b.c; cur.v += b.v; }
    });
    return out;
  }
  function barsFromSnapshot(series, tf) {
    const rows = (series && series[tf === '1wk' ? '1d' : tf]) || [];
    const bars = C.cleanBars(rows.map(r => Array.isArray(r)
      ? { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }
      : null));
    return tf === '1wk' ? toWeekly(bars) : bars;
  }
  function fetchLive(ticker, tf) {
    const interval = tf === '1wk' ? '1d' : tf;
    const range = tf === '15m' || tf === '30m' ? '1mo'
      : tf === '60m' ? '1y' : '5y';
    const inner = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
      encodeURIComponent(ticker + '.SA') + '?interval=' + interval +
      '&range=' + range + '&includePrePost=false';
    const url = 'https://flow-ia-dados.rafadibike.workers.dev/?url=' +
      encodeURIComponent(inner);
    const ctrl = typeof AbortController !== 'undefined'
      ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
      .then(r => { if (timer) clearTimeout(timer);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json(); })
      /* barsFromYahoo descarta candle com null (feriado/sem negócio):
         isFinite(null) é true e o null quebrava a análise no aparelho */
      .then(json => C.barsFromYahoo(json));
  }
  function loadData(ticker, tf) {
    return fetch('data-pro/' + ticker + '.json')
      .then(r => { if (!r.ok) throw new Error('fora do snapshot');
        return r.json(); })
      .then(d => {
        const bars = barsFromSnapshot(d.series, tf);
        const daily = barsFromSnapshot(d.series, '1d');
        if (bars.length < 40) throw new Error('poucos candles');
        return Promise.all([
            fetchLive(ticker, tf === '1d' || tf === '1wk' ? '1d' : tf),
            fetchLive(ticker, '1d').catch(() => null)])
          .then(([live, liveDaily]) => {
            const liveBars = tf === '1wk' ? toWeekly(live) : live;
            const useLive = liveBars.length > bars.length;
            return { bars: useLive ? liveBars : bars,
              daily: liveDaily && liveDaily.length > daily.length
                ? liveDaily : daily,
              fonte: (useLive
                ? 'Yahoo via proxy próprio (delay ~15 min)'
                : 'snapshot Yahoo de ' +
                  String(d.generatedAt || '').slice(0, 10) +
                  ' (delay ~15 min na coleta)') };
          })
          .catch(() => ({ bars, daily,
            fonte: 'snapshot Yahoo de ' +
              String(d.generatedAt || '').slice(0, 10) +
              ' (delay ~15 min na coleta)' }));
      })
      .catch(() => Promise.all([fetchLive(ticker, tf),
          fetchLive(ticker, '1d')])
        .then(([b, daily]) => ({
          bars: tf === '1wk' ? toWeekly(b) : b, daily,
          fonte: 'Yahoo via proxy próprio, delay ~15 min' })));
  }

  const layerOn = name => {
    const el = document.querySelector('[data-layer="' + name + '"]');
    return !el || el.checked;
  };
  function visibleBars() {
    return state.replay ? state.bars.slice(0, state.cursor + 1)
      : state.bars;
  }
  function recompute() {
    const bars = visibleBars();
    state.analysis = C.analyze(bars, state.params, state.tf);
    state.bias = C.biasDaily(state.daily, state.params);
    renderBias(); renderMarks(); draw(); checkAlerts();
  }
  function renderBias() {
    const b = state.bias, an = state.analysis;
    if (!b || !an) return;
    const trig = an.trendInt === 1 ? 'alta'
      : an.trendInt === -1 ? 'baixa' : 'indefinida';
    const conflict = (b.bias === 1 && an.trendInt === -1) ||
      (b.bias === -1 && an.trendInt === 1);
    $('biasInfo').textContent = 'Viés 1D: ' + b.label + ' (' +
      b.facts.join(' · ') + ') · gatilho ' + state.tf + ': ' + trig +
      (conflict ? ' · ⚠ conflito viés × gatilho' : '') +
      ' · premium/discount: ' + (an.premium ? an.premium.zone +
        ' (' + Math.round(an.premium.pos * 100) + '% do range)' : '—');
    $('chartTitle').textContent = state.ticker + ' · ' + state.tf +
      (state.replay ? ' · replay até ' +
        fmtDate(state.bars[state.cursor].t) : '');
  }
  function renderMarks() {
    const an = state.analysis; if (!an) return;
    const stateF = $('stateFilter').value;
    const list = an.marks.filter(m => layerOn(m.layer) &&
      (!stateF || m.state === stateF));
    $('marksCount').textContent = '— ' + list.length + ' de ' +
      an.marks.length + ' (camadas ligadas)';
    const recent = list.slice(-60).reverse();
    $('marks').innerHTML = recent.map(m =>
      '<button type="button" class="mark' +
      (state.selected === m.id ? ' sel' : '') + '" data-mark="' +
      m.id + '"><span class="mh"><span class="mt">' + esc(m.type) +
      '</span><span class="ms ' + esc(m.state) + '">' + esc(m.state) +
      '</span></span><p>' + esc(m.rule) + '</p><p>conhecida em ' +
      fmtDate(state.bars[m.knownIdx] ? state.bars[m.knownIdx].t : 0) +
      ' · TF ' + esc(m.tf) + '</p></button>').join('') ||
      '<p class="info">Nenhuma marca com esses filtros.</p>';
    document.querySelectorAll('[data-mark]').forEach(el => {
      el.onclick = () => selectMark(el.dataset.mark);
    });
  }
  function selectMark(id) {
    const m = state.analysis.marks.find(x => x.id === id);
    if (!m) return;
    state.selected = id;
    state.highlight = m.sourceIdxs.slice();
    if (!state.replay) {
      state.viewEnd = Math.min(state.bars.length,
        Math.max(m.knownIdx + 8, state.viewCount));
    }
    const d = $('markDetail');
    d.hidden = false;
    d.innerHTML = '<h3>' + esc(m.type) + ' · ' + esc(m.state) +
      '</h3><p><b>Regra:</b> ' + esc(m.rule) + '</p><p>' +
      esc(m.explain) + '</p><p class="mut">Candles-fonte destacados ' +
      'no gráfico · conhecida em ' +
      fmtDate(state.bars[m.knownIdx].t) + ' (known_time) · TF ' +
      esc(m.tf) + '</p>';
    renderMarks(); draw();
    d.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function checkAlerts() {
    const banner = $('alertBanner');
    if (!$('alertsOn').checked || state.replay || !state.analysis) {
      banner.hidden = true; return;
    }
    const bars = state.bars, last = bars.length - 1;
    const price = bars[last].c;
    const atr = C.atrPrev(state.analysis.atr, bars, last);
    const msgs = [];
    state.analysis.marks.forEach(m => {
      if (m.knownIdx === last && m.layer !== 'premium')
        msgs.push('nova marca: ' + m.type);
      if ((m.state === 'ativa') && m.price != null &&
          Math.abs(price - m.price) <= 0.5 * atr &&
          (m.layer === 'liquidez'))
        msgs.push('preço a ≤0,5×ATR de ' + m.type + ' em ' +
          fmt(m.price));
    });
    banner.hidden = !msgs.length;
    banner.textContent = msgs.length
      ? '🔔 ' + msgs.slice(0, 3).join(' · ') +
        ' — alerta só com a página aberta, dado com delay ~15 min.'
      : '';
  }

  function draw() {
    const canvas = $('chart');
    if (!canvas || !state.bars.length || !state.analysis) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = document.documentElement.dataset.theme !== 'claro';
    const col = { up: dark ? '#34d399' : '#059669',
      down: dark ? '#f87171' : '#dc2626',
      grid: dark ? 'rgba(148,163,184,.14)' : 'rgba(100,116,139,.18)',
      text: dark ? '#8a94a6' : '#5b6b7c',
      zoneUp: dark ? 'rgba(52,211,153,.16)' : 'rgba(5,150,105,.14)',
      zoneDn: dark ? 'rgba(248,113,113,.16)' : 'rgba(220,38,38,.12)',
      liq: dark ? '#fbbf24' : '#b45309',
      accent: dark ? '#22d3ee' : '#0891b2' };
    const bars = visibleBars();
    const end = state.replay ? bars.length
      : Math.min(bars.length, state.viewEnd || bars.length);
    const start = Math.max(0, end - state.viewCount);
    const view = bars.slice(start, end);
    if (!view.length) return;
    let hi = Math.max(...view.map(b => b.h));
    let lo = Math.min(...view.map(b => b.l));
    const pad = (hi - lo) * 0.08 || 1; hi += pad; lo -= pad;
    const axisW = 54, plotW = W - axisW;
    const X = i => (i - start + 0.5) * plotW / view.length;
    const Y = v => H - (v - lo) / (hi - lo) * H;
    const cw = Math.max(1, plotW / view.length * 0.62);
    ctx.clearRect(0, 0, W, H);
    ctx.font = '11px system-ui,sans-serif';
    for (let g = 0; g <= 4; g++) {
      const v = lo + (hi - lo) * g / 4, y = Y(v);
      ctx.strokeStyle = col.grid; ctx.beginPath();
      ctx.moveTo(0, y); ctx.lineTo(plotW, y); ctx.stroke();
      ctx.fillStyle = col.text; ctx.textAlign = 'left';
      ctx.fillText(fmt(v), plotW + 6,
        Math.max(11, Math.min(H - 14, y + 4)));
    }
    const an = state.analysis;
    /* premium/discount discreto */
    if (layerOn('premium') && an.premium) {
      const pd = an.premium;
      ctx.fillStyle = dark ? 'rgba(248,113,113,.05)'
        : 'rgba(220,38,38,.05)';
      ctx.fillRect(0, Y(pd.hi), plotW, Y(pd.eq) - Y(pd.hi));
      ctx.fillStyle = dark ? 'rgba(52,211,153,.05)'
        : 'rgba(5,150,105,.05)';
      ctx.fillRect(0, Y(pd.eq), plotW, Y(pd.lo) - Y(pd.eq));
      ctx.strokeStyle = col.text; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(0, Y(pd.eq));
      ctx.lineTo(plotW, Y(pd.eq)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col.text; ctx.textAlign = 'left';
      ctx.fillText('premium', 6, Math.max(12, Y(pd.hi) + 12));
      ctx.fillText('discount', 6, Math.min(H - 6, Y(pd.lo) - 6));
    }
    /* zonas: máx. 3 ativas por lado + selecionada */
    const zoneMarks = an.marks.filter(m => m.zone &&
      (m.layer === 'fvg' || m.layer === 'ob') && layerOn(m.layer));
    const active = zoneMarks.filter(m => m.state === 'ativa' ||
      m.state === 'mitigada');
    const chosen = [];
    [1, -1].forEach(dir => {
      chosen.push(...active.filter(m => m.dir === dir)
        .slice(-state.params.maxZones));
    });
    zoneMarks.forEach(m => {
      if (!chosen.includes(m) && state.selected !== m.id) return;
      if (m.knownIdx >= end) return;
      const x0 = Math.max(0, X(m.knownIdx));
      ctx.fillStyle = m.dir > 0 ? col.zoneUp : col.zoneDn;
      ctx.fillRect(x0, Y(m.zone.top), plotW - x0,
        Math.max(2, Y(m.zone.bottom) - Y(m.zone.top)));
      ctx.fillStyle = m.dir > 0 ? col.up : col.down;
      ctx.textAlign = 'left';
      ctx.fillText(m.type.split(' ')[0], x0 + 4,
        Math.max(11, Y(m.zone.top) - 3));
    });
    /* liquidez: linhas dos pools ativos/varridos recentes */
    if (layerOn('liquidez')) {
      an.marks.filter(m => m.layer === 'liquidez' &&
          m.knownIdx < end && m.idx >= start - 40)
        .slice(-10).forEach(m => {
          const y = Y(m.price);
          if (y < 0 || y > H) return;
          ctx.strokeStyle = col.liq;
          ctx.globalAlpha = m.state === 'ativa' ? 0.85 : 0.35;
          ctx.setLineDash([5, 4]); ctx.beginPath();
          ctx.moveTo(Math.max(0, X(m.idx)), y);
          ctx.lineTo(plotW, y); ctx.stroke(); ctx.setLineDash([]);
          ctx.globalAlpha = 1; ctx.fillStyle = col.liq;
          ctx.fillText(m.type.includes('Equal') ? 'EQH/L' : 'LIQ',
            Math.max(4, X(m.idx)), y - 4);
        });
    }
    /* candles */
    view.forEach((b, vi) => {
      const i = start + vi, x = X(i);
      const up = b.c >= b.o;
      ctx.strokeStyle = up ? col.up : col.down;
      ctx.fillStyle = up ? col.up : col.down;
      ctx.beginPath(); ctx.moveTo(x, Y(b.h)); ctx.lineTo(x, Y(b.l));
      ctx.stroke();
      const y1 = Y(Math.max(b.o, b.c)), y2 = Y(Math.min(b.o, b.c));
      ctx.fillRect(x - cw / 2, y1, cw, Math.max(1, y2 - y1));
      if (state.highlight.includes(i)) {
        ctx.strokeStyle = col.accent; ctx.lineWidth = 1.6;
        ctx.strokeRect(x - cw / 2 - 2, Y(b.h) - 3, cw + 4,
          Y(b.l) - Y(b.h) + 6);
        ctx.lineWidth = 1;
      }
    });
    /* eventos de estrutura/varredura/displacement */
    const labelXs = [];
    const label = (m, text, color, above) => {
      if (m.knownIdx < start || m.knownIdx >= end) return;
      const x = X(m.knownIdx);
      if (labelXs.some(lx => Math.abs(lx - x) < 44)) return;
      labelXs.push(x);
      const y = above ? Y(bars[m.knownIdx].h) - 8
        : Y(bars[m.knownIdx].l) + 16;
      ctx.fillStyle = color; ctx.textAlign = 'center';
      ctx.font = '700 10px system-ui,sans-serif';
      ctx.fillText(text, Math.max(24, Math.min(plotW - 24, x)),
        Math.max(11, Math.min(H - 4, y)));
      ctx.font = '11px system-ui,sans-serif';
    };
    if (layerOn('estrutura'))
      an.marks.filter(m => m.layer === 'estrutura')
        .slice(-14).forEach(m => label(m,
          m.type.split(' ')[0] + (m.dir > 0 ? '↑' : '↓'),
          m.dir > 0 ? col.up : col.down, m.dir > 0));
    if (layerOn('varredura'))
      an.marks.filter(m => m.layer === 'varredura')
        .slice(-10).forEach(m => label(m,
          m.type.startsWith('Varredura') ? 'SWEEP' : 'ACEITA',
          col.liq, m.dir < 0));
    if (layerOn('displacement'))
      an.marks.filter(m => m.layer === 'displacement')
        .slice(-10).forEach(m => label(m, 'DISP',
          col.accent, m.dir > 0));
    /* eixo de datas */
    ctx.fillStyle = col.text; ctx.textAlign = 'center';
    [0, Math.floor(view.length / 2), view.length - 1].forEach(vi => {
      if (view[vi]) ctx.fillText(fmtDate(view[vi].t).slice(0, 8),
        Math.max(30, Math.min(plotW - 30, X(start + vi))), H - 4);
    });
    canvas.dataset.rendered = String(view.length);
    canvas.dataset.marks = String(an.marks.length);
  }

  async function load() {
    const ticker = $('ticker').value.trim().toUpperCase()
      .replace(/\.SA$/, '');
    if (!/^[A-Z0-9]{4,8}$/.test(ticker)) {
      setErr($('ticker'), 'Papel: digite um código como PETR4.');
      showError('Não carregou — confira o papel.');
      return;
    }
    setErr($('ticker'), ''); showError('');
    state.ticker = ticker; state.tf = $('tf').value;
    $('loadBtn').disabled = true;
    $('dataInfo').textContent = 'Carregando ' + ticker + ' ' +
      state.tf + '…';
    try {
      const r = await loadData(ticker, state.tf);
      state.bars = r.bars; state.daily = r.daily; state.fonte = r.fonte;
      state.viewEnd = r.bars.length; state.selected = null;
      state.highlight = []; $('markDetail').hidden = true;
      if (state.replay) setCursor(Math.min(state.cursor,
        r.bars.length - 1));
      $('dataInfo').textContent = ticker + ' · ' + state.tf + ' · ' +
        r.bars.length + ' candles fechados (' +
        fmtDate(r.bars[0].t) + ' a ' +
        fmtDate(r.bars[r.bars.length - 1].t) + ') · fonte: ' +
        r.fonte + '.';
      savePrefs(); recompute();
    } catch (e) {
      /* nunca tela quebrada nem erro cru de JS: mensagem clara,
         tentar de novo, e o gráfico anterior fica onde estava */
      showError('Não carregou ' + ticker + ' agora (fonte de dados ' +
        'indisponível ou código sem histórico). Confira o papel ou ' +
        'toque em Tentar de novo.', true);
      $('dataInfo').textContent = state.bars.length
        ? 'Mantendo os dados anteriores de ' + state.ticker + '.'
        : 'Sem dados para ' + ticker + ' ainda.';
    } finally { $('loadBtn').disabled = false; }
  }
  $('loadBtn').onclick = load;
  $('retryBtn').onclick = load;
  $('ticker').addEventListener('keydown', e => {
    if (e.key === 'Enter') load();
  });
  $('tf').onchange = load;
  document.querySelectorAll('[data-layer]').forEach(el => {
    el.onchange = () => { savePrefs(); renderMarks(); draw(); };
  });
  $('stateFilter').onchange = renderMarks;
  $('alertsOn').onchange = checkAlerts;
  $('applyParams').onclick = () => {
    const r = readParams();
    if (r.errs.length) {
      showError('Não aplicou — confira: ' + r.errs.join(', ') + '.');
      return;
    }
    showError(''); state.params = r.params;
    $('dataInfo').textContent += ' Parâmetros aplicados (nova ' +
      'versão da regra).';
    recompute();
  };

  /* replay fiel: série truncada no cursor */
  function setCursor(v) {
    state.cursor = Math.max(30, Math.min(state.bars.length - 1, v));
    $('cursor').max = state.bars.length - 1;
    $('cursor').value = state.cursor;
    $('cursorInfo').textContent = 'candle ' + (state.cursor + 1) +
      '/' + state.bars.length + ' · ' +
      fmtDate(state.bars[state.cursor].t);
    if (state.replay) recompute();
  }
  $('replayToggle').onclick = () => {
    state.replay = !state.replay;
    $('replayCtrls').hidden = !state.replay;
    $('replayToggle').textContent = state.replay
      ? '⏪ Sair do replay' : '⏪ Replay';
    if (state.replay) setCursor(Math.max(30,
      state.bars.length - 31));
    else { stopPlay(); recompute(); }
  };
  function stopPlay() {
    if (state.playing) { clearInterval(state.playing);
      state.playing = null; $('playBtn').textContent = '▶'; }
  }
  $('stepFwd').onclick = () => setCursor(state.cursor + 1);
  $('stepBack').onclick = () => setCursor(state.cursor - 1);
  $('stepFwd10').onclick = () => setCursor(state.cursor + 10);
  $('stepBack10').onclick = () => setCursor(state.cursor - 10);
  $('cursor').oninput = e => setCursor(Number(e.target.value));
  $('playBtn').onclick = () => {
    if (state.playing) { stopPlay(); return; }
    $('playBtn').textContent = '⏸';
    state.playing = setInterval(() => {
      if (state.cursor >= state.bars.length - 1) { stopPlay(); return; }
      setCursor(state.cursor + 1);
    }, 450);
  };
  /* arrastar para navegar (fora do replay) */
  let drag = null;
  const canvas = $('chart');
  canvas.addEventListener('pointerdown', e => {
    drag = { x: e.clientX, end: state.viewEnd };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag || state.replay) return;
    const per = canvas.clientWidth / state.viewCount;
    const shift = Math.round((drag.x - e.clientX) / Math.max(1, per));
    state.viewEnd = Math.max(state.viewCount,
      Math.min(state.bars.length, drag.end + shift));
    draw();
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  window.addEventListener('resize', draw);

  $('runStrategy').onclick = async () => {
    const r = readParams();
    if (r.errs.length) {
      showError('Não executou — confira: ' + r.errs.join(', ') + '.');
      $('stratStatus').textContent = 'Não executou: campo inválido.';
      return;
    }
    showError(''); state.params = r.params;
    $('runStrategy').disabled = true;
    $('stratStatus').textContent = 'Carregando 60m + diário de ' +
      state.ticker + ' e rodando…';
    try {
      const data = await loadData(state.ticker, '60m');
      const res = C.strategy(data.bars, data.daily, state.params);
      const f = res.funnel;
      const row = (nome, m) => '<tr><td>' + nome + '</td><td>' +
        m.trades + '</td><td>' + fmt(m.winRate, 1) + '%</td><td class="' +
        (m.netR >= 0 ? 'pos' : 'neg') + '">' + fmt(m.netR) +
        'R</td><td>' + (isFinite(m.profitFactor)
          ? fmt(m.profitFactor) : '∞') + '</td><td>' +
        fmt(m.maxDD_R) + 'R</td></tr>';
      $('stratStatus').textContent = state.ticker + ' 60m · ' +
        data.bars.length + ' candles · fonte: ' + data.fonte + '.';
      $('stratResult').innerHTML =
        '<div class="funnel"><span>candles ' + f.candles +
        '</span><span>varreduras ' + f.sweeps +
        '</span><span>com viés 1D ' + f.vies +
        '</span><span>displacement+FVG ' +
        f.displacementFvg + '</span><span>alvo ≥1,5R ' + f.alvoOk +
        '</span><span>ordens ' + f.ordens + '</span><span>fills ' +
        f.fills + '</span><span>trades ' + f.trades + '</span></div>' +
        '<div class="tableWrap"><table><thead><tr><th>Trecho</th>' +
        '<th>Trades</th><th>Acerto</th><th>Líquido</th>' +
        '<th>Profit factor</th><th>DD máx</th></tr></thead><tbody>' +
        row('Total', res.total) + row('Treino (70%)', res.treino) +
        row('Fora da amostra (30%)', res.foraAmostra) +
        '</tbody></table></div>' +
        (res.trades.length
          ? '<div class="tableWrap"><table><thead><tr><th>Lado</th>' +
            '<th>Entrada</th><th>Saída</th><th>Motivo</th><th>Líquido</th>' +
            '</tr></thead><tbody>' + res.trades.map(t =>
              '<tr><td>' + (t.dir > 0 ? 'compra' : 'venda') +
              '</td><td>' + fmtDate(t.entryT) + ' · ' + fmt(t.entry) +
              '</td><td>' + fmtDate(t.exitT) + ' · ' + fmt(t.exit) +
              '</td><td>' + esc(t.reason) + '</td><td class="' +
              (t.netR >= 0 ? 'pos' : 'neg') + '">' + fmt(t.netR) +
              'R</td></tr>').join('') + '</tbody></table></div>'
          : '<p class="info">Nenhum trade: o funil acima mostra em ' +
            'que filtro os sinais morreram. Amostra curta não valida ' +
            'nem invalida a hipótese.</p>') +
        '<p class="mut">Premissas: ' + esc(res.premissas) +
        '. Seleção no mesmo período não é validação; o teste que ' +
        'falta é paper daqui para frente sem mudar a regra.</p>';
    } catch (e) {
      $('stratStatus').textContent = 'Não executou: fonte de dados ' +
        'indisponível agora. Tente de novo em instantes.';
      showError('Não executou a estratégia agora (dados ' +
        'indisponíveis). Toque em Tentar de novo.', true);
    } finally { $('runStrategy').disabled = false; }
  };

  fetch('data-pro/index.json').then(r => r.ok ? r.json() : null)
    .then(idx => {
      const list = Array.isArray(idx) ? idx
        : (idx && (idx.tickers || Object.keys(idx))) || [];
      $('tickers').innerHTML = list.slice(0, 400)
        .map(t => '<option value="' +
          esc(typeof t === 'string' ? t : t.ticker) + '">').join('');
    }).catch(() => {});
  load();
}
