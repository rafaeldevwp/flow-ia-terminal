/* FlowGraph v38 — Smart Money oficial (promovido do protótipo
   corrigido em 25/12/2026, a pedido do usuário: "Implemente").
   SMC/ICT como hipótese de leitura de preço em candles fechados,
   sem prova de detectar instituições e sem ordem real. Motor
   determinístico sem lookahead idêntico ao protótipo: toda marca
   tem pivot_time e known_time; candle null do Yahoo ao vivo é
   descartado na entrada (causa da quebra no aparelho). Ferramenta
   no menu lateral junto de liquidez/estrutura/agressão, começando
   desligada e enxuta, ligada ao papel/TF atuais. Escrita só em
   flowgraph:smart-money:. */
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

/* ---------- ferramenta oficial: menu lateral + painel + desenho ---------- */
if (typeof document !== 'undefined' && typeof state !== 'undefined') {
  const SMC = SmartMoneyCore;
  const SM_LAYERS = [
    ['estrutura', 'Estrutura'], ['liquidez', 'Liquidez'],
    ['varredura', 'Varredura'], ['displacement', 'Displacement'],
    ['fvg', 'FVG'], ['ob', 'OB/Breaker'],
    ['premium', 'Premium/Discount']];
  const SM_DEFAULT_LAYERS = { estrutura: true, liquidez: true,
    varredura: true, displacement: false, fvg: true, ob: true,
    premium: true };
  state.smartMoney = { on: false, layers: { ...SM_DEFAULT_LAYERS },
    params: { ...SMC.DEFAULTS }, alerts: false, panelOpen: false,
    selected: null, highlight: [] };
  let smCacheKey = '', smResult = null, smBias = null,
    smDailyCache = {}, smDailyLoading = {}, smAlertSeen = '',
    smMarksKey = '', smStratBusy = false;
  const smEsc = s => String(s == null ? '' : s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const smIsReplay = () =>
    document.body.classList.contains('pp-replaying');
  const smTfLabel = tf => ({ '15m': '15m', '30m': '30m', '60m': '60m',
    '1d': '1D', '1wk': '1S' })[tf] || tf;
  const smNumBR = v => String(v).replace('.', ',');

  function saveSmartMoneyPrefs() {
    try {
      localStorage.setItem('flowgraph:smart-money:prefs',
        JSON.stringify({ on: !!state.smartMoney.on,
          layers: state.smartMoney.layers,
          params: state.smartMoney.params,
          alerts: !!state.smartMoney.alerts,
          panelOpen: !!state.smartMoney.panelOpen }));
    } catch (e) {}
  }
  function loadSmartMoneyPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(
        'flowgraph:smart-money:prefs') || 'null');
      if (!p || typeof p !== 'object') return;
      /* prefs migradas do protótipo trazem tema/papel/TF próprios:
         oficial manda nesses; camadas são aproveitadas */
      if (typeof p.on === 'boolean') state.smartMoney.on = p.on;
      if (p.layers && typeof p.layers === 'object')
        SM_LAYERS.forEach(([k]) => {
          if (typeof p.layers[k] === 'boolean')
            state.smartMoney.layers[k] = p.layers[k];
        });
      if (p.params && typeof p.params === 'object')
        Object.keys(SMC.DEFAULTS).forEach(k => {
          if (typeof p.params[k] === 'number' && isFinite(p.params[k]))
            state.smartMoney.params[k] = p.params[k];
        });
      if (typeof p.alerts === 'boolean')
        state.smartMoney.alerts = p.alerts;
      if (typeof p.panelOpen === 'boolean')
        state.smartMoney.panelOpen = p.panelOpen;
    } catch (e) {}
  }

  function smartMoneyStyle() {
    if (document.getElementById('smStyle')) return;
    const st = document.createElement('style');
    st.id = 'smStyle';
    st.textContent =
      '#smRailBtn{position:relative}' +
      '#smRailBtn.on{color:#A78BFA}' +
      '#smRailBtn.on::after{content:"";position:absolute;right:3px;top:3px;' +
      'width:6px;height:6px;border-radius:50%;background:#A78BFA}' +
      '#smPanel{position:absolute;left:10px;bottom:10px;z-index:11;' +
      'max-width:min(430px,calc(100% - 20px));overflow-y:auto;' +
      'border-radius:12px;border:1px solid var(--line);' +
      'background:color-mix(in srgb,var(--panel) 88%,transparent);' +
      'backdrop-filter:blur(8px);color:var(--txt);' +
      'font:400 11.5px/1.5 Inter,sans-serif;' +
      'box-shadow:0 8px 24px rgba(0,0,0,.22)}' +
      '#smPanel[hidden]{display:none}' +
      '#smPanelHead{display:flex;align-items:center;gap:7px;width:100%;' +
      'border:0;background:none;color:var(--txt);cursor:pointer;' +
      'font:600 11.5px Inter,sans-serif;padding:0 12px;min-height:34px;' +
      'text-align:left}' +
      '#smPanelHead .sm-chev{margin-left:auto;color:var(--mut);' +
      'font-size:13px}' +
      '#smBiasLine{color:var(--mut);font-weight:600;overflow:hidden;' +
      'text-overflow:ellipsis;white-space:nowrap}' +
      '#smPanelBody{padding:0 12px 10px}' +
      '#smPanelBody p{margin:0 0 8px;color:var(--mut)}' +
      '#smPanel .sm-layers{display:flex;flex-wrap:wrap;gap:4px 12px;' +
      'margin:0 0 8px}' +
      '#smPanel .sm-layers label{display:inline-flex;align-items:center;' +
      'gap:5px;min-height:32px;cursor:pointer;color:var(--txt)}' +
      '#smPanel .sm-layers input{width:16px;height:16px;' +
      'accent-color:#A78BFA}' +
      '#smPanel details{margin:0 0 8px}' +
      '#smPanel summary{cursor:pointer;min-height:32px;display:flex;' +
      'align-items:center;font-weight:600;color:var(--txt)}' +
      '#smPanel .sm-params{display:grid;' +
      'grid-template-columns:1fr 1fr;gap:6px 10px;margin:6px 0}' +
      '#smPanel .sm-fld{display:flex;flex-direction:column;gap:2px;' +
      'color:var(--mut);font-size:11px}' +
      '#smPanel .sm-fld input{min-height:40px;border-radius:8px;' +
      'border:1px solid var(--line);background:var(--panel2);' +
      'color:var(--txt);padding:0 9px;font:600 12px Inter,sans-serif;' +
      'width:100%;box-sizing:border-box}' +
      '#smPanel .sm-fld input.invalid{border-color:#F43F5E}' +
      '#smPanel .sm-ferr{color:#FB7185;font-size:11px}' +
      '#smPanel .sm-btn{min-height:44px;border-radius:999px;' +
      'border:1px solid #A78BFA;background:transparent;color:#A78BFA;' +
      'font:700 12px Inter,sans-serif;padding:0 16px;cursor:pointer}' +
      '#smPanel .sm-btn.primary{background:#A78BFA;color:#1E1033}' +
      '#smPanel .sm-btn:disabled{opacity:.5;cursor:default}' +
      '#smPanel .sm-error{color:#FB7185;margin:6px 0}' +
      '#smPanel .sm-alert{color:#FBBF24;margin:6px 0}' +
      '#smPanel .sm-marks{display:flex;flex-direction:column;gap:6px;' +
      'max-height:240px;overflow-y:auto;margin-top:6px}' +
      '#smPanel .sm-mark{text-align:left;border:1px solid var(--line);' +
      'border-radius:10px;background:var(--panel2);color:var(--txt);' +
      'padding:8px 10px;cursor:pointer;font:400 11.5px/1.45 Inter,sans-serif}' +
      '#smPanel .sm-mark.sel{border-color:#A78BFA}' +
      '#smPanel .sm-mark .mh{display:flex;gap:8px;align-items:center}' +
      '#smPanel .sm-mark .mt{font-weight:700}' +
      '#smPanel .sm-mark .ms{margin-left:auto;color:var(--mut);' +
      'font-size:10.5px;font-weight:700;text-transform:uppercase}' +
      '#smPanel .sm-mark p{margin:3px 0 0}' +
      '#smPanel .sm-detail{border:1px solid #A78BFA;border-radius:10px;' +
      'padding:8px 10px;margin:8px 0}' +
      '#smPanel .sm-detail h3{margin:0 0 4px;font-size:12.5px}' +
      '#smPanel .sm-funnel{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}' +
      '#smPanel .sm-funnel span{border:1px solid var(--line);' +
      'border-radius:999px;padding:2px 8px;color:var(--mut);' +
      'font-size:11px;font-weight:600}' +
      '#smPanel .sm-tablewrap{overflow-x:auto;margin:6px 0}' +
      '#smPanel table{border-collapse:collapse;width:100%;' +
      'font-size:11.5px}' +
      '#smPanel th,#smPanel td{padding:4px 6px;text-align:right;' +
      'border-bottom:1px solid var(--line);white-space:nowrap}' +
      '#smPanel th:first-child,#smPanel td:first-child{text-align:left}' +
      '#smPanel .pos{color:#34D399}#smPanel .neg{color:#FB7185}' +
      '#smPanel .sm-row{display:flex;align-items:center;gap:8px;' +
      'flex-wrap:wrap;margin:6px 0}' +
      '#smPanel select{min-height:40px}' +
      '@media(max-width:900px){' +
      '#smRailBtn{width:40px;height:44px;min-height:44px}' +
      '#smPanel{left:62px;right:8px;max-width:min(430px,calc(100% - 70px))}' +
      '#smPanelHead{min-height:44px}' +
      '#smPanel .sm-layers label{min-height:40px}' +
      '#smPanel .sm-params{grid-template-columns:1fr 1fr}}';
    document.head.appendChild(st);
  }

  function smartMoneyPanel() {
    let panel = document.getElementById('smPanel');
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'smPanel'; panel.hidden = true;
    const p = state.smartMoney.params;
    const paramFld = (id, label, val) =>
      '<label class="sm-fld"><span>' + label + '</span>' +
      '<input id="' + id + '" inputmode="decimal" value="' +
      smNumBR(val) + '"><span class="sm-ferr" hidden></span></label>';
    panel.innerHTML =
      '<button id="smPanelHead" aria-expanded="false" ' +
      'aria-label="Painel Smart Money">' +
      '<span>◆ Smart Money</span>' +
      '<span id="smBiasLine"></span>' +
      '<span class="sm-chev" aria-hidden="true">⌄</span></button>' +
      '<div id="smPanelBody" hidden>' +
      '<p>SMC/ICT como <b>hipótese de leitura de preço</b> em candles ' +
      'fechados — estrutura, liquidez, varredura, displacement, FVG, ' +
      'OB/breaker e premium/discount, cada marca com a regra que a ' +
      'gerou e o candle em que passou a ser conhecida (known_time). ' +
      '<b>Não prova compra institucional.</b> Sem ordem real.</p>' +
      '<p id="smBiasFull"></p>' +
      '<div class="sm-layers" role="group" aria-label="Camadas">' +
      SM_LAYERS.map(([k, label]) =>
        '<label><input type="checkbox" data-sm-layer="' + k + '"' +
        (state.smartMoney.layers[k] ? ' checked' : '') + '> ' +
        label + '</label>').join('') +
      '<label><input type="checkbox" id="smAlerts"' +
      (state.smartMoney.alerts ? ' checked' : '') +
      '> Alertas (página aberta)</label></div>' +
      '<p id="smAlertBanner" class="sm-alert" role="status" hidden></p>' +
      '<details class="sm-params-box">' +
      '<summary>Parâmetros congelados (aceita vírgula)</summary>' +
      '<div class="sm-params">' +
      paramFld('smPEqAtr', 'Equal: tolerância ×ATR', p.eqAtr) +
      paramFld('smPSweepAtr', 'Varredura: pavio ×ATR', p.sweepAtr) +
      paramFld('smPDispRange', 'Displacement: range ×ATR', p.dispRange) +
      paramFld('smPFvgMin', 'FVG mínimo ×ATR', p.fvgMin) +
      paramFld('smPCostPct', 'Custo %/lado (estratégia)', p.costPct) +
      paramFld('smPSlipBps', 'Slippage bps/lado', p.slipBps) +
      '</div>' +
      '<p>Pivô interno k=2 (conhecido 2 candles depois), externo ' +
      'k=5; ATR14 até o candle anterior; equal ≤0,15% e ≥5 candles; ' +
      'aceitação 2 fechos ou ≥0,25×ATR; displacement corpo ≥60% e ' +
      'fecho nos 25% extremos; zonas expiram em 60 candles; máx. 3 ' +
      'zonas ativas/lado no desenho. Mudar parâmetro cria outra ' +
      'versão da regra — o resultado anterior não vale para ela.</p>' +
      '<button class="sm-btn" id="smApplyParams" type="button">' +
      'Aplicar parâmetros</button></details>' +
      '<div id="smError" class="sm-error" role="alert" hidden></div>' +
      '<button class="sm-btn" id="smRetry" type="button" hidden>' +
      'Tentar de novo</button>' +
      '<div id="smMarkDetail" class="sm-detail" hidden></div>' +
      '<div class="sm-row"><b>Marcas</b><span id="smMarksCount"></span>' +
      '<label>Estado <select id="smStateFilter" ' +
      'aria-label="Filtrar marcas por estado">' +
      '<option value="">Todos</option><option value="ativa">Ativa</option>' +
      '<option value="confirmada">Confirmada</option>' +
      '<option value="varrida">Varrida</option>' +
      '<option value="aceita">Aceita</option>' +
      '<option value="mitigada">Mitigada</option>' +
      '<option value="consumida">Consumida</option>' +
      '<option value="invalidada">Invalidada</option>' +
      '<option value="expirada">Expirada</option></select></label></div>' +
      '<div id="smMarks" class="sm-marks"></div>' +
      '<details class="sm-strat-box"><summary>Estratégia congelável ' +
      '(hipótese)</summary>' +
      '<p>Viés 1D HH/HL acima do equilibrium de 60 sessões + ' +
      'varredura de sell-side no 60m + displacement/MSS com FVG em ' +
      'até 6 candles; limite no topo do FVG válido 12 candles; stop ' +
      '0,10×ATR além da varredura; alvo menor entre liquidez externa ' +
      'e 2R (mínimo 1,5R); invalidação por fecho além do FVG; ' +
      'time-stop 10 sessões; espelho vendedor. Sem promessa: funil ' +
      'e resultado com treino/fora da amostra.</p>' +
      '<button class="sm-btn primary" id="smRunStrategy" ' +
      'type="button">Rodar teste da estratégia (60m)</button>' +
      '<p id="smStratStatus"></p><div id="smStratResult"></div>' +
      '</details>' +
      '<p>Não detecta instituição, não usa book/tick/agressão e não ' +
      'implementa killzone, silver bullet, Judas swing, AMD nem ' +
      'inducement como sinal. A validação que falta é paper daqui ' +
      'para frente, sem mudar a regra.</p>' +
      '</div>';
    const wrap = document.getElementById('wrap');
    if (wrap) wrap.appendChild(panel);
    panel.querySelector('#smPanelHead').onclick = () => {
      state.smartMoney.panelOpen = !state.smartMoney.panelOpen;
      saveSmartMoneyPrefs(); syncSmartMoneyPanel(); smResize();
    };
    panel.querySelectorAll('[data-sm-layer]').forEach(el => {
      el.onchange = () => {
        state.smartMoney.layers[el.dataset.smLayer] = el.checked;
        saveSmartMoneyPrefs(); smMarksKey = '';
        syncSmartMoneyPanel(); draw();
      };
    });
    panel.querySelector('#smAlerts').onchange = e => {
      state.smartMoney.alerts = e.target.checked;
      smAlertSeen = ''; saveSmartMoneyPrefs(); smCheckAlerts();
    };
    panel.querySelector('#smStateFilter').onchange = () => {
      smMarksKey = ''; syncSmartMoneyPanel();
    };
    panel.querySelector('#smApplyParams').onclick = () => {
      const r = smReadParams();
      if (r.errs.length) {
        smShowError('Não aplicou — confira: ' + r.errs.join(', ') + '.');
        return;
      }
      smShowError(''); state.smartMoney.params = r.params;
      smCacheKey = ''; saveSmartMoneyPrefs();
      if (typeof showToast === 'function')
        showToast('Smart Money: parâmetros aplicados (nova versão ' +
          'da regra).');
      draw();
    };
    panel.querySelector('#smRetry').onclick = () => {
      smShowError(''); smDailyCache = {}; ensureSmDaily(true);
      draw();
    };
    panel.querySelector('#smRunStrategy').onclick = smRunStrategy;
    return panel;
  }

  function smResize() {
    if (typeof resize === 'function') resize(); else draw();
  }
  function smShowError(msg, retry) {
    const box = document.getElementById('smError');
    const btn = document.getElementById('smRetry');
    if (box) { box.hidden = !msg; box.textContent = msg || ''; }
    if (btn) btn.hidden = !retry;
  }
  function smSetErr(el, msg) {
    el.classList.toggle('invalid', !!msg);
    const e = el.closest('.sm-fld') &&
      el.closest('.sm-fld').querySelector('.sm-ferr');
    if (e) { e.hidden = !msg; e.textContent = msg || ''; }
  }
  function smReadParams() {
    const fields = [['smPEqAtr', 'eqAtr', 'Equal ×ATR', 0.01, 1],
      ['smPSweepAtr', 'sweepAtr', 'Varredura ×ATR', 0.01, 1],
      ['smPDispRange', 'dispRange', 'Displacement ×ATR', 0.5, 3],
      ['smPFvgMin', 'fvgMin', 'FVG mínimo ×ATR', 0.01, 1],
      ['smPCostPct', 'costPct', 'Custo %/lado', 0, 5],
      ['smPSlipBps', 'slipBps', 'Slippage bps', 0, 200]];
    const out = { ...state.smartMoney.params }, errs = [];
    fields.forEach(([id, key, label, min, max]) => {
      const el = document.getElementById(id);
      if (!el) return;
      const v = SMC.parseNumBR(el.value);
      if (!isFinite(v) || v < min || v > max) {
        smSetErr(el, label + ': digite um número entre ' +
          smNumBR(min) + ' e ' + smNumBR(max) + ' (aceita vírgula).');
        errs.push(label);
      } else { smSetErr(el, ''); out[key] = v; }
    });
    return { params: out, errs };
  }

  /* dados diários p/ viés: série já carregada, snapshot ou proxy —
     candle null do Yahoo é descartado pelo motor (cleanBars) */
  function smDailyFromState() {
    if (state.tf === '1d' && state.bars.length)
      return SMC.cleanBars(state.bars);
    if (state.data && state.data.series &&
        state.data.ticker === state.ticker) {
      const rows = state.data.series['1d'] || [];
      const bars = SMC.cleanBars(rows.map(r => Array.isArray(r)
        ? { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }
        : null));
      if (bars.length) return bars;
    }
    return smDailyCache[state.ticker] || [];
  }
  function smFetchLive(ticker, tf) {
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
      .then(json => SMC.barsFromYahoo(json));
  }
  function smSnapshotBars(ticker, tf) {
    return fetch('data-pro/' + ticker + '.json')
      .then(r => { if (!r.ok) throw new Error('fora do snapshot');
        return r.json(); })
      .then(d => {
        const rows = (d.series && d.series[tf]) || [];
        const bars = SMC.cleanBars(rows.map(r => Array.isArray(r)
          ? { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }
          : null));
        return { bars, fonte: 'snapshot Yahoo de ' +
          String(d.generatedAt || '').slice(0, 10) +
          ' (delay ~15 min na coleta)' };
      });
  }
  function smLoadSeries(ticker, tf) {
    return smSnapshotBars(ticker, tf).then(snap =>
      smFetchLive(ticker, tf).then(live =>
        live.length > snap.bars.length
          ? { bars: live,
              fonte: 'Yahoo via proxy próprio (delay ~15 min)' }
          : snap).catch(() => snap))
      .catch(() => smFetchLive(ticker, tf).then(bars =>
        ({ bars, fonte: 'Yahoo via proxy próprio, delay ~15 min' })));
  }
  function ensureSmDaily(force) {
    const ticker = state.ticker;
    if (!state.smartMoney.on || smDailyLoading[ticker]) return;
    if (!force && smDailyFromState().length >= 70) return;
    smDailyLoading[ticker] = true;
    smLoadSeries(ticker, '1d').then(out => {
      smDailyCache[ticker] = out.bars;
      smCacheKey = '';
      if (state.smartMoney.on && state.ticker === ticker) draw();
    }).catch(() => {
      if (state.smartMoney.on && state.ticker === ticker)
        smShowError('Viés diário indisponível agora (fonte de dados ' +
          'fora do ar). As marcas do gráfico seguem; toque em ' +
          'Tentar de novo.', true);
    }).finally(() => { smDailyLoading[ticker] = false; });
  }

  function smartMoneyResult() {
    const bars = SMC.cleanBars(state.bars);
    if (!bars.length) return null;
    const last = bars[bars.length - 1];
    const daily = smDailyFromState();
    const key = [state.ticker, state.tf, bars.length, last.t, last.c,
      daily.length, daily.length ? daily[daily.length - 1].t : 0,
      smIsReplay() ? 'replay' : 'live',
      JSON.stringify(state.smartMoney.params)].join('|');
    if (key !== smCacheKey) {
      smCacheKey = key;
      smResult = SMC.analyze(bars, state.smartMoney.params, state.tf);
      smResult.bars = bars;
      /* no replay, viés só com sessões anteriores ao cursor:
         nada do futuro entra na leitura */
      const dailyForBias = smIsReplay()
        ? daily.filter(d =>
            SMC.sessionKey(d.t) < SMC.sessionKey(last.t))
        : daily;
      smBias = SMC.biasDaily(dailyForBias, state.smartMoney.params);
      smMarksKey = '';
      smCheckAlerts();
    }
    return smResult;
  }

  function smBiasText() {
    if (!smBias || !smResult) return '';
    const trig = smResult.trendInt === 1 ? 'alta'
      : smResult.trendInt === -1 ? 'baixa' : 'indefinida';
    const conflict = (smBias.bias === 1 && smResult.trendInt === -1) ||
      (smBias.bias === -1 && smResult.trendInt === 1);
    return { trig, conflict,
      short: 'viés 1D ' + smBias.label + ' · gatilho ' +
        smTfLabel(state.tf) + ' ' + trig +
        (conflict ? ' · ⚠ conflito' : ''),
      full: 'Viés 1D: ' + smBias.label + ' (' +
        smBias.facts.join(' · ') + ') · gatilho ' +
        smTfLabel(state.tf) + ': ' + trig +
        (conflict ? ' · ⚠ conflito viés × gatilho' : '') +
        ' · premium/discount: ' + (smResult.premium
          ? smResult.premium.zone + ' (' +
            Math.round(smResult.premium.pos * 100) + '% do range)'
          : '—') +
        (smIsReplay() ? ' · replay: marcas só no known_time, ' +
          'viés com sessões anteriores ao cursor' : '') };
  }

  function syncSmartMoneyPanel() {
    const panel = smartMoneyPanel();
    panel.hidden = !state.smartMoney.on;
    /* faixa de ferramentas: empurra o gráfico, nunca cobre TF/preço */
    const strip = document.getElementById('fgToolStrip');
    if (strip) {
      if (panel.parentNode !== strip) strip.appendChild(panel);
      strip.classList.toggle('on',
        ['liqPanel', 'structPanel', 'aggPanel', 'smPanel']
          .some(id => { const el = document.getElementById(id);
            return el && !el.hidden; }));
    }
    panel.querySelector('#smPanelHead')
      .setAttribute('aria-expanded',
        String(state.smartMoney.panelOpen));
    panel.querySelector('#smPanelBody').hidden =
      !state.smartMoney.panelOpen;
    panel.querySelector('.sm-chev').textContent =
      state.smartMoney.panelOpen ? '⌃' : '⌄';
    const btn = document.getElementById('smRailBtn');
    if (btn) {
      btn.classList.toggle('on', state.smartMoney.on);
      btn.setAttribute('aria-pressed', String(state.smartMoney.on));
    }
    if (!state.smartMoney.on) return;
    const bt = smBiasText();
    const line = document.getElementById('smBiasLine');
    if (line) line.textContent = bt ? '· ' + bt.short : '';
    const full = document.getElementById('smBiasFull');
    if (full) full.textContent = bt ? bt.full : '';
    smRenderMarks();
  }

  function smRenderMarks() {
    const box = document.getElementById('smMarks');
    if (!box || !smResult) return;
    const filterEl = document.getElementById('smStateFilter');
    const stateF = filterEl ? filterEl.value : '';
    const key = smCacheKey + '|' + stateF + '|' +
      JSON.stringify(state.smartMoney.layers) + '|' +
      state.smartMoney.selected;
    if (key === smMarksKey) return;
    smMarksKey = key;
    const list = smResult.marks.filter(m =>
      state.smartMoney.layers[m.layer] &&
      (!stateF || m.state === stateF));
    const count = document.getElementById('smMarksCount');
    if (count) count.textContent = '— ' + list.length + ' de ' +
      smResult.marks.length + ' (camadas ligadas)';
    const bars = smResult.bars;
    box.innerHTML = list.slice(-40).reverse().map(m =>
      '<button type="button" class="sm-mark' +
      (state.smartMoney.selected === m.id ? ' sel' : '') +
      '" data-sm-mark="' + m.id + '"><span class="mh">' +
      '<span class="mt">' + smEsc(m.type) + '</span>' +
      '<span class="ms">' + smEsc(m.state) + '</span></span><p>' +
      smEsc(m.rule) + '</p><p>conhecida em ' +
      smEsc(bars[m.knownIdx] ? fmtFull(bars[m.knownIdx].t) : '—') +
      ' · TF ' + smEsc(smTfLabel(m.tf)) + '</p></button>').join('') ||
      '<p>Nenhuma marca com esses filtros.</p>';
    box.querySelectorAll('[data-sm-mark]').forEach(el => {
      el.onclick = () => smSelectMark(el.dataset.smMark);
    });
  }

  function smSelectMark(id) {
    if (!smResult) return;
    const m = smResult.marks.find(x => x.id === id);
    if (!m) return;
    state.smartMoney.selected = id;
    state.smartMoney.highlight = m.sourceIdxs.slice();
    state.smartMoney.panelOpen = true;
    /* traz a marca para a janela visível sem mexer no zoom */
    const bars = smResult.bars;
    if (!smIsReplay() && (m.knownIdx < state.view.end -
        state.view.count || m.knownIdx >= state.view.end))
      state.view.end = Math.max(state.view.count,
        Math.min(bars.length, m.knownIdx + 8));
    const d = document.getElementById('smMarkDetail');
    if (d) {
      d.hidden = false;
      d.innerHTML = '<h3>' + smEsc(m.type) + ' · ' + smEsc(m.state) +
        '</h3><p><b>Regra:</b> ' + smEsc(m.rule) + '</p><p>' +
        smEsc(m.explain) + '</p><p>Candles-fonte destacados no ' +
        'gráfico · conhecida em ' +
        smEsc(bars[m.knownIdx] ? fmtFull(bars[m.knownIdx].t) : '—') +
        ' (known_time) · TF ' + smEsc(smTfLabel(m.tf)) + '</p>';
    }
    smMarksKey = ''; syncSmartMoneyPanel(); draw();
  }

  function smCheckAlerts() {
    const banner = document.getElementById('smAlertBanner');
    if (!banner) return;
    if (!state.smartMoney.alerts || !state.smartMoney.on ||
        smIsReplay() || !smResult) { banner.hidden = true; return; }
    const bars = smResult.bars, last = bars.length - 1;
    const price = bars[last].c;
    const atr = SMC.atrPrev(smResult.atr, bars, last);
    const msgs = [];
    smResult.marks.forEach(m => {
      if (m.knownIdx === last && m.layer !== 'premium')
        msgs.push('nova marca: ' + m.type);
      if (m.state === 'ativa' && m.price != null &&
          m.layer === 'liquidez' &&
          Math.abs(price - m.price) <= 0.5 * atr)
        msgs.push('preço a ≤0,5×ATR de ' + m.type + ' em ' +
          fmt(m.price));
    });
    const text = msgs.length
      ? '🔔 ' + msgs.slice(0, 3).join(' · ') +
        ' — alerta só com a página aberta, dado com delay ~15 min.'
      : '';
    banner.hidden = !text;
    banner.textContent = text;
    const seenKey = state.ticker + '|' + state.tf + '|' +
      bars[last].t + '|' + text;
    if (text && seenKey !== smAlertSeen) {
      smAlertSeen = seenKey;
      if (typeof showToast === 'function') showToast(text);
    }
  }

  async function smRunStrategy() {
    if (smStratBusy) return;
    const status = document.getElementById('smStratStatus');
    const result = document.getElementById('smStratResult');
    if (smIsReplay()) {
      if (status) status.textContent = 'Estratégia pausada no ' +
        'replay (não mostra o futuro do cursor). Saia do replay ' +
        'para rodar.';
      return;
    }
    const r = smReadParams();
    if (r.errs.length) {
      smShowError('Não executou — confira: ' + r.errs.join(', ') + '.');
      if (status) status.textContent = 'Não executou: campo inválido.';
      return;
    }
    smShowError(''); state.smartMoney.params = r.params;
    saveSmartMoneyPrefs();
    const btn = document.getElementById('smRunStrategy');
    smStratBusy = true; if (btn) btn.disabled = true;
    if (status) status.textContent = 'Carregando 60m + diário de ' +
      state.ticker + ' e rodando…';
    try {
      const [h1, daily] = await Promise.all([
        smLoadSeries(state.ticker, '60m'),
        smLoadSeries(state.ticker, '1d')]);
      /* candle em formação fora: só candle fechado entra no teste */
      const now = Date.now() / 1000;
      const bars60 = h1.bars.filter(b => b.t + 3600 <= now);
      const res = SMC.strategy(bars60, daily.bars,
        state.smartMoney.params);
      const f = res.funnel;
      const row = (nome, m) => '<tr><td>' + nome + '</td><td>' +
        m.trades + '</td><td>' + fmt(m.winRate, 1) + '%</td><td class="' +
        (m.netR >= 0 ? 'pos' : 'neg') + '">' + fmt(m.netR) +
        'R</td><td>' + (isFinite(m.profitFactor)
          ? fmt(m.profitFactor) : '∞') + '</td><td>' +
        fmt(m.maxDD_R) + 'R</td></tr>';
      if (status) status.textContent = state.ticker + ' 60m · ' +
        bars60.length + ' candles fechados · fonte: ' + h1.fonte + '.';
      if (result) result.innerHTML =
        '<div class="sm-funnel"><span>candles ' + f.candles +
        '</span><span>varreduras ' + f.sweeps +
        '</span><span>com viés 1D ' + f.vies +
        '</span><span>displacement+FVG ' + f.displacementFvg +
        '</span><span>alvo ≥1,5R ' + f.alvoOk +
        '</span><span>ordens ' + f.ordens + '</span><span>fills ' +
        f.fills + '</span><span>trades ' + f.trades + '</span></div>' +
        '<div class="sm-tablewrap"><table><thead><tr><th>Trecho</th>' +
        '<th>Trades</th><th>Acerto</th><th>Líquido</th>' +
        '<th>Profit factor</th><th>DD máx</th></tr></thead><tbody>' +
        row('Total', res.total) + row('Treino (70%)', res.treino) +
        row('Fora da amostra (30%)', res.foraAmostra) +
        '</tbody></table></div>' +
        (res.trades.length
          ? '<div class="sm-tablewrap"><table><thead><tr><th>Lado</th>' +
            '<th>Entrada</th><th>Saída</th><th>Motivo</th>' +
            '<th>Líquido</th></tr></thead><tbody>' +
            res.trades.map(t => '<tr><td>' +
              (t.dir > 0 ? 'compra' : 'venda') + '</td><td>' +
              smEsc(fmtFull(t.entryT)) + ' · ' + fmt(t.entry) +
              '</td><td>' + smEsc(fmtFull(t.exitT)) + ' · ' +
              fmt(t.exit) + '</td><td>' + smEsc(t.reason) +
              '</td><td class="' + (t.netR >= 0 ? 'pos' : 'neg') +
              '">' + fmt(t.netR) + 'R</td></tr>').join('') +
            '</tbody></table></div>'
          : '<p>Nenhum trade: o funil acima mostra em que filtro os ' +
            'sinais morreram. Amostra curta não valida nem invalida ' +
            'a hipótese.</p>') +
        '<p>Premissas: ' + smEsc(res.premissas) + '. Seleção no ' +
        'mesmo período não é validação; o teste que falta é paper ' +
        'daqui para frente sem mudar a regra.</p>';
    } catch (e) {
      if (status) status.textContent = 'Não executou: fonte de ' +
        'dados indisponível agora. Tente de novo em instantes.';
      smShowError('Não executou a estratégia agora (dados ' +
        'indisponíveis). Toque em Tentar de novo.', true);
    } finally {
      smStratBusy = false; if (btn) btn.disabled = false;
    }
  }

  function toggleSmartMoney(force) {
    state.smartMoney.on = typeof force === 'boolean'
      ? force : !state.smartMoney.on;
    if (state.smartMoney.on) state.smartMoney.panelOpen = true;
    saveSmartMoneyPrefs();
    if (state.smartMoney.on) ensureSmDaily(false);
    syncSmartMoneyPanel(); smResize();
  }
  window.flowSmartMoney = { toggle: toggleSmartMoney,
    info: () => window.__smartMoneyInfo };

  function smartMoneyRailBtn() {
    const rail = document.getElementById('toolrail');
    if (!rail || document.getElementById('smRailBtn')) return;
    const wrap = document.createElement('div');
    wrap.className = 'railbtn-wrap';
    wrap.innerHTML =
      '<button class="toolbtn' + (state.smartMoney.on ? ' on' : '') +
      '" id="smRailBtn" title="Smart Money — estrutura, liquidez, ' +
      'FVG e OB (hipótese)" aria-label="Smart Money" ' +
      'aria-pressed="' + state.smartMoney.on + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 3l7 9-7 9-7-9z"/><path d="M5 12h14"/>' +
      '<path d="M12 3l-3 9 3 9 3-9z"/></svg>' +
      '<span class="tlabel">Smart Money</span></button>';
    const anchorBtn = document.getElementById('aggRailBtn') ||
      document.getElementById('structRailBtn');
    const anchor = anchorBtn
      ? anchorBtn.closest('.railbtn-wrap') : null;
    if (anchor && anchor.nextSibling)
      rail.insertBefore(wrap, anchor.nextSibling);
    else if (anchor) rail.appendChild(wrap);
    else rail.appendChild(wrap);
    wrap.querySelector('#smRailBtn').onclick = e => {
      e.stopPropagation(); toggleSmartMoney();
    };
  }

  function drawSmartMoney() {
    const info = { on: !!state.smartMoney.on, count: 0, marks: 0,
      bias: smBias ? smBias.bias : 0,
      biasLabel: smBias ? smBias.label : '',
      trendInt: smResult ? smResult.trendInt : 0,
      premium: smResult && smResult.premium
        ? smResult.premium.zone : '',
      replay: smIsReplay(),
      rail: !!document.getElementById('smRailBtn'),
      panel: !!document.getElementById('smPanel') };
    window.__smartMoneyInfo = info;
    if (!state.smartMoney.on || !geom || !state.bars.length) {
      const panel = document.getElementById('smPanel');
      if (panel && !state.smartMoney.on) panel.hidden = true;
      return;
    }
    const res = smartMoneyResult();
    if (!res) return;
    info.marks = res.marks.length;
    info.bias = smBias ? smBias.bias : 0;
    info.biasLabel = smBias ? smBias.label : '';
    info.trendInt = res.trendInt;
    info.premium = res.premium ? res.premium.zone : '';
    syncSmartMoneyPanel();
    const light = themeDerived().light;
    const col = { up: light ? '#059669' : '#34D399',
      down: light ? '#DC2626' : '#F87171',
      zoneUp: light ? 'rgba(5,150,105,.14)' : 'rgba(52,211,153,.16)',
      zoneDn: light ? 'rgba(220,38,38,.12)' : 'rgba(248,113,113,.16)',
      liq: light ? '#B45309' : '#FBBF24',
      accent: light ? '#7C3AED' : '#A78BFA',
      text: light ? '#5B6B7C' : '#8A94A6' };
    const layers = state.smartMoney.layers;
    const bars = res.bars;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, geom.plotW, geom.priceH);
    ctx.clip();
    /* premium/discount discreto */
    if (layers.premium && res.premium) {
      const pd = res.premium;
      ctx.fillStyle = light ? 'rgba(220,38,38,.05)'
        : 'rgba(248,113,113,.05)';
      ctx.fillRect(0, geom.Y(pd.hi), geom.plotW,
        geom.Y(pd.eq) - geom.Y(pd.hi));
      ctx.fillStyle = light ? 'rgba(5,150,105,.05)'
        : 'rgba(52,211,153,.05)';
      ctx.fillRect(0, geom.Y(pd.eq), geom.plotW,
        geom.Y(pd.lo) - geom.Y(pd.eq));
      ctx.strokeStyle = col.text; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(0, geom.Y(pd.eq));
      ctx.lineTo(geom.plotW, geom.Y(pd.eq)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = col.text; ctx.textAlign = 'left';
      ctx.font = '600 9.5px Inter,sans-serif';
      ctx.fillText('premium', 6, Math.max(12, geom.Y(pd.hi) + 12));
      ctx.fillText('discount', 6,
        Math.min(geom.priceH - 6, geom.Y(pd.lo) - 6));
    }
    /* zonas: máx. 3 ativas por lado + selecionada */
    const zoneMarks = res.marks.filter(m => m.zone &&
      (m.layer === 'fvg' || m.layer === 'ob') && layers[m.layer]);
    const active = zoneMarks.filter(m =>
      m.state === 'ativa' || m.state === 'mitigada');
    const chosen = [];
    [1, -1].forEach(dir => {
      chosen.push(...active.filter(m => m.dir === dir)
        .slice(-state.smartMoney.params.maxZones));
    });
    zoneMarks.forEach(m => {
      if (!chosen.includes(m) &&
          state.smartMoney.selected !== m.id) return;
      if (m.knownIdx >= geom.end) return;
      const x0 = Math.max(0, geom.X(m.knownIdx));
      if (x0 > geom.plotW) return;
      info.count++;
      ctx.fillStyle = m.dir > 0 ? col.zoneUp : col.zoneDn;
      ctx.fillRect(x0, geom.Y(m.zone.top), geom.plotW - x0,
        Math.max(2, geom.Y(m.zone.bottom) - geom.Y(m.zone.top)));
      ctx.fillStyle = m.dir > 0 ? col.up : col.down;
      ctx.textAlign = 'left';
      ctx.font = '700 9.5px Inter,sans-serif';
      ctx.fillText(m.type.split(' ')[0], x0 + 4,
        Math.max(11, geom.Y(m.zone.top) - 3));
    });
    /* liquidez: pools recentes */
    if (layers.liquidez) {
      res.marks.filter(m => m.layer === 'liquidez' &&
          m.knownIdx < geom.end && m.idx >= geom.start - 40)
        .slice(-10).forEach(m => {
          const y = geom.Y(m.price);
          if (y < 0 || y > geom.priceH) return;
          info.count++;
          ctx.strokeStyle = col.liq;
          ctx.globalAlpha = m.state === 'ativa' ? 0.85 : 0.35;
          ctx.setLineDash([5, 4]); ctx.beginPath();
          ctx.moveTo(Math.max(0, geom.X(m.idx)), y);
          ctx.lineTo(geom.plotW, y); ctx.stroke();
          ctx.setLineDash([]); ctx.globalAlpha = 1;
          ctx.fillStyle = col.liq; ctx.textAlign = 'left';
          ctx.font = '700 9.5px Inter,sans-serif';
          ctx.fillText(m.type.includes('Equal') ? 'EQH/L' : 'LIQ',
            Math.max(4, geom.X(m.idx)), y - 4);
        });
    }
    /* candles-fonte da marca selecionada */
    state.smartMoney.highlight.forEach(i => {
      const b = bars[i];
      if (!b || i < geom.start || i >= geom.end) return;
      const x = geom.X(i), bw = Math.max(3, geom.step * 0.68);
      ctx.strokeStyle = col.accent; ctx.lineWidth = 1.6;
      ctx.strokeRect(x - bw / 2 - 2, geom.Y(b.h) - 3, bw + 4,
        geom.Y(b.l) - geom.Y(b.h) + 6);
      ctx.lineWidth = 1;
    });
    /* etiquetas de estrutura/varredura/displacement, sem empilhar */
    const labelXs = [];
    const label = (m, text, color, above) => {
      if (m.knownIdx < geom.start || m.knownIdx >= geom.end) return;
      const x = geom.X(m.knownIdx);
      if (labelXs.some(lx => Math.abs(lx - x) < 44)) return;
      labelXs.push(x); info.count++;
      const y = above ? geom.Y(bars[m.knownIdx].h) - 8
        : geom.Y(bars[m.knownIdx].l) + 16;
      ctx.fillStyle = color; ctx.textAlign = 'center';
      ctx.font = '700 10px Inter,sans-serif';
      ctx.fillText(text, Math.max(24, Math.min(geom.plotW - 24, x)),
        Math.max(11, Math.min(geom.priceH - 4, y)));
    };
    if (layers.estrutura)
      res.marks.filter(m => m.layer === 'estrutura')
        .slice(-14).forEach(m => label(m,
          m.type.split(' ')[0] + (m.dir > 0 ? '↑' : '↓'),
          m.dir > 0 ? col.up : col.down, m.dir > 0));
    if (layers.varredura)
      res.marks.filter(m => m.layer === 'varredura')
        .slice(-10).forEach(m => label(m,
          m.type.startsWith('Varredura') ? 'SWEEP' : 'ACEITA',
          col.liq, m.dir < 0));
    if (layers.displacement)
      res.marks.filter(m => m.layer === 'displacement')
        .slice(-10).forEach(m => label(m, 'DISP',
          col.accent, m.dir > 0));
    ctx.restore();
  }

  loadSmartMoneyPrefs();
  smartMoneyStyle();
  smartMoneyPanel();
  syncSmartMoneyPanel();
  smartMoneyRailBtn();
  const rail = document.getElementById('toolrail');
  if (rail && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => smartMoneyRailBtn())
      .observe(rail, { childList: true });
  }
  if (typeof draw === 'function' && !draw.__smWrapped) {
    const origDraw = draw;
    const wrapped = function () { origDraw(); drawSmartMoney(); };
    wrapped.__smWrapped = true;
    draw = wrapped;
  }
  /* endereço do protótipo redireciona p/ oficial abrindo a ferramenta */
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('tool') === 'smart-money' ||
        q.get('module') === 'smart-money' ||
        location.hash === '#smart-money')
      setTimeout(() => toggleSmartMoney(true), 350);
    else if (state.smartMoney.on)
      setTimeout(() => { ensureSmDaily(false); draw(); }, 350);
  } catch (e) {}
}
