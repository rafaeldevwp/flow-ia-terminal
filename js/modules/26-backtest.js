/* FlowGraph v35 — Backtest estilo Profit (promovido do protótipo
   aprovado). Motor em R$ + UI em módulo encaixado; reaproveita
   LabStrategies (pool) e LabEngine.buildContext. Escrita só em
   chaves flowgraph:backtest: (migração v35 traz proto-backtest:). */
(function (global) {
  'use strict';
  var ENGINE_VERSION = 'bt-1';
  var PREMISSAS = [
    'Sinal no fechamento do candle t; entrada a mercado na abertura de t+1 (nunca no candle do sinal).',
    'Stop/alvo intrabar a partir do candle de entrada; stop e alvo no mesmo candle = stop primeiro (trade marcado ambíguo).',
    'Gap atravessando stop ou alvo: fill na abertura do candle, não no nível.',
    'Entrada limite: só executa se o range cruzar o preço limite, no preço limite (ou abertura se gap melhor); validade em candles configurável.',
    'Slippage adverso (bps) em ordens a mercado e no stop; alvo (limite) sem slippage.',
    'Custos por ordem: corretagem fixa + % sobre o financeiro + emolumentos % — nunca zero silencioso (padrões editáveis).',
    'Trailing stop (× ATR, se ligado) atualiza no fechamento e vale a partir do candle seguinte.',
    'Uma posição por vez; sem parcial por liquidez; sem fila — fill integral presumido.',
    'Posição aberta no fim do período fecha no último fechamento, marcada como saída forçada.',
    'Preços Yahoo Finance (delay ~15 min na coleta; ajuste de desdobramento da fonte); dividendo não entra em caixa.',
    'Candle em formação excluído; warmup de indicadores antes do início do período.',
    'Curva líquida marca a mercado no fechamento, sem reservar custo da saída futura; curva bruta ignora custos e slippage.'
  ];
  function dayKeyOf(t) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo',
        year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t * 1000));
    } catch (e) { return new Date(t * 1000).toISOString().slice(0, 10); }
  }
  function hourOf(t) {
    try {
      return parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo',
        hour: '2-digit', hour12: false }).format(new Date(t * 1000)), 10) % 24;
    } catch (e) { return new Date(t * 1000).getUTCHours(); }
  }
  function fnv(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function orderCost(cfg, qty, price) {
    var c = cfg.costs || {};
    return (c.fixed || 0) + qty * price * ((c.pct || 0) + (c.emolPct || 0)) / 100;
  }
  function slip(cfg, price, side, adverseSign) {
    var bps = (cfg.slippageBps || 0) / 10000;
    return price * (1 + adverseSign * side * bps);
  }
  /* Motor em R$. strategy.signal(ctx,i,params) -> {side,stop|stopAtr|noStop,
     targetR|targetPrice,maxBars,exitSignal,note} (mesmo contrato do pool).
     cfg: ver defaultConfig(). ctx opcional (LabEngine.buildContext). */
  var EXIT_KEYS = ['targetR', 'stopAtr', 'maxBars', 'alvoPct'];
  var signalCache = {}; var barsHashCache = new WeakMap();
  function signalAt(bars, strategy, cfg, ctx, i) {
    var sp = {};
    Object.keys(cfg.params || {}).forEach(function (k) {
      if (!EXIT_KEYS.includes(k)) sp[k] = cfg.params[k];
    });
    var key = strategy.id + '|' + fnv(String(strategy.signal)) + '|' + JSON.stringify(sp) + '|' + bars.length + '|' + (barsHashCache.get(bars) ||
      barsHashCache.set(bars, fnv(bars.map(function (b) { return b.c; }).join(','))).get(bars));
    var arr = signalCache[key];
    if (!arr) {
      arr = new Array(bars.length);
      for (var j = 0; j < bars.length; j++) {
        try { arr[j] = strategy.signal(ctx, j, cfg.params || {}) || null; }
        catch (e) { arr[j] = null; }
      }
      if (Object.keys(signalCache).length > 8) signalCache = {};
      signalCache[key] = arr;
    }
    var sig = arr[i];
    if (!sig) return null;
    var out = Object.assign({}, sig);
    EXIT_KEYS.forEach(function (k) {
      if (k in out && cfg.params && cfg.params[k] != null) out[k] = cfg.params[k];
    });
    if (out.alvoPct != null && out.targetPrice == null && out.targetR == null)
      out.targetPct = out.alvoPct;
    return out;
  }
  function runMoney(bars, strategy, cfg, ctx) {
    cfg = Object.assign(defaultConfig(), cfg || {});
    var Ind = global.LabEngine;
    if (!ctx) {
      if (!Ind) throw new Error('LabEngine indisponível');
      ctx = Ind.buildContext(bars);
    }
    var fromIdx = Math.max(0, cfg.fromIdx || 0);
    var toIdx = cfg.toIdx == null ? bars.length - 1 : Math.min(cfg.toIdx, bars.length - 1);
    var cash = cfg.capital, grossCash = cfg.capital;
    var trades = [], equity = [], grossEquity = [], rejected = 0, signals = 0;
    var pos = null, pendingLimit = null, barsInPos = 0;
    function qtyFor(price) {
      var q;
      if (cfg.sizingMode === 'pct') q = Math.floor(cash * cfg.pctCapital / 100 / price / 100) * 100;
      else q = Math.max(0, Math.floor(cfg.qty / 100) * 100);
      return q;
    }
    function openPos(sig, signalIdx, entryIdx, rawEntry, entryKind) {
      var atr = ctx.atr[signalIdx];
      var stop = sig.stop != null ? sig.stop
        : (sig.stopAtr && atr ? rawEntry - sig.side * sig.stopAtr * atr : null);
      var riskDist;
      if (sig.noStop) { riskDist = (sig.riskAtr || 1) * (atr || rawEntry * 0.01); stop = null; }
      else {
        if (stop == null) return false;
        riskDist = Math.abs(rawEntry - stop);
        if (riskDist < rawEntry * 0.001 ||
            (sig.side === 1 && stop >= rawEntry) ||
            (sig.side === -1 && stop <= rawEntry)) return false;
      }
      var entry = entryKind === 'limite' ? rawEntry : slip(cfg, rawEntry, sig.side, 1);
      var qty = qtyFor(entry);
      if (qty < 100) { rejected++; return false; }
      var target = sig.targetPrice != null ? sig.targetPrice
        : (sig.targetR ? entry + sig.side * sig.targetR * riskDist
        : (sig.targetPct ? entry * (1 + sig.side * sig.targetPct / 100) : null));
      var costIn = orderCost(cfg, qty, entry);
      cash -= costIn;
      pos = { side: sig.side, qty: qty, entry: entry, rawEntry: rawEntry,
        entryIdx: entryIdx, signalIdx: signalIdx, stop: stop, target: target,
        riskDist: riskDist, maxBars: sig.maxBars || 30, note: sig.note || '',
        exitSignal: sig.exitSignal || null, costIn: costIn, mae: 0, mfe: 0,
        worstGap: 0, ambiguous: false, entryKind: entryKind, trailStop: stop };
      return true;
    }
    function closePos(exitIdx, rawExit, reason, kind) {
      var exit = kind === 'alvo' || kind === 'limite' ? rawExit
        : slip(cfg, rawExit, pos.side, -1);
      var gross = pos.side * (exit - pos.entry) * pos.qty;
      var grossNoSlip = pos.side * (rawExit - pos.rawEntry) * pos.qty;
      var costOut = orderCost(cfg, pos.qty, exit);
      cash += gross - costOut;
      grossCash += grossNoSlip;
      trades.push({ signalIdx: pos.signalIdx, entryIdx: pos.entryIdx, exitIdx: exitIdx,
        signalTime: bars[pos.signalIdx].t, entryTime: bars[pos.entryIdx].t,
        exitTime: bars[exitIdx].t, side: pos.side, qty: pos.qty,
        entry: pos.entry, exit: exit, stop: pos.stop, target: pos.target,
        reason: reason, note: pos.note, entryKind: pos.entryKind,
        gross: grossNoSlip, costs: pos.costIn + costOut,
        net: gross - pos.costIn - costOut,
        netR: (gross - pos.costIn - costOut) / (pos.riskDist * pos.qty),
        mae: pos.mae, mfe: pos.mfe, worstGap: pos.worstGap,
        ambiguous: pos.ambiguous, barsHeld: exitIdx - pos.entryIdx + 1,
        forced: reason === 'fim' });
      pos = null;
    }
    for (var i = fromIdx; i <= toIdx; i++) {
      var b = bars[i];
      /* 1) limite pendente executa neste candle (nunca no do sinal) */
      if (!pos && pendingLimit) {
        var pl = pendingLimit;
        if (i > pl.expiresIdx) pendingLimit = null;
        else if (i > pl.signalIdx) {
          var crossed = pl.sig.side === 1 ? b.l <= pl.limitPrice : b.h >= pl.limitPrice;
          if (crossed) {
            var fill = pl.sig.side === 1 ? Math.min(pl.limitPrice, b.o)
              : Math.max(pl.limitPrice, b.o);
            if (openPos(pl.sig, pl.signalIdx, i, fill, 'limite')) { /* segue p/ gestão */ }
            pendingLimit = null;
          }
        }
      }
      /* 2) gestão da posição neste candle */
      if (pos) {
        barsInPos++;
        var adverse = pos.side === 1 ? (pos.entry - b.l) * pos.qty : (b.h - pos.entry) * pos.qty;
        var favorable = pos.side === 1 ? (b.h - pos.entry) * pos.qty : (pos.entry - b.l) * pos.qty;
        pos.mae = Math.min(pos.mae, -Math.max(0, adverse));
        pos.mfe = Math.max(pos.mfe, Math.max(0, favorable));
        if (i > pos.entryIdx) {
          var gapAdv = pos.side === 1 ? (bars[i - 1].c - b.o) / bars[i - 1].c
            : (b.o - bars[i - 1].c) / bars[i - 1].c;
          pos.worstGap = Math.max(pos.worstGap, gapAdv);
        }
        var effStop = pos.trailStop != null ? pos.trailStop : pos.stop;
        var hitStop = effStop != null &&
          (pos.side === 1 ? b.l <= effStop : b.h >= effStop);
        var hitTarget = pos.target != null &&
          (pos.side === 1 ? b.h >= pos.target : b.l <= pos.target);
        var held = i - pos.entryIdx + 1;
        if (hitStop && hitTarget) pos.ambiguous = true;
        if (hitStop) {
          var sp = pos.side === 1 ? Math.min(effStop, b.o) : Math.max(effStop, b.o);
          closePos(i, sp, pos.trailStop !== pos.stop && effStop === pos.trailStop &&
            ((pos.side === 1 && pos.trailStop > pos.stop) ||
             (pos.side === -1 && pos.trailStop < pos.stop)) ? 'trailing' : 'stop', 'stop');
        } else if (hitTarget) {
          var tp = pos.side === 1 ? Math.max(pos.target, b.o) : Math.min(pos.target, b.o);
          closePos(i, tp, 'alvo', 'alvo');
        } else if (cfg.flattenEod &&
            (i === toIdx || dayKeyOf(bars[i + 1].t) !== dayKeyOf(b.t))) {
          closePos(i, b.c, 'zeragem', 'mercado');
        } else if (pos.exitSignal && i > pos.entryIdx) {
          var ex = false;
          try { ex = !!pos.exitSignal(ctx, i); } catch (e) { ex = false; }
          if (ex) {
            if (i + 1 <= toIdx) {
              /* executa na abertura seguinte: agenda via fechamento diferido */
              pos.exitNextOpen = true;
            } else closePos(i, b.c, 'sinal', 'mercado');
          }
        }
        if (pos && pos.exitNextOpen && i > pos.entryIdx && pos.exitSignalDone !== i) {
          /* tratado abaixo no início do próximo candle via flag */
        }
        if (pos && held >= pos.maxBars) closePos(i, b.c, 'tempo', 'mercado');
        /* trailing atualiza no fechamento, vale no próximo candle */
        if (pos && cfg.trailingAtr > 0 && ctx.atr[i]) {
          var cand = b.c - pos.side * cfg.trailingAtr * ctx.atr[i];
          if (pos.trailStop == null) pos.trailStop = cand;
          else pos.trailStop = pos.side === 1 ? Math.max(pos.trailStop, cand)
            : Math.min(pos.trailStop, cand);
        }
      }
      /* saída por sinal agendada executa na abertura deste candle —
         verificada antes da gestão seria o ideal; aqui a flag é consumida
         no topo do próximo loop por exitAtOpen. */
      /* 3) sinal no fechamento de i (entrada em i+1) */
      if (!pos && !pendingLimit && i >= (cfg.warmup || 0) && i < toIdx) {
        var inWindow = true;
        if (cfg.entryWindow) {
          var h = hourOf(b.t);
          inWindow = h >= cfg.entryWindow.from && h < cfg.entryWindow.to;
        }
        if (inWindow) {
          var sig = signalAt(bars, strategy, cfg, ctx, i);
          if (sig && sig.side) {
            signals++;
            if (sig.side === -1 && !cfg.allowShort) { /* só comprado */ }
            else if (cfg.entryType === 'limite') {
              var off = (cfg.limitOffsetPct || 0) / 100;
              pendingLimit = { sig: sig, signalIdx: i,
                limitPrice: b.c * (1 - sig.side * off),
                expiresIdx: i + Math.max(1, cfg.limitValidBars || 5) };
            } else {
              openPos(sig, i, i + 1, bars[i + 1].o, 'mercado');
              /* posição recém-aberta em i+1 não é gerida neste candle;
                 marca para gestão começar no candle de entrada */
              if (pos) pos.justOpened = true;
            }
          }
        }
      }
      /* posição aberta para i+1: equity de i ainda sem ela (entra amanhã) */
      var mtm = 0, mtmGross = 0;
      if (pos && !pos.justOpened) {
        mtm = pos.side * (b.c - pos.entry) * pos.qty;
        mtmGross = pos.side * (b.c - pos.rawEntry) * pos.qty;
      }
      if (pos && pos.justOpened) pos.justOpened = false;
      equity.push({ i: i, t: b.t, v: cash + mtm + (pos && pos.justOpened ? pos.costIn : 0) });
      grossEquity.push({ i: i, t: b.t, v: grossCash + mtmGross });
      /* saída por sinal: se agendada, fecha na abertura do próximo */
      if (pos && pos.exitNextOpen && i + 1 <= toIdx) {
        var p2 = pos;
        /* fecha já registrando exitIdx i+1 e preço abertura i+1 */
        closePos(i + 1, bars[i + 1].o, 'sinal', 'mercado');
        void p2;
      }
    }
    if (pos) closePos(toIdx, bars[toIdx].c, 'fim', 'mercado');
    if (equity.length) {
      equity[equity.length - 1].v = cash;
      grossEquity[grossEquity.length - 1].v = grossCash;
    }
    var result = { trades: trades, equity: equity, grossEquity: grossEquity,
      signals: signals, rejected: rejected, barsInPos: barsInPos,
      fromIdx: fromIdx, toIdx: toIdx };
    result.metrics = computeMetrics(result, bars, cfg);
    result.hash = fnv(JSON.stringify({ v: ENGINE_VERSION, s: strategy.id,
      p: cfg.params, c: [cfg.capital, cfg.sizingMode, cfg.qty, cfg.pctCapital,
      cfg.allowShort, cfg.costs, cfg.slippageBps, cfg.flattenEod,
      cfg.entryType, cfg.limitOffsetPct, cfg.trailingAtr],
      b: [bars[fromIdx] && bars[fromIdx].t, bars[toIdx] && bars[toIdx].t, toIdx - fromIdx] }));
    return result;
  }
  function defaultConfig() {
    return { params: {}, capital: 100000, sizingMode: 'pct', qty: 100,
      pctCapital: 20, allowShort: false, flattenEod: false,
      costs: { fixed: 0, pct: 0.03, emolPct: 0.03 }, slippageBps: 5,
      entryWindow: null, entryType: 'mercado', limitOffsetPct: 0.5,
      limitValidBars: 5, trailingAtr: 0, warmup: 0, fromIdx: 0, toIdx: null };
  }
  function computeMetrics(res, bars, cfg) {
    var trades = res.trades, eq = res.equity;
    var n = trades.length;
    var net = trades.reduce(function (a, t) { return a + t.net; }, 0);
    var gross = trades.reduce(function (a, t) { return a + t.gross; }, 0);
    var costs = trades.reduce(function (a, t) { return a + t.costs; }, 0);
    var wins = trades.filter(function (t) { return t.net > 0; });
    var losses = trades.filter(function (t) { return t.net <= 0; });
    var sumWin = wins.reduce(function (a, t) { return a + t.net; }, 0);
    var sumLoss = losses.reduce(function (a, t) { return a + t.net; }, 0);
    var peak = cfg.capital, dd = 0, ddPct = 0, peakI = 0, ddDur = 0, curDur = 0;
    eq.forEach(function (p, k) {
      if (p.v >= peak) { peak = p.v; peakI = k; curDur = 0; }
      else {
        curDur = k - peakI;
        if (p.v - peak < dd) { dd = p.v - peak; ddPct = peak ? dd / peak * 100 : 0; }
        ddDur = Math.max(ddDur, curDur);
      }
    });
    var t0 = eq.length ? eq[0].t : 0, t1 = eq.length ? eq[eq.length - 1].t : 0;
    var years = Math.max((t1 - t0) / (365.25 * 86400), 1 / 365.25);
    var finalEq = cfg.capital + net;
    var cagr = finalEq > 0 ? (Math.pow(finalEq / cfg.capital, 1 / years) - 1) * 100 : -100;
    /* retornos diários da curva líquida p/ Sharpe/Sortino (rf=0, ×√252) */
    var byDay = {}, order = [];
    eq.forEach(function (p) {
      var k = dayKeyOf(p.t);
      if (!(k in byDay)) order.push(k);
      byDay[k] = p.v;
    });
    var rets = [];
    for (var k2 = 1; k2 < order.length; k2++) {
      var prev = byDay[order[k2 - 1]];
      if (prev > 0) rets.push(byDay[order[k2]] / prev - 1);
    }
    function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }
    function sd(a) {
      if (a.length < 2) return 0;
      var m = mean(a);
      return Math.sqrt(a.reduce(function (x, y) { return x + (y - m) * (y - m); }, 0) / (a.length - 1));
    }
    var downside = rets.filter(function (r) { return r < 0; });
    var ddDev = downside.length
      ? Math.sqrt(downside.reduce(function (x, y) { return x + y * y; }, 0) / rets.length) : 0;
    var totalBars = Math.max(1, res.toIdx - res.fromIdx + 1);
    return {
      trades: n, net: net, gross: gross, costs: costs,
      netPct: cfg.capital ? net / cfg.capital * 100 : 0,
      grossPct: cfg.capital ? gross / cfg.capital * 100 : 0,
      cagr: cagr, winRate: n ? wins.length / n * 100 : 0,
      profitFactor: sumLoss < 0 ? sumWin / Math.abs(sumLoss) : (sumWin > 0 ? Infinity : 0),
      payoff: losses.length && wins.length
        ? (sumWin / wins.length) / Math.abs(sumLoss / losses.length) : 0,
      expectancy: n ? net / n : 0,
      expectancyR: n ? trades.reduce(function (a, t) { return a + t.netR; }, 0) / n : 0,
      best: n ? Math.max.apply(null, trades.map(function (t) { return t.net; })) : 0,
      worst: n ? Math.min.apply(null, trades.map(function (t) { return t.net; })) : 0,
      maxDD: dd, maxDDPct: ddPct, ddDurationBars: ddDur,
      sharpe: sd(rets) ? mean(rets) / sd(rets) * Math.sqrt(252) : 0,
      sortino: ddDev ? mean(rets) / ddDev * Math.sqrt(252) : 0,
      exposurePct: res.barsInPos / totalBars * 100,
      ambiguous: trades.filter(function (t) { return t.ambiguous; }).length,
      forced: trades.filter(function (t) { return t.forced; }).length,
      worstGapPct: n ? Math.max.apply(null, trades.map(function (t) { return t.worstGap; })) * 100 : 0,
      finalEquity: finalEq, years: years, dailyReturns: rets.length
    };
  }
  /* Objetivo penalizado da otimização (declarado): líquido% − 0,5×|DD%|
     − 2 pontos por trade abaixo do mínimo. */
  function objective(m, minTrades) {
    var pen = m.trades < minTrades ? (minTrades - m.trades) * 2 : 0;
    return m.netPct - 0.5 * Math.abs(m.maxDDPct) - pen;
  }
  function gridCombos(specs) {
    var combos = [{}];
    specs.forEach(function (s) {
      var vals = [];
      var steps = Math.floor((s.end - s.start) / s.step + 1e-9);
      for (var k = 0; k <= steps; k++)
        vals.push(Math.round((s.start + k * s.step) * 1e6) / 1e6);
      var next = [];
      combos.forEach(function (c) {
        vals.forEach(function (v) {
          var o = Object.assign({}, c); o[s.key] = v; next.push(o);
        });
      });
      combos = next;
    });
    return combos;
  }
  /* v37: número pt-BR digitado pelo usuário. Aceita vírgula decimal
     (0,10), ponto decimal (0.10), milhar (50.000 / 1.234,56) e
     devolve NaN para vazio/inválido — nunca um padrão silencioso. */
  function parseNumBR(v) {
    if (typeof v === 'number') return v;
    var t = String(v == null ? '' : v).trim()
      .replace(/R\$/g, '').replace(/%/g, '').replace(/\s+/g, '');
    if (!t) return NaN;
    var neg = false;
    if (t[0] === '-') { neg = true; t = t.slice(1); }
    else if (t[0] === '+') t = t.slice(1);
    if (!/^[0-9.,]+$/.test(t)) return NaN;
    var hasDot = t.indexOf('.') >= 0, hasComma = t.indexOf(',') >= 0;
    if (hasDot && hasComma) {
      if (t.lastIndexOf(',') > t.lastIndexOf('.'))
        t = t.replace(/\./g, '').replace(',', '.');
      else t = t.replace(/,/g, '');
    } else if (hasComma) {
      if ((t.match(/,/g) || []).length > 1) return NaN;
      t = t.replace(',', '.');
    } else if (hasDot && /^-?\d{1,3}(\.\d{3})+$/.test(t)) {
      t = t.replace(/\./g, ''); /* 50.000 = cinquenta mil */
    }
    var n = Number(t);
    return isFinite(n) ? (neg ? -n : n) : NaN;
  }
  function fmtInputNum(v) {
    return String(v).replace('.', ',');
  }
  /* ---------- MACD × Varredura SM (v41) ----------
     Padrão EXATO do paper congelado (hash b625b696): MACD 12/26/9
     só compras, cruzamento p/ cima no fecho + varredura sell-side
     Smart Money conhecida nos últimos 12 candles, entrada na
     abertura seguinte (motor), stop 1,5×ATR14, alvo 2R, tempo 30.
     A detecção de varredura é a MESMA do Paper (PaperMacdCore),
     sem reimplementação divergente. Mudar parâmetro aqui é
     exploração rotulada; não altera o paper. */
  var sweepCache = new WeakMap();
  function sweepsFor(bars) {
    var hit = sweepCache.get(bars);
    if (hit) return hit;
    var core = global.PaperMacdCore;
    var out = (core && core._sweepsBuy) ? core._sweepsBuy(bars) : [];
    sweepCache.set(bars, out);
    return out;
  }
  var MACD_SWEEP_DEFAULTS = { macdRapida: 12, macdLenta: 26, macdSinal: 9,
    janelaVarredura: 12, stopAtr: 1.5, targetR: 2, maxBars: 30 };
  var MACD_SWEEP_STRATEGY = {
    id: 'macd_varredura_sm', name: 'MACD × Varredura SM',
    author: 'Cruzamento testado (paper em validação)',
    status: 'promissora', mode: 'swing', timeframes: ['1d'],
    group: 'Cruzamentos testados',
    description: 'Só compras: MACD cruza para cima no fechamento e houve ' +
      'varredura sell-side Smart Money conhecida nos últimos 12 candles. ' +
      'Padrão = regra congelada do paper (hash b625b696): MACD 12/26/9, ' +
      'stop 1,5×ATR14, alvo 2R, saída por tempo em 30 candles. ' +
      'Selo de origem: cruzamento testado na cesta de 20 líquidos, diário — ' +
      'treino +0,170R/trade, fora da amostra +0,361R/trade; paper em ' +
      'validação daqui para frente. TF indicado: diário; roda nos outros ' +
      'TFs do módulo como exploração. Mudar parâmetro é exploração e não ' +
      'altera o paper congelado.',
    params: [
      { key: 'macdRapida', label: 'MACD rápida (padrão paper: 12)', type: 'number', def: 12, step: 1 },
      { key: 'macdLenta', label: 'MACD lenta (padrão paper: 26)', type: 'number', def: 26, step: 1 },
      { key: 'macdSinal', label: 'MACD sinal (padrão paper: 9)', type: 'number', def: 9, step: 1 },
      { key: 'janelaVarredura', label: 'Janela da varredura (candles, padrão: 12)', type: 'number', def: 12, step: 1 },
      { key: 'stopAtr', label: 'Stop (× ATR, padrão paper: 1,5)', type: 'number', def: 1.5, step: 0.1 },
      { key: 'targetR', label: 'Alvo (R, padrão paper: 2)', type: 'number', def: 2, step: 0.1 },
      { key: 'maxBars', label: 'Saída por tempo (candles, padrão: 30)', type: 'number', def: 30, step: 1 }
    ],
    signal: function (ctx, i, p) {
      p = Object.assign({}, MACD_SWEEP_DEFAULTS, p || {});
      if (i < 1) return null;
      var m = ctx.macd(Math.max(2, Math.round(p.macdRapida)),
        Math.max(3, Math.round(p.macdLenta)),
        Math.max(2, Math.round(p.macdSinal)));
      if (m.line[i] == null || m.signal[i] == null ||
          m.line[i - 1] == null || m.signal[i - 1] == null) return null;
      if (!(m.line[i] > m.signal[i] && m.line[i - 1] <= m.signal[i - 1]))
        return null;
      var win = Math.max(1, Math.round(p.janelaVarredura));
      var sweeps = sweepsFor(ctx.bars);
      /* varredura só conta depois de conhecida (knownIdx <= i),
         dentro da janela — mesma condição do paper */
      var ok = sweeps.some(function (s) {
        return s.knownIdx <= i && s.knownIdx > i - win;
      });
      if (!ok) return null;
      return { side: 1, stopAtr: p.stopAtr, targetR: p.targetR,
        maxBars: p.maxBars, note: 'MACD ↑ + varredura SM' };
    }
  };
  var api = { ENGINE_VERSION: ENGINE_VERSION, PREMISSAS: PREMISSAS,
    MACD_SWEEP_STRATEGY: MACD_SWEEP_STRATEGY,
    MACD_SWEEP_DEFAULTS: MACD_SWEEP_DEFAULTS,
    parseNumBR: parseNumBR,
    runMoney: runMoney, computeMetrics: computeMetrics,
    defaultConfig: defaultConfig, objective: objective,
    gridCombos: gridCombos, orderCost: orderCost, fnv: fnv,
    dayKeyOf: dayKeyOf, hourOf: hourOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FlowBacktest = api;
  if (typeof document === 'undefined') return;

  /* ================= UI ================= */
  var $ = function (id) { return document.getElementById(id); };
  var LS = 'flowgraph:backtest:';
  var root = null; /* #btView — módulo encaixado no layout */
  var BT_TEMPLATE = '<header class="top"><button type="button" id="btClose" class="btn small" title="Voltar ao gráfico" aria-label="Voltar ao gráfico">← Gráfico</button>\n  <div>\n    <h1>Backtest</h1>\n    <p class="sub">Estilo Profit, com premissas declaradas · fonte Yahoo Finance, delay ~15 min · candle em formação excluído · sem ordem real</p>\n  </div>\n</header>\n<nav class="tabs" role="tablist" aria-label="Seções do backtest">\n  <button data-tab="configurar" class="on" role="tab" aria-selected="true">Configurar</button>\n  <button data-tab="relatorio" role="tab" aria-selected="false">Relatório</button>\n  <button data-tab="otimizacao" role="tab" aria-selected="false">Otimização</button>\n  <button data-tab="salvos" role="tab" aria-selected="false">Salvos / Comparar</button>\n</nav>\n<div class="bt-main">\n<section data-panel="configurar" id="panel-configurar">\n  <div class="grid">\n    <div class="card">\n      <h2>Estratégia</h2>\n      <label class="fld"><span>Estratégia do pool</span>\n        <select id="btStrategy"></select></label>\n      <p id="btStratInfo" class="info"></p>\n      <div id="btParams" class="params"></div>\n      <p id="btPoolNote" class="mut"></p>\n    </div>\n    <div class="card">\n      <h2>Papel e período</h2>\n      <label class="fld"><span>Papel (busca)</span>\n        <input id="btTicker" list="btTickers" value="PETR4" autocomplete="off"\n          autocapitalize="characters" spellcheck="false">\n        <datalist id="btTickers"></datalist></label>\n      <label class="fld"><span>Tempo gráfico</span>\n        <select id="btTf">\n          <option value="15m">15 min</option>\n          <option value="30m">30 min</option>\n          <option value="60m" selected>60 min</option>\n          <option value="1d">Diário</option>\n          <option value="1wk">Semanal</option>\n        </select></label>\n      <div class="row2">\n        <label class="fld"><span>Início</span><input type="date" id="btStart"></label>\n        <label class="fld"><span>Fim</span><input type="date" id="btEnd"></label>\n      </div>\n      <p id="btRangeInfo" class="info">Carregando…</p>\n      <button class="btn" id="btLoad" type="button">Recarregar dados</button>\n      <label class="fld"><span>Warmup — candles antes do início só p/ indicadores</span>\n        <input type="text" inputmode="decimal" data-bt-num="1" id="btWarmup" value="0" min="0" step="10"></label>\n      <p class="mut">O warmup usa candles anteriores ao período (indicadores já nascem\n        aquecidos); sinais só contam dentro do período.</p>\n    </div>\n    <div class="card">\n      <h2>Capital, tamanho e custos</h2>\n      <label class="fld"><span>Capital inicial (R$)</span>\n        <input type="text" inputmode="decimal" data-bt-num="1" id="btCapital" value="100000" min="100" step="1000"></label>\n      <label class="fld"><span>Dimensionamento</span>\n        <select id="btSizing">\n          <option value="pct" selected>% do capital (lote de 100)</option>\n          <option value="qty">Quantidade fixa (lote de 100)</option>\n        </select></label>\n      <div class="row2">\n        <label class="fld"><span>% do capital</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btPct" value="20" min="1" max="100" step="1"></label>\n        <label class="fld"><span>Quantidade</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btQty" value="100" min="100" step="100"></label>\n      </div>\n      <div class="row2">\n        <label class="fld"><span>Corretagem fixa/ordem (R$)</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btCostFixed" value="0" min="0" step="0.5"></label>\n        <label class="fld"><span>Corretagem %/ordem</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btCostPct" value="0,03" min="0" step="0.01"></label>\n      </div>\n      <div class="row2">\n        <label class="fld"><span>Emolumentos %/ordem</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btEmol" value="0,03" min="0" step="0.01"></label>\n        <label class="fld"><span>Slippage adverso (bps)</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btSlip" value="5" min="0" step="1"></label>\n      </div>\n      <p class="mut">Padrão de custo nunca é zero silencioso: 0,03% + 0,03% por ordem\n        e 5 bps de slippage. Ajuste para a sua corretora.</p>\n    </div>\n    <div class="card">\n      <h2>Execução</h2>\n      <label class="fld chk"><input type="checkbox" id="btAllowShort">\n        Permitir vendido <span class="mut">(padrão: só comprado — swing; vendido exige aluguel/margem na vida real)</span></label>\n      <label class="fld chk"><input type="checkbox" id="btFlatten">\n        Zerar no fim do dia <span class="mut">(padrão desligado: swing carrega posição)</span></label>\n      <label class="fld"><span>Tipo de entrada</span>\n        <select id="btEntryType">\n          <option value="mercado" selected>Mercado — abertura do candle seguinte</option>\n          <option value="limite">Limite — abaixo/acima do fechamento do sinal</option>\n        </select></label>\n      <div class="row2">\n        <label class="fld"><span>Offset do limite (%)</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btLimitOff" value="0,5" min="0" step="0.1"></label>\n        <label class="fld"><span>Validade do limite (candles)</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btLimitValid" value="5" min="1" step="1"></label>\n      </div>\n      <label class="fld"><span>Trailing stop (× ATR; 0 = desligado)</span>\n        <input type="text" inputmode="decimal" data-bt-num="1" id="btTrailing" value="0" min="0" step="0.5"></label>\n      <label class="fld chk"><input type="checkbox" id="btWindowOn">\n        Janela de entrada intraday (hora do candle de sinal)</label>\n      <div class="row2">\n        <label class="fld"><span>Das (h)</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btWinFrom" value="10" min="0" max="23"></label>\n        <label class="fld"><span>Até (h)</span>\n          <input type="text" inputmode="decimal" data-bt-num="1" id="btWinTo" value="16" min="1" max="24"></label>\n      </div>\n    </div>\n  </div>\n  <div class="card premissas">\n    <h2>Premissas do motor (gravadas em cada execução)</h2>\n    <ul id="btPremissas"></ul>\n    <p class="mut">Backtest não é prova: parâmetro escolhido no mesmo período é seleção.\n      A validação que falta é paper daqui para frente, regra congelada.</p>\n  </div>\n  <div class="actions">\n    <p id="btFormError" class="bt-form-error" role="alert" hidden></p>\n    <button class="btn primary big" id="btRun" type="button">▶ Rodar backtest</button>\n    <div id="btProgressWrap" hidden>\n      <progress id="btProgress" max="100" value="0"></progress>\n      <span id="btProgressLabel"></span>\n      <button class="btn small" id="btCancelRun" type="button">Cancelar</button>\n    </div>\n  </div>\n</section>\n\n<section data-panel="relatorio" id="panel-relatorio" hidden>\n  <p id="btReportEmpty" class="info">Rode um backtest na aba Configurar para ver o relatório.</p>\n  <div id="btReportBody" hidden>\n    <p id="btRunMeta" class="info"></p>\n    <div id="btMetrics" class="metrics"></div>\n    <div class="card">\n      <h2>Curva de capital <small class="mut">líquida (ciano) × bruta (cinza) — toque para ver o valor</small></h2>\n      <canvas id="btEquity" class="curve"></canvas>\n      <p id="btCurveTip" class="mut"></p>\n      <h2>Drawdown %</h2>\n      <canvas id="btDD" class="curve small"></canvas>\n    </div>\n    <div class="card">\n      <h2>Gráfico e trades <small class="mut">▲ entrada · ● saída · clique num trade da lista</small></h2>\n      <canvas id="btChart" class="chart"></canvas>\n    </div>\n    <div class="card">\n      <h2>Trades</h2>\n      <label class="fld inline"><span>Filtro</span>\n        <select id="btTradeFilter"></select></label>\n      <div class="tblwrap"><table class="tbl">\n        <thead><tr><th>#</th><th>Lado</th><th>Entrada</th><th>Saída</th><th>Motivo</th>\n          <th>Qtd</th><th>Bruto</th><th>Líquido</th><th>MAE / MFE</th></tr></thead>\n        <tbody id="btTradesBody"></tbody>\n      </table></div>\n      <h2>Por mês (saída)</h2>\n      <div class="tblwrap"><table class="tbl">\n        <thead><tr><th>Mês</th><th>Trades</th><th>Líquido</th></tr></thead>\n        <tbody id="btAggBody"></tbody>\n      </table></div>\n    </div>\n    <div class="card">\n      <h2>Salvar e exportar</h2>\n      <div class="row2">\n        <label class="fld"><span>Nome da execução</span>\n          <input id="btSaveName" placeholder="ex.: Trap PETR4 60m 2 anos"></label>\n        <div class="fld"><span>&nbsp;</span>\n          <button class="btn primary" id="btSave" type="button">Salvar execução</button></div>\n      </div>\n      <div class="btnrow">\n        <button class="btn" id="btCsvTrades" type="button">CSV trades</button>\n        <button class="btn" id="btCsvCurve" type="button">CSV curva</button>\n        <button class="btn" id="btNtsl" type="button">Exportar NTSL (Profit)</button>\n      </div>\n      <p class="mut">NTSL só para estratégias clássicas traduzíveis; não compilado —\n        fills e custos no Profit podem diferir das premissas acima.</p>\n    </div>\n  </div>\n</section>\n\n<section data-panel="otimizacao" id="panel-otimizacao" hidden>\n  <div class="card">\n    <h2>Otimização com trava anti-overfitting</h2>\n    <p class="info">Grade início/fim/passo por parâmetro. Otimiza nos primeiros\n      <b>70% do período (treino)</b>; os <b>30% finais (teste)</b> são mostrados uma vez,\n      só para o top-10, sem reotimizar. Objetivo declarado:\n      <b>líquido% − 0,5×|drawdown%| − 2 pontos por trade abaixo do mínimo</b>.\n      Estabilidade = objetivo médio dos vizinhos de grade.</p>\n    <div class="opthead"><span>Parâmetro</span><span>Início</span><span>Fim</span><span>Passo</span></div>\n    <div id="btOptParams"></div>\n    <div class="row2">\n      <label class="fld"><span>Mínimo de trades (penalidade)</span>\n        <input type="text" inputmode="decimal" data-bt-num="1" id="btOptMinTrades" value="10" min="1" step="1"></label>\n      <p class="info" id="btOptEstimate"></p>\n    </div>\n    <div class="btnrow">\n      <button class="btn primary" id="btOptRun" type="button">Otimizar (treino/teste)</button>\n      <button class="btn" id="btWfRun" type="button">Walk-forward 3 folds</button>\n      <button class="btn" id="btOptCancel" type="button">Cancelar</button>\n    </div>\n    <div id="btOptProgressWrap" hidden>\n      <progress id="btOptProgress" max="100" value="0"></progress>\n      <span id="btOptProgressLabel"></span>\n    </div>\n    <p id="btWfResult" class="info"></p>\n    <div class="tblwrap"><table class="tbl">\n      <thead><tr><th>#</th><th>Parâmetros</th>\n        <th data-sort="score" class="sortable">Objetivo</th>\n        <th data-sort="netPct" class="sortable">Treino líquido</th>\n        <th data-sort="trades" class="sortable">Trades</th>\n        <th data-sort="maxDDPct" class="sortable">DD treino</th>\n        <th>Estabilidade</th><th>Teste 30%</th><th></th></tr></thead>\n      <tbody id="btOptBody"><tr><td colspan="9">Sem otimização ainda.</td></tr></tbody>\n    </table></div>\n  </div>\n</section>\n\n<section data-panel="salvos" id="panel-salvos" hidden>\n  <div class="card">\n    <h2>Execuções salvas <small class="mut">(só neste aparelho)</small></h2>\n    <div class="tblwrap"><table class="tbl">\n      <thead><tr><th>Comparar</th><th>Execução</th><th>Líquido</th><th>Trades</th>\n        <th>DD</th><th></th></tr></thead>\n      <tbody id="btSavedBody"></tbody>\n    </table></div>\n    <h2>Comparação</h2>\n    <div id="btCompare"></div>\n  </div>\n</section>\n</div>\n<div id="btToast" role="status" aria-live="polite"></div>';
  var btInited = false, btOpen = false;
  function chartTickerTf() {
    try {
      if (typeof state !== 'undefined' && state && state.ticker)
        return { ticker: state.ticker, tf: state.tf || '60m' };
    } catch (e) {}
    return null;
  }
  function syncEntries() {
    document.querySelectorAll('[data-bt-entry]').forEach(function (b) {
      b.classList.toggle('on', btOpen);
      b.setAttribute('aria-pressed', String(btOpen));
      if (b.getAttribute('role') === 'tab')
        b.setAttribute('aria-selected', String(btOpen));
    });
  }
  function openBacktest() {
    if (!root) return;
    btOpen = true;
    root.hidden = false;
    document.body.classList.add('bt-open');
    if (innerWidth <= 900) {
      document.body.dataset.mobile = 'backtest';
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
    }
    /* vínculo: abre no papel/TF atuais do gráfico */
    var ct = chartTickerTf(), changed = false;
    if (ct) {
      if ($('btTicker').value !== ct.ticker) {
        $('btTicker').value = ct.ticker; changed = true;
      }
      if ($('btTf').value !== ct.tf) { $('btTf').value = ct.tf; changed = true; }
      /* período digitado preservado; loadData só ajusta à faixa */
    }
    if (!btInited) {
      btInited = true;
      loadStrategies().then(function () { return loadData(); })
        .catch(function () {}).then(loadSaved);
    } else if (changed) {
      loadData().catch(function () {});
    }
    syncEntries();
  }
  function closeBacktest() {
    if (!root) return;
    btOpen = false;
    root.hidden = true;
    document.body.classList.remove('bt-open');
    if (document.body.dataset.mobile === 'backtest') {
      document.body.dataset.mobile = 'grafico';
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
    }
    if (typeof resize === 'function') resize();
    syncEntries();
  }
  api.open = openBacktest; api.close = closeBacktest;
  api.isOpen = function () { return btOpen; };
  function buildView() {
    root = document.createElement('section');
    root.id = 'btView';
    root.hidden = true;
    root.setAttribute('aria-label', 'Backtest');
    root.innerHTML = BT_TEMPLATE;
    var main = document.getElementById('main');
    var rail = document.getElementById('wsRail');
    if (main) main.insertBefore(root, rail || null);
    else document.body.appendChild(root);
    /* entrada no trilho direito de módulos */
    if (rail && !rail.querySelector('[data-bt-entry]')) {
      var rb = document.createElement('button');
      rb.type = 'button'; rb.dataset.btEntry = 'rail';
      rb.setAttribute('data-bt-entry', 'rail');
      rb.setAttribute('aria-pressed', 'false');
      rb.title = 'Backtest — estratégias com premissas declaradas';
      rb.innerHTML = '<span class="ws-rail-ico" aria-hidden="true">🧪</span>' +
        '<span class="ws-rail-label">Backtest</span>';
      rb.onclick = function () { btOpen ? closeBacktest() : openBacktest(); };
      rail.appendChild(rb);
    }
    /* entrada no celular: aba nos destinos */
    var tabs = document.getElementById('mobileTabs');
    if (tabs && !tabs.querySelector('[data-bt-entry]')) {
      var tb = document.createElement('button');
      tb.type = 'button'; tb.setAttribute('role', 'tab');
      tb.setAttribute('aria-selected', 'false');
      tb.setAttribute('data-bt-entry', 'tab');
      tb.setAttribute('data-mobile-tab', 'backtest');
      tb.textContent = 'Backtest';
      tb.onclick = function () { openBacktest(); };
      tabs.appendChild(tb);
    }
    /* outras abas do celular fecham o Backtest */
    document.querySelectorAll('[data-mobile-tab]').forEach(function (b) {
      if (b.dataset.mobileTab === 'backtest') return;
      b.addEventListener('click', function () {
        if (btOpen) closeBacktest();
      });
    });
    /* entrada no menu ⋯ Mais */
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () {
        var menu = document.querySelector('.menu-pop[data-more]');
        if (!menu || menu.querySelector('[data-bt-more]')) return;
        var btn = document.createElement('button');
        btn.type = 'button'; btn.setAttribute('data-bt-more', '1');
        btn.textContent = '🧪 Backtest';
        btn.onclick = function () {
          if (typeof closeMenus === 'function') closeMenus();
          openBacktest();
        };
        menu.appendChild(btn);
      }).observe(document.body, { childList: true });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && btOpen &&
          !/INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || ''))
        closeBacktest();
    });
  }

  var TF_SEC = { '15m': 900, '30m': 1800, '60m': 3600, '1d': 86400, '1wk': 604800 };
  var TF_RANGE = { '15m': ['15m', '1mo'], '30m': ['30m', '1mo'],
    '60m': ['60m', '2y'], '1d': ['1d', '5y'], '1wk': ['1d', '5y'] };
  var btState = { strategies: [], bars: [], barsMeta: null, result: null,
    runCfg: null, optRows: [], optCancel: false, running: false,
    selectedTrade: -1, chartCenter: null, saved: [], compareIds: [],
    loadedFor: null, loadPromise: null, paramCache: {}, optCache: {},
    lastStrategyId: null };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g,
    function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var fmtBRL = function (v) { if (!isFinite(v)) return '—';
    return (v < 0 ? '−R$ ' : 'R$ ') +
    Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var fmtPct = function (v, d) { if (!isFinite(v)) return '—';
    return (v > 0 ? '+' : '') +
    v.toLocaleString('pt-BR', { minimumFractionDigits: d == null ? 2 : d,
      maximumFractionDigits: d == null ? 2 : d }) + '%'; };
  var fmtNum = function (v, d) { return isFinite(v)
    ? v.toLocaleString('pt-BR', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 })
    : '∞'; };
  var fmtDate = function (t) {
    return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo',
      day: '2-digit', month: '2-digit', year: '2-digit',
      hour: '2-digit', minute: '2-digit' }).format(new Date(t * 1000));
  };
  var fmtDay = function (t) {
    return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo',
      day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(t * 1000));
  };
  function toast(msg) {
    var el = $('btToast'); el.textContent = msg; el.classList.add('show');
    setTimeout(function () { el.classList.remove('show'); }, 3400);
  }
  /* ---------- estratégias: pool + clássicas extraídas da oficial ---------- */
  function loadStrategies() {
    var pool = (global.LabStrategies && global.LabStrategies.STRATEGIES) || [];
    btState.strategies = pool.map(function (s) {
      return Object.assign({}, s, { group: 'Pool do Laboratório' });
    });
    btState.strategies.push(Object.assign({}, MACD_SWEEP_STRATEGY));
    return fetch('js/modules/08-strategies.js').then(function (r) { return r.text(); })
      .then(function (txt) {
        var a = txt.indexOf('const CLASSIC_STRATS=[');
        var b = txt.indexOf('];\nfunction allStrategies');
        if (a >= 0 && b > a) {
          var classics = new Function('return ' +
            txt.slice(a + 'const CLASSIC_STRATS='.length, b + 1))();
          classics.forEach(function (s) {
            btState.strategies.push(Object.assign({}, s, { group: 'Clássicas do Profit' }));
          });
        }
      }).catch(function () { /* só pool */ })
      .then(renderStrategyOptions);
  }
  function curStrategy() {
    return btState.strategies.find(function (s) { return s.id === $('btStrategy').value; }) ||
      btState.strategies[0];
  }
  function renderStrategyOptions() {
    var sel = $('btStrategy');
    /* agrupado por veredito; reprovada marcada, clássicas separadas */
    var ORDER = [
      ['Aprovada nos testes', function (s) { return s.status === 'aprovada'; }],
      ['Promissoras', function (s) { return s.status === 'promissora'; }],
      ['Experimentais', function (s) {
        return s.group !== 'Clássicas do Profit' &&
          ['aprovada', 'promissora', 'reprovada'].indexOf(s.status) < 0; }],
      ['Clássicas do Profit', function (s) { return s.group === 'Clássicas do Profit'; }],
      ['Reprovada — só comparação', function (s) { return s.status === 'reprovada'; }]
    ];
    sel.innerHTML = ORDER.map(function (pair) {
      var list = btState.strategies.filter(pair[1]);
      if (!list.length) return '';
      return '<optgroup label="' + esc(pair[0]) + '">' + list.map(function (s) {
        var sub = (s.status || '') +
          ((s.timeframes && s.timeframes.length)
            ? ' · TF ' + s.timeframes.join('/') : '');
        return '<option value="' + esc(s.id) + '" data-main="' + esc(s.name) +
          '" data-sub="' + esc(sub) + '"' +
          (s.status === 'reprovada' ? ' data-tone="reprovada"' : '') + '>' +
          esc(s.name) + ' (' + esc(s.status || '') + ')</option>';
      }).join('') + '</optgroup>';
    }).join('');
    sel.value = 'trap';
    if (!curStrategy() || curStrategy().id !== 'trap') sel.selectedIndex = 0;
    renderParams(); renderStrategyInfo();
  }
  function paramBounds(p) {
    var def = typeof p.def === 'number' ? p.def : 0;
    return { min: 0, max: Math.max(def * 5, def + 10, 1), step: p.step || 1 };
  }
  function renderStrategyInfo() {
    var s = curStrategy(); if (!s) return;
    var extra = '';
    if (s.id === 'macd_varredura_sm') {
      var tf = $('btTf') ? $('btTf').value : '1d';
      var p = readParams();
      var changed = Object.keys(MACD_SWEEP_DEFAULTS).some(function (k) {
        return p[k] != null && Number(p[k]) !== MACD_SWEEP_DEFAULTS[k];
      });
      extra = '<br><b>' + (changed
        ? '⚠ Exploração: parâmetros diferentes do padrão congelado do paper (hash b625b696). Não altera o paper.'
        : 'Padrão congelado do paper (hash b625b696).') + '</b>' +
        (tf !== '1d'
          ? '<br>⚠ TF indicado é o diário; em ' + esc(tf) +
            ' é exploração fora do teste original.'
          : '');
    }
    $('btStratInfo').innerHTML = '<b>' + esc(s.name) + '</b> · ' + esc(s.author || '') +
      ' · TFs indicados: ' + esc((s.timeframes || []).join(', ')) +
      '<br>' + esc(s.description || '') + extra;
    var fora = btState.strategies.filter(function (x) { return x.id === 'crisp123'; });
    $('btPoolNote').textContent = 'Entram no backtest: ' + btState.strategies.length +
      ' estratégias (' + btState.strategies.map(function (x) { return x.id; }).join(', ') +
      '). Fora: montador personalizado (regra montada no gráfico, sem definição salva aqui)' +
      (fora.length ? '; 1-2-3 de Mark Crisp entra só como comparação — reprovada nos testes (−92,90R na matriz).' : '.') +
      ' Mesma regra da coloração/execução paper; muda a contabilidade (R$ com custos/slippage), declarado nas premissas.';
  }
  function saveParamCache() {
    var id = btState.lastStrategyId;
    if (!id) return;
    var raw = {};
    (root || document).querySelectorAll('[data-param]').forEach(function (el) {
      raw[el.dataset.param] = el.dataset.ptype === 'bool' ? el.checked : el.value;
    });
    if (Object.keys(raw).length) btState.paramCache[id] = raw;
    var opt = {};
    (root || document).querySelectorAll('[data-opt]').forEach(function (el) {
      var k = el.dataset.opt, q = function (a) {
        var x = (root || document).querySelector('[data-opt-' + a + '="' + k + '"]');
        return x ? x.value : '';
      };
      opt[k] = { on: el.checked, start: q('start'), end: q('end'), step: q('step') };
    });
    if (Object.keys(opt).length) btState.optCache[id] = opt;
  }
  function renderParams() {
    var s = curStrategy(); if (!s) return;
    var cache = btState.paramCache[s.id] || {};
    $('btParams').innerHTML = (s.params || []).map(function (p) {
      var cached = cache[p.key];
      if (p.type === 'bool')
        return '<label class="fld chk"><input type="checkbox" data-param="' + esc(p.key) +
          '" data-ptype="bool"' + ((cached != null ? cached : p.def) ? ' checked' : '') +
          '> ' + esc(p.label) + '</label>';
      if (p.type === 'select' || p.options)
        return '<label class="fld"><span>' + esc(p.label) + '</span><select data-param="' +
          esc(p.key) + '" data-ptype="select">' + (p.options || []).map(function (o) {
            return '<option value="' + esc(o.value) + '"' +
              (o.value === (cached != null ? cached : p.def) ? ' selected' : '') +
              '>' + esc(o.label) + '</option>';
          }).join('') + '</select></label>';
      var bd = paramBounds(p);
      return '<label class="fld"><span>' + esc(p.label) + '</span>' +
        '<input type="text" inputmode="decimal" data-bt-num="1" data-param="' +
        esc(p.key) + '" data-ptype="number" data-label="' + esc(p.label) +
        '" value="' + esc(cached != null ? cached : fmtInputNum(p.def)) +
        '" min="' + bd.min + '" max="' + bd.max + '" step="' + bd.step + '"></label>';
    }).join('') || '<p class="mut">Sem parâmetros.</p>';
    btState.lastStrategyId = s.id;
    renderOptParams();
  }
  function readParams() {
    var out = {};
    (root || document).querySelectorAll('[data-param]').forEach(function (el) {
      var t = el.dataset.ptype;
      out[el.dataset.param] = t === 'bool' ? el.checked
        : t === 'number' ? parseNumBR(el.value) : el.value;
    });
    return out;
  }
  function applyParams(params) {
    (root || document).querySelectorAll('[data-param]').forEach(function (el) {
      var v = params[el.dataset.param];
      if (v == null) return;
      if (el.dataset.ptype === 'bool') el.checked = !!v;
      else el.value = el.dataset.ptype === 'number' ? fmtInputNum(v) : v;
    });
  }
  /* ---------- dados ---------- */
  function normalizeTicker(t) {
    return String(t || '').toUpperCase().replace(/\.SA$/, '').replace(/[^A-Z0-9]/g, '');
  }
  var RENAMED = { ELET3: 'AXIA3', ELET6: 'AXIA3', EMBR3: 'EMBJ3', CCRO3: 'MOTV3' };
  function parseYahoo(json) {
    if (json && typeof json.contents === 'string') {
      try { json = JSON.parse(json.contents); } catch (e) { return null; }
    }
    var res = json && json.chart && json.chart.result && json.chart.result[0];
    if (!res || !Array.isArray(res.timestamp)) return null;
    var q = (res.indicators && res.indicators.quote && res.indicators.quote[0]) || {};
    var bars = [], seen = {};
    res.timestamp.forEach(function (t, i) {
      var o = q.open && q.open[i], h = q.high && q.high[i], l = q.low && q.low[i],
        c = q.close && q.close[i], v = (q.volume && q.volume[i]) || 0;
      if (![t, o, h, l, c].every(function (x) { return x != null && isFinite(x); }) ||
          o <= 0 || h < l || seen[t]) return;
      seen[t] = 1;
      var r4 = function (x) { return Math.round(x * 10000) / 10000; };
      bars.push({ t: t, o: r4(o), h: r4(Math.max(h, o, c)),
        l: r4(Math.min(l, o, c)), c: r4(c), v: isFinite(v) ? v : 0 });
    });
    bars.sort(function (a, b) { return a.t - b.t; });
    return bars.length ? bars : null;
  }
  function toWeekly(bars) {
    if (global.LabEngine && global.LabEngine.toWeekly) return global.LabEngine.toWeekly(bars);
    return bars;
  }
  function dropForming(bars, tf) {
    var now = Date.now() / 1000, dur = TF_SEC[tf] || 86400;
    return bars.filter(function (b) { return b.t + dur <= now; });
  }
  function fetchBars(ticker, tf) {
    var sym = RENAMED[ticker] || ticker;
    var pr = TF_RANGE[tf];
    var inner = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
      encodeURIComponent(sym + '.SA') + '?interval=' + pr[0] + '&range=' + pr[1] +
      '&includePrePost=false';
    var urls = [
      'https://flow-ia-dados.rafadibike.workers.dev/?url=' + encodeURIComponent(inner),
      'https://corsproxy.link/?' + encodeURIComponent(inner),
      'https://api.allorigins.win/get?url=' + encodeURIComponent(inner)
    ];
    var chain = Promise.reject(new Error('sem rota'));
    urls.forEach(function (u) {
      chain = chain.catch(function () {
        return fetch(u).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        }).then(function (j) {
          var bars = parseYahoo(j);
          if (!bars) throw new Error('resposta sem candles');
          return { bars: bars, source: 'Yahoo Finance via proxy (delay ~15 min)' };
        });
      });
    });
    return chain.catch(function () {
      return fetch('data-pro/' + ticker + '.json').then(function (r) {
        if (!r.ok) throw new Error('sem snapshot');
        return r.json();
      }).then(function (d) {
        var key = tf === '1wk' ? '1d' : tf;
        var rows = (d.series && d.series[key]) || [];
        if (!rows.length) throw new Error('snapshot sem TF');
        return { bars: rows.map(function (r) {
            return { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] || 0 };
          }), source: 'Snapshot local Yahoo (' + (d.generatedAt || 'sem data') + ')' };
      });
    }).then(function (out) {
      var bars = tf === '1wk' ? toWeekly(out.bars) : out.bars;
      bars = dropForming(bars, tf);
      return { bars: bars, source: out.source, symbol: sym };
    });
  }
  var loadSeq = 0;
  function loadData() {
    var ticker = normalizeTicker($('btTicker').value) || 'PETR4';
    var tf = $('btTf').value;
    var seq = ++loadSeq; /* só a carga mais recente escreve o estado */
    $('btRangeInfo').textContent = 'Buscando candles reais de ' + ticker + '…';
    var promise = fetchBars(ticker, tf).then(function (out) {
      if (seq !== loadSeq) return out;
      btState.bars = out.bars; btState.barsMeta = out;
      btState.loadedFor = { ticker: ticker, tf: tf };
      var a = out.bars[0], b = out.bars[out.bars.length - 1];
      $('btRangeInfo').innerHTML = '<b>' + esc(ticker) + '</b> · ' + out.bars.length +
        ' candles · disponível de <b>' + fmtDay(a.t) + '</b> a <b>' + fmtDay(b.t) +
        '</b> · ' + esc(out.source) + ' · candle em formação excluído.';
      /* período digitado é preservado; só ajusta se cair fora da faixa */
      var clamped = false;
      if (!$('btStart').value) $('btStart').value = dayKeyOf(a.t);
      else if ($('btStart').value < dayKeyOf(a.t)) {
        $('btStart').value = dayKeyOf(a.t); clamped = true;
      }
      if (!$('btEnd').value) $('btEnd').value = dayKeyOf(b.t);
      else if ($('btEnd').value > dayKeyOf(b.t)) {
        $('btEnd').value = dayKeyOf(b.t); clamped = true;
      }
      if (clamped) toast('Período ajustado para a faixa disponível de ' +
        ticker + ' (' + fmtDay(a.t) + ' a ' + fmtDay(b.t) + ').');
      return out;
    }).catch(function (e) {
      if (seq !== loadSeq) throw e;
      $('btRangeInfo').innerHTML = '<span class="bad">Sem dados reais para ' + esc(ticker) +
        ' neste TF (' + esc(e.message) + '). Nenhum preço foi inventado.</span>';
      btState.bars = []; btState.loadedFor = null;
      throw e;
    });
    btState.loadPromise = promise;
    promise.catch(function () {}).then(function () {
      if (btState.loadPromise === promise) btState.loadPromise = null;
    });
    return promise;
  }
  /* Rodar espera os dados do papel/TF que estão nos campos — nunca
     executa com candle velho de outro papel/TF nem falha em silêncio. */
  function ensureData() {
    var ticker = normalizeTicker($('btTicker').value) || 'PETR4';
    var tf = $('btTf').value;
    if (btState.loadedFor && btState.loadedFor.ticker === ticker &&
        btState.loadedFor.tf === tf && btState.bars.length)
      return Promise.resolve();
    if (btState.loadPromise) return btState.loadPromise.then(ensureData);
    return loadData();
  }
  /* ---------- configuração ---------- */
  var FIELD_LABELS = { btWarmup: 'Warmup', btCapital: 'Capital inicial',
    btPct: '% do capital', btQty: 'Quantidade',
    btCostFixed: 'Corretagem fixa/ordem', btCostPct: 'Corretagem %/ordem',
    btEmol: 'Emolumentos %/ordem', btSlip: 'Slippage (bps)',
    btLimitOff: 'Offset do limite (%)',
    btLimitValid: 'Validade do limite (candles)',
    btTrailing: 'Trailing stop (× ATR)', btWinFrom: 'Janela — das (h)',
    btWinTo: 'Janela — até (h)', btOptMinTrades: 'Mínimo de trades' };
  function fieldLabel(el) {
    if (el.dataset.label) return el.dataset.label;
    if (FIELD_LABELS[el.id]) return FIELD_LABELS[el.id];
    var lab = el.closest && el.closest('label');
    var span = lab && lab.querySelector('span');
    return span ? span.textContent.trim() : (el.id || 'Campo');
  }
  function setFieldError(el, msg) {
    el.classList.toggle('bt-invalid', !!msg);
    if (msg) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
    var host = (el.closest && el.closest('label')) || el.parentNode;
    if (!host) return;
    var err = host.querySelector(':scope > .bt-field-error');
    if (!msg) { if (err) err.remove(); return; }
    if (!err) {
      err = document.createElement('small');
      err.className = 'bt-field-error'; err.setAttribute('role', 'alert');
      host.appendChild(err);
    }
    err.textContent = msg;
  }
  /* Valida os campos numéricos de um escopo; erro junto ao campo e
     lista devolvida p/ resumo. Vazio/inválido nunca vira padrão. */
  function validateNumFields(scope) {
    var errs = [];
    (scope || root || document).querySelectorAll('[data-bt-num]').forEach(function (el) {
      if (el.closest('[hidden]')) return;
      var v = parseNumBR(el.value), label = fieldLabel(el), msg = '';
      var min = el.getAttribute('min'), max = el.getAttribute('max');
      if (!isFinite(v)) msg = label + ': digite um número (aceita vírgula, ex.: 2,5).';
      else if (min != null && v < parseFloat(min))
        msg = label + ': mínimo ' + fmtInputNum(min) + '.';
      else if (max != null && v > parseFloat(max))
        msg = label + ': máximo ' + fmtInputNum(max) + '.';
      setFieldError(el, msg);
      if (msg) errs.push({ el: el, msg: msg });
    });
    return errs;
  }
  function showFormErrors(errs, summaryEl) {
    var box = summaryEl || $('btFormError');
    if (!errs.length) { if (box) box.hidden = true; return false; }
    var msgs = errs.map(function (e) { return e.msg || e; });
    if (box) {
      box.hidden = false;
      box.textContent = 'Não executou — confira: ' + msgs.join(' ');
    }
    toast('Não executou: ' + msgs[0]);
    var first = errs[0] && errs[0].el;
    if (first) {
      first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setTimeout(function () { try { first.focus(); } catch (e) {} }, 250);
    }
    return true;
  }
  function readConfig() {
    var num = function (id) { return parseNumBR($(id).value); };
    var cfg = defaultConfig();
    cfg.params = readParams();
    cfg.capital = num('btCapital');
    cfg.sizingMode = $('btSizing').value;
    cfg.qty = Math.max(100, Math.round(num('btQty') / 100) * 100);
    cfg.pctCapital = num('btPct');
    cfg.allowShort = $('btAllowShort').checked;
    cfg.flattenEod = $('btFlatten').checked;
    cfg.costs = { fixed: num('btCostFixed'), pct: num('btCostPct'),
      emolPct: num('btEmol') };
    cfg.slippageBps = num('btSlip');
    cfg.entryType = $('btEntryType').value;
    cfg.limitOffsetPct = num('btLimitOff');
    cfg.limitValidBars = Math.max(1, Math.round(num('btLimitValid')));
    cfg.trailingAtr = num('btTrailing');
    cfg.warmup = Math.max(0, Math.round(num('btWarmup')));
    cfg.entryWindow = $('btWindowOn').checked
      ? { from: Math.round(num('btWinFrom')), to: Math.round(num('btWinTo')) }
      : null;
    return cfg;
  }
  function periodIdx() {
    var start = $('btStart').value, end = $('btEnd').value;
    var from = 0, to = btState.bars.length - 1;
    btState.bars.forEach(function (b, i) {
      var k = dayKeyOf(b.t);
      if (start && k < start) from = i + 1;
      if (end && k <= end) to = i;
    });
    return { from: Math.min(from, btState.bars.length - 1), to: to };
  }
  function validate(cfg) {
    var errs = validateNumFields($('panel-configurar'));
    if (!normalizeTicker($('btTicker').value))
      errs.push({ el: $('btTicker'), msg: 'Papel: digite um código, ex.: PETR4.' });
    if (!btState.bars.length)
      errs.push('Sem dados reais carregados para este papel/TF — toque em Recarregar dados.');
    else {
      var p = periodIdx(), n = p.to - p.from + 1;
      if ($('btStart').value && $('btEnd').value &&
          $('btStart').value > $('btEnd').value)
        errs.push({ el: $('btStart'),
          msg: 'Período: início depois do fim — corrija as datas.' });
      else if (n < 30)
        errs.push({ el: $('btStart'), msg: 'Período com ' + Math.max(0, n) +
          ' candles (mínimo 30) — amplie Início/Fim.' });
    }
    if (cfg.entryWindow && cfg.entryWindow.to <= cfg.entryWindow.from)
      errs.push({ el: $('btWinTo'),
        msg: 'Janela de entrada: “Até” precisa ser maior que “Das”.' });
    return errs;
  }
  function runBacktestUI() {
    if (btState.running) {
      toast('Já está rodando — aguarde terminar ou cancele.');
      return;
    }
    btState.running = true;
    $('btProgressWrap').hidden = false;
    $('btProgress').value = 15;
    $('btProgressLabel').textContent = 'Conferindo campos e dados…';
    ensureData().then(function () {
      var cfg = readConfig();
      if (showFormErrors(validate(cfg))) return;
      var p = periodIdx();
      cfg.fromIdx = p.from; cfg.toIdx = p.to;
      $('btProgress').value = 40;
      $('btProgressLabel').textContent = 'Rodando candle a candle…';
      var t0 = performance.now();
      return new Promise(function (resolve) {
        setTimeout(function () {
          try {
            var ctx = global.LabEngine.buildContext(btState.bars);
            var res = runMoney(btState.bars, curStrategy(), cfg, ctx);
            res.elapsedMs = performance.now() - t0;
            btState.result = res; btState.runCfg = cfg;
            btState.selectedTrade = -1; btState.chartCenter = null;
            renderReport();
            switchTab('relatorio');
            toast(res.metrics.trades + ' trades · líquido ' +
              fmtBRL(res.metrics.net) + ' em ' +
              Math.round(res.elapsedMs) + ' ms');
          } catch (e) {
            showFormErrors(['Erro ao executar: ' + e.message]);
          }
          resolve();
        }, 30);
      });
    }).catch(function (e) {
      showFormErrors(['Sem dados reais para ' +
        (normalizeTicker($('btTicker').value) || 'o papel') + ' neste TF (' +
        e.message + '). Confira o papel ou toque em Recarregar dados.']);
    }).then(function () {
      btState.running = false;
      $('btProgressWrap').hidden = true;
    });
  }
  /* ---------- relatório ---------- */
  function metricCards(m, cfg) {
    var card = function (label, value, cls, hint) {
      return '<div class="mcard"><span>' + label + '</span><b class="' + (cls || '') +
        '">' + value + '</b>' + (hint ? '<small>' + hint + '</small>' : '') + '</div>';
    };
    var pos = function (v) { return v >= 0 ? 'good' : 'bad'; };
    return [
      card('Lucro líquido', fmtBRL(m.net), pos(m.net), fmtPct(m.netPct) + ' sobre ' + fmtBRL(cfg.capital)),
      card('Lucro bruto', fmtBRL(m.gross), pos(m.gross), fmtPct(m.grossPct) + ' sem custos/slippage'),
      card('CAGR', fmtPct(m.cagr), pos(m.cagr), fmtNum(m.years, 2) + ' anos de período'),
      card('Trades', fmtNum(m.trades), '', m.ambiguous + ' ambíguos · ' + m.forced + ' forçados'),
      card('Win rate', fmtPct(m.winRate, 1), '', 'trades líquidos > 0'),
      card('Profit factor', fmtNum(m.profitFactor, 2), pos(m.profitFactor - 1), 'ganhos ÷ |perdas|'),
      card('Payoff', fmtNum(m.payoff, 2), '', 'ganho médio ÷ perda média'),
      card('Expectância', fmtBRL(m.expectancy), pos(m.expectancy), fmtNum(m.expectancyR, 3) + ' R/trade'),
      card('Maior ganho', fmtBRL(m.best), 'good', ''),
      card('Maior perda', fmtBRL(m.worst), 'bad', ''),
      card('Drawdown máx', fmtBRL(m.maxDD), 'bad',
        fmtPct(m.maxDDPct) + ' · ' + m.ddDurationBars + ' candles'),
      card('Sharpe', fmtNum(m.sharpe, 2), '', 'diário, rf=0, ×√252'),
      card('Sortino', fmtNum(m.sortino, 2), '', 'desvio só de dias negativos'),
      card('Exposição', fmtPct(m.exposurePct, 1), '', 'candles em posição'),
      card('Custos totais', fmtBRL(-m.costs), 'bad', 'corretagem + % + emolumentos'),
      card('Maior gap adverso', fmtPct(-m.worstGapPct), 'bad', 'contra posição aberta')
    ].join('');
  }
  function drawLine(canvas, series, opts) {
    opts = opts || {};
    var dpr = Math.min(2, global.devicePixelRatio || 1);
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = w * dpr; canvas.height = h * dpr;
    var g = canvas.getContext('2d'); g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    var all = [];
    series.forEach(function (s) { s.points.forEach(function (p) { all.push(p.v); }); });
    if (!all.length) return;
    var min = Math.min.apply(null, all), max = Math.max.apply(null, all);
    if (opts.zero) { min = Math.min(min, 0); max = Math.max(max, 0); }
    var pad = (max - min) * 0.08 || 1; min -= pad; max += pad;
    var X = function (k, n) { return 6 + (w - 12) * (n < 2 ? 0 : k / (n - 1)); };
    var Y = function (v) { return 6 + (h - 22) * (1 - (v - min) / (max - min)); };
    g.strokeStyle = 'rgba(148,163,184,.25)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(6, Y(opts.zero ? 0 : min + pad)); g.lineTo(w - 6, Y(opts.zero ? 0 : min + pad)); g.stroke();
    series.forEach(function (s) {
      g.strokeStyle = s.color; g.lineWidth = s.width || 2; g.beginPath();
      s.points.forEach(function (p, k) {
        var x = X(k, s.points.length), y = Y(p.v);
        if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.stroke();
      if (s.fill) {
        g.lineTo(X(s.points.length - 1, s.points.length), Y(opts.zero ? 0 : min + pad));
        g.lineTo(X(0, s.points.length), Y(opts.zero ? 0 : min + pad));
        g.closePath(); g.fillStyle = s.fill; g.fill();
      }
    });
    g.fillStyle = '#8A94A8'; g.font = '11px system-ui';
    g.fillText(opts.fmt ? opts.fmt(max - pad) : fmtNum(max - pad), 8, 14);
    g.fillText(opts.fmt ? opts.fmt(min + pad) : fmtNum(min + pad), 8, h - 6);
    canvas._series = series; canvas._geom = { w: w, h: h, min: min, max: max };
  }
  function drawChart() {
    var canvas = $('btChart'); if (!canvas || !btState.bars.length) return;
    var dpr = Math.min(2, global.devicePixelRatio || 1);
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = w * dpr; canvas.height = h * dpr;
    var g = canvas.getContext('2d'); g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    var res = btState.result;
    var end = res ? res.toIdx : btState.bars.length - 1;
    var center = btState.chartCenter != null ? btState.chartCenter : end;
    var span = Math.max(40, Math.min(240, Math.floor(w / 4)));
    var a = Math.max(0, Math.min(center - Math.floor(span / 2), btState.bars.length - span));
    var bIdx = Math.min(btState.bars.length - 1, a + span - 1);
    var slice = btState.bars.slice(a, bIdx + 1);
    var min = Infinity, max = -Infinity;
    slice.forEach(function (x) { min = Math.min(min, x.l); max = Math.max(max, x.h); });
    var pad = (max - min) * 0.08 || 1; min -= pad; max += pad;
    var cw = (w - 56) / slice.length;
    var Y = function (v) { return 8 + (h - 34) * (1 - (v - min) / (max - min)); };
    g.font = '11px system-ui'; g.fillStyle = '#8A94A8';
    for (var gi = 0; gi <= 4; gi++) {
      var gv = min + (max - min) * gi / 4, gy = Y(gv);
      g.strokeStyle = 'rgba(148,163,184,.15)';
      g.beginPath(); g.moveTo(0, gy); g.lineTo(w - 52, gy); g.stroke();
      g.fillText(gv.toLocaleString('pt-BR', { minimumFractionDigits: 2 }), w - 50, gy + 4);
    }
    slice.forEach(function (x, k) {
      var cx = 4 + k * cw + cw / 2;
      var up = x.c >= x.o;
      g.strokeStyle = g.fillStyle = up ? '#16C784' : '#F6465D';
      g.beginPath(); g.moveTo(cx, Y(x.h)); g.lineTo(cx, Y(x.l)); g.stroke();
      var y1 = Y(Math.max(x.o, x.c)), y2 = Y(Math.min(x.o, x.c));
      g.fillRect(cx - Math.max(1, cw * 0.32), y1, Math.max(2, cw * 0.64), Math.max(1, y2 - y1));
    });
    if (res) res.trades.forEach(function (t, ti) {
      var sel = ti === btState.selectedTrade;
      [[t.entryIdx, t.entry, t.side === 1 ? '▲' : '▼', '#22D3EE'],
       [t.exitIdx, t.exit, '●', t.net >= 0 ? '#16C784' : '#F6465D']].forEach(function (mk) {
        if (mk[0] < a || mk[0] > bIdx) return;
        var x = 4 + (mk[0] - a) * cw + cw / 2, y = Y(mk[1]);
        g.fillStyle = mk[3]; g.font = (sel ? 'bold 15px' : '12px') + ' system-ui';
        g.textAlign = 'center'; g.fillText(mk[2], x, y - 6); g.textAlign = 'left';
        if (sel) { g.strokeStyle = mk[3]; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); }
      });
    });
    g.fillStyle = '#8A94A8'; g.font = '11px system-ui';
    g.fillText(fmtDay(slice[0].t), 6, h - 8);
    var last = fmtDay(slice[slice.length - 1].t);
    g.fillText(last, w - 56 - g.measureText(last).width, h - 8);
  }
  function aggregates(trades) {
    var by = {};
    trades.forEach(function (t) {
      var d = new Date(t.exitTime * 1000);
      var key = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
      by[key] = by[key] || { n: 0, net: 0 };
      by[key].n++; by[key].net += t.net;
    });
    return Object.keys(by).sort().map(function (k) {
      return '<tr><td>' + k + '</td><td>' + by[k].n + '</td><td class="' +
        (by[k].net >= 0 ? 'good' : 'bad') + '">' + fmtBRL(by[k].net) + '</td></tr>';
    }).join('');
  }
  function renderTrades() {
    var res = btState.result; if (!res) return;
    var f = $('btTradeFilter').value;
    var rows = res.trades.map(function (t, i) { return { t: t, i: i }; })
      .filter(function (x) {
        if (f === 'ganho') return x.t.net > 0;
        if (f === 'perda') return x.t.net <= 0;
        if (f.indexOf('motivo:') === 0) return x.t.reason === f.slice(7);
        if (f.indexOf('ano:') === 0)
          return String(new Date(x.t.exitTime * 1000).getUTCFullYear()) === f.slice(4);
        return true;
      });
    $('btTradesBody').innerHTML = rows.map(function (x) {
      var t = x.t;
      return '<tr data-trade="' + x.i + '" class="' +
        (x.i === btState.selectedTrade ? 'sel' : '') + '" tabindex="0">' +
        '<td>' + (x.i + 1) + '</td><td>' + (t.side === 1 ? 'Compra' : 'Venda') + '</td>' +
        '<td>' + fmtDate(t.entryTime) + '<br>' + fmtNum(t.entry, 2) + '</td>' +
        '<td>' + fmtDate(t.exitTime) + '<br>' + fmtNum(t.exit, 2) + '</td>' +
        '<td>' + esc(t.reason) + (t.ambiguous ? ' ⚠' : '') + (t.forced ? ' (forçada)' : '') + '</td>' +
        '<td>' + fmtNum(t.qty) + '</td>' +
        '<td class="' + (t.gross >= 0 ? 'good' : 'bad') + '">' + fmtBRL(t.gross) + '</td>' +
        '<td class="' + (t.net >= 0 ? 'good' : 'bad') + '"><b>' + fmtBRL(t.net) + '</b><br>' +
        fmtNum(t.netR, 2) + 'R</td>' +
        '<td>' + fmtBRL(t.mae) + ' / ' + fmtBRL(t.mfe) + '</td></tr>';
    }).join('') || '<tr><td colspan="9">Nenhum trade neste filtro.</td></tr>';
    (root || document).querySelectorAll('[data-trade]').forEach(function (row) {
      var pick = function () {
        btState.selectedTrade = parseInt(row.dataset.trade, 10);
        var t = btState.result.trades[btState.selectedTrade];
        btState.chartCenter = Math.round((t.entryIdx + t.exitIdx) / 2);
        renderTrades(); drawChart();
        $('btChart').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      row.addEventListener('click', pick);
      row.addEventListener('keydown', function (e) { if (e.key === 'Enter') pick(); });
    });
  }
  function renderReport() {
    var res = btState.result, cfg = btState.runCfg;
    if (!res) return;
    var m = res.metrics;
    $('btReportEmpty').hidden = true;
    $('btReportBody').hidden = false;
    $('btRunMeta').innerHTML = '<b>' + esc(curStrategy().name) + '</b> · ' +
      esc(normalizeTicker($('btTicker').value)) + ' ' + esc($('btTf').value) + ' · ' +
      fmtDay(btState.bars[res.fromIdx].t) + ' a ' + fmtDay(btState.bars[res.toIdx].t) +
      ' · ' + (res.toIdx - res.fromIdx + 1) + ' candles · sinais ' + res.signals +
      ' · rejeitados ' + res.rejected + ' · hash <code>' + res.hash + '</code> · motor ' +
      ENGINE_VERSION + ' · ' + Math.round(res.elapsedMs || 0) + ' ms';
    $('btMetrics').innerHTML = metricCards(m, cfg);
    var reasons = {}, years = {};
    res.trades.forEach(function (t) {
      reasons[t.reason] = 1;
      years[new Date(t.exitTime * 1000).getUTCFullYear()] = 1;
    });
    $('btTradeFilter').innerHTML = '<option value="todos">Todos os trades</option>' +
      '<option value="ganho">Só ganhos</option><option value="perda">Só perdas</option>' +
      Object.keys(reasons).map(function (r) {
        return '<option value="motivo:' + esc(r) + '">Motivo: ' + esc(r) + '</option>';
      }).join('') +
      Object.keys(years).map(function (y) {
        return '<option value="ano:' + y + '">Ano ' + y + '</option>';
      }).join('');
    $('btAggBody').innerHTML = aggregates(res.trades) ||
      '<tr><td colspan="3">Sem trades.</td></tr>';
    renderTrades();
    requestAnimationFrame(function () {
      drawLine($('btEquity'), [
        { points: res.grossEquity, color: '#64748B', width: 1.5 },
        { points: res.equity, color: '#22D3EE', width: 2.5, fill: 'rgba(34,211,238,.10)' }
      ], { fmt: fmtBRL });
      var peak = -Infinity;
      var ddPts = res.equity.map(function (p) {
        peak = Math.max(peak, p.v);
        return { t: p.t, v: peak ? (p.v - peak) / peak * 100 : 0 };
      });
      drawLine($('btDD'), [{ points: ddPts, color: '#F6465D', width: 2,
        fill: 'rgba(246,70,93,.12)' }], { zero: true,
        fmt: function (v) { return fmtPct(v, 1); } });
      drawChart();
    });
  }
  /* ---------- otimização ---------- */
  function renderOptParams() {
    var s = curStrategy(); if (!s) return;
    var cache = btState.optCache[s.id] || {};
    var numeric = (s.params || []).filter(function (p) { return p.type === 'number' || p.type == null && typeof p.def === 'number'; });
    $('btOptParams').innerHTML = numeric.map(function (p) {
      var bd = paramBounds(p), c = cache[p.key] || {};
      return '<div class="optrow"><label class="chk"><input type="checkbox" data-opt="' +
        esc(p.key) + '"' + (c.on ? ' checked' : '') + '> ' + esc(p.label) + '</label>' +
        '<input type="text" inputmode="decimal" step="any" data-opt-start="' + esc(p.key) +
        '" data-label="' + esc(p.label) + ' — início" value="' +
        esc(c.start != null ? c.start : fmtInputNum(p.def)) +
        '" aria-label="início"><input type="text" inputmode="decimal" step="any" data-opt-end="' +
        esc(p.key) + '" data-label="' + esc(p.label) + ' — fim" value="' +
        esc(c.end != null ? c.end : fmtInputNum(Math.round((p.def + bd.step * 4) * 100) / 100)) +
        '" aria-label="fim"><input type="text" inputmode="decimal" step="any" data-opt-step="' +
        esc(p.key) + '" data-label="' + esc(p.label) + ' — passo" value="' +
        esc(c.step != null ? c.step : fmtInputNum(bd.step)) +
        '" aria-label="passo"></div>';
    }).join('') || '<p class="mut">Estratégia sem parâmetro numérico para otimizar.</p>';
    updateOptEstimate();
  }
  function optSpecs(report) {
    var specs = [], errs = [];
    (root || document).querySelectorAll('[data-opt]:checked').forEach(function (el) {
      var k = el.dataset.opt;
      var els = ['start', 'end', 'step'].map(function (a) {
        return (root || document).querySelector('[data-opt-' + a + '="' + k + '"]');
      });
      var vals = els.map(function (x) { return parseNumBR(x.value); });
      var bad = false;
      els.forEach(function (x, i) {
        var msg = !isFinite(vals[i])
          ? fieldLabel(x) + ': digite um número (aceita vírgula).' : '';
        if (report) setFieldError(x, msg);
        if (msg) { bad = true; errs.push({ el: x, msg: msg }); }
      });
      if (bad) return;
      if (vals[2] <= 0) {
        var m1 = fieldLabel(els[2]) + ': passo precisa ser maior que zero.';
        if (report) setFieldError(els[2], m1);
        errs.push({ el: els[2], msg: m1 }); return;
      }
      if (vals[1] < vals[0]) {
        var m2 = fieldLabel(els[1]) + ': fim menor que o início.';
        if (report) setFieldError(els[1], m2);
        errs.push({ el: els[1], msg: m2 }); return;
      }
      specs.push({ key: k, start: vals[0], end: vals[1], step: vals[2] });
    });
    if (report) optSpecs.lastErrs = errs;
    return specs;
  }
  function updateOptEstimate() {
    var specs = optSpecs();
    var n = specs.length ? gridCombos(specs).length : 0;
    $('btOptEstimate').textContent = specs.length
      ? n + ' combinações no treino (teto 500)' + (n > 500 ? ' — reduza a grade' : '')
      : 'Marque ao menos um parâmetro.';
    return n;
  }
  function splitIdx() {
    var p = periodIdx();
    return { from: p.from, split: p.from + Math.floor((p.to - p.from + 1) * 0.7) - 1, to: p.to };
  }
  function runOptimization() {
    if (btState.running) { toast('Já está rodando — aguarde ou cancele.'); return; }
    var specs = optSpecs(true);
    if (showFormErrors(optSpecs.lastErrs || [])) return;
    var combos = specs.length ? gridCombos(specs) : [];
    if (!combos.length) {
      showFormErrors(['Marque ao menos um parâmetro na grade de otimização.']);
      return;
    }
    if (combos.length > 500) {
      showFormErrors(['Grade com ' + combos.length +
        ' combinações, acima do teto de 500 — reduza faixas/passos.']);
      return;
    }
    btState.running = true; btState.optCancel = false;
    $('btOptProgressWrap').hidden = false;
    $('btOptProgressLabel').textContent = 'Conferindo campos e dados…';
    ensureData().then(function () {
      var cfgErrs = validateNumFields($('panel-configurar'));
      if (cfgErrs.length) {
        switchTab('configurar'); showFormErrors(cfgErrs); return;
      }
      var base = readConfig(), sp = splitIdx();
      var minTrades = Math.max(1, Math.round(parseNumBR($('btOptMinTrades').value)) || 10);
      var ctx = global.LabEngine.buildContext(btState.bars);
      var rows = [], idx = 0;
      function chunk() {
        try {
          var t0 = performance.now();
          while (idx < combos.length && performance.now() - t0 < 40) {
            if (btState.optCancel) break;
            var params = Object.assign({}, base.params, combos[idx]);
            var cfg = Object.assign({}, base, { params: params,
              fromIdx: sp.from, toIdx: sp.split });
            var r = runMoney(btState.bars, curStrategy(), cfg, ctx);
            rows.push({ params: combos[idx], train: r.metrics,
              score: objective(r.metrics, minTrades), test: null });
            idx++;
          }
        } catch (e) { finish(false, e); return; }
        $('btOptProgress').value = Math.round(idx / combos.length * 100);
        $('btOptProgressLabel').textContent = 'Treino 70%: ' + idx + '/' + combos.length;
        if (btState.optCancel) { finish(true); return; }
        if (idx < combos.length) { setTimeout(chunk, 0); return; }
        finish(false);
      }
      function finish(cancelled, err) {
        btState.running = false;
        $('btOptProgressWrap').hidden = true;
        if (err) { showFormErrors(['Erro na otimização: ' + err.message]); return; }
        try {
          rows.sort(function (a, b) { return b.score - a.score; });
          rows.forEach(function (row) {
            var neigh = rows.filter(function (o) {
              if (o === row) return false;
              var diff = specs.filter(function (s) {
                return Math.abs((o.params[s.key] || 0) - (row.params[s.key] || 0)) > 1e-9;
              });
              return diff.length === 1 &&
                Math.abs(Math.abs(o.params[diff[0].key] - row.params[diff[0].key]) - diff[0].step) < 1e-6;
            });
            row.stability = neigh.length
              ? neigh.reduce(function (a, o) { return a + o.score; }, 0) / neigh.length : null;
          });
          rows.slice(0, 10).forEach(function (row) {
            var params = Object.assign({}, base.params, row.params);
            var cfg = Object.assign({}, base, { params: params,
              fromIdx: sp.split + 1, toIdx: sp.to });
            row.test = runMoney(btState.bars, curStrategy(), cfg, ctx).metrics;
            row.collapse = row.train.netPct > 0 &&
              (row.test.netPct < 0 || row.test.netPct < row.train.netPct * 0.25);
          });
        } catch (e) { showFormErrors(['Erro na otimização: ' + e.message]); return; }
        btState.optRows = rows; btState.optBase = base;
        renderOptTable();
        toast(cancelled ? 'Otimização cancelada (' + rows.length + ' combinações).'
          : 'Otimização pronta: treino 70% / teste 30% (top-10).');
      }
      chunk();
    }).catch(function (e) {
      btState.running = false;
      $('btOptProgressWrap').hidden = true;
      showFormErrors(['Sem dados reais para otimizar (' + e.message + ').']);
    });
  }
  function renderOptTable(sortKey) {
    var rows = btState.optRows.slice();
    if (sortKey) rows.sort(function (a, b) {
      var va = sortKey === 'score' ? a.score : a.train[sortKey];
      var vb = sortKey === 'score' ? b.score : b.train[sortKey];
      return (vb || 0) - (va || 0);
    });
    $('btOptBody').innerHTML = rows.slice(0, 50).map(function (row, i) {
      var ptxt = Object.keys(row.params).map(function (k) {
        return k + '=' + row.params[k];
      }).join(' · ');
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(ptxt) + '</td>' +
        '<td><b>' + fmtNum(row.score, 2) + '</b></td>' +
        '<td class="' + (row.train.net >= 0 ? 'good' : 'bad') + '">' + fmtPct(row.train.netPct) + '</td>' +
        '<td>' + row.train.trades + '</td><td>' + fmtPct(row.train.maxDDPct, 1) + '</td>' +
        '<td>' + (row.stability == null ? '—' : fmtNum(row.stability, 2)) + '</td>' +
        '<td>' + (row.test
          ? '<span class="' + (row.test.net >= 0 ? 'good' : 'bad') + '">' +
            fmtPct(row.test.netPct) + '</span> (' + row.test.trades + ' trades)' +
            (row.collapse ? ' <b class="bad">⚠ colapsou no teste</b>' : '')
          : '<span class="mut">fora do top-10</span>') + '</td>' +
        '<td><button class="btn small" data-apply-opt="' + btState.optRows.indexOf(row) +
        '">Aplicar</button></td></tr>';
    }).join('') || '<tr><td colspan="9">Sem resultados.</td></tr>';
    (root || document).querySelectorAll('[data-apply-opt]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var row = btState.optRows[parseInt(btn.dataset.applyOpt, 10)];
        applyParams(row.params);
        switchTab('configurar');
        toast('Parâmetros aplicados (escolhidos no treino 70%; teste 30% ' +
          (row.test ? fmtPct(row.test.netPct) : 'não avaliado') + '). Rode o backtest completo.');
      });
    });
  }
  function runWalkForward() {
    if (btState.running) { toast('Já está rodando — aguarde ou cancele.'); return; }
    var specs = optSpecs(true);
    if (showFormErrors(optSpecs.lastErrs || [])) return;
    var combos = specs.length ? gridCombos(specs) : [];
    if (!combos.length || combos.length > 200) {
      showFormErrors(['Walk-forward: marque parâmetros com grade de até 200 combinações' +
        (combos.length ? ' (atual: ' + combos.length + ')' : '') + '.']);
      return;
    }
    btState.running = true;
    $('btOptProgressWrap').hidden = false;
    ensureData().then(function () {
      var cfgErrs = validateNumFields($('panel-configurar'));
      if (cfgErrs.length) {
        btState.running = false; $('btOptProgressWrap').hidden = true;
        switchTab('configurar'); showFormErrors(cfgErrs); return;
      }
      var base = readConfig(), p = periodIdx();
      var ctx = global.LabEngine.buildContext(btState.bars);
      var minTrades = Math.max(1, Math.round(parseNumBR($('btOptMinTrades').value)) || 10);
      var folds = 3, seg = Math.floor((p.to - p.from + 1) / (folds + 1));
      var out = [], oosNet = 0, oosTrades = 0, f = 0;
      function step() {
        try {
          if (f >= folds) {
            btState.running = false; $('btOptProgressWrap').hidden = true;
            $('btWfResult').innerHTML = '<b>Walk-forward (' + folds + ' folds, janela expansível):</b><br>' +
              out.join('<br>') + '<br><b>Fora da amostra total: ' + fmtBRL(oosNet) +
              ' em ' + oosTrades + ' trades</b> (capital por fold = capital configurado).';
            return;
          }
          var trainTo = p.from + seg * (f + 1) - 1;
          var testTo = Math.min(p.to, trainTo + seg);
          var best = null;
          combos.forEach(function (c) {
            var cfg = Object.assign({}, base, {
              params: Object.assign({}, base.params, c), fromIdx: p.from, toIdx: trainTo });
            var r = runMoney(btState.bars, curStrategy(), cfg, ctx);
            var sc = objective(r.metrics, minTrades);
            if (!best || sc > best.sc) best = { c: c, sc: sc, m: r.metrics };
          });
          var cfgT = Object.assign({}, base, {
            params: Object.assign({}, base.params, best.c),
            fromIdx: trainTo + 1, toIdx: testTo });
          var rt = runMoney(btState.bars, curStrategy(), cfgT, ctx);
          oosNet += rt.metrics.net; oosTrades += rt.metrics.trades;
          out.push('Fold ' + (f + 1) + ': treino até ' + fmtDay(btState.bars[trainTo].t) +
            ' → teste ' + fmtDay(btState.bars[trainTo + 1].t) + ' a ' + fmtDay(btState.bars[testTo].t) +
            ' · params ' + esc(JSON.stringify(best.c)) + ' · treino ' + fmtPct(best.m.netPct) +
            ' · <b>teste ' + fmtPct(rt.metrics.netPct) + '</b> (' + rt.metrics.trades + ' trades)');
          f++;
          $('btOptProgress').value = Math.round(f / folds * 100);
          $('btOptProgressLabel').textContent = 'Walk-forward fold ' + f + '/' + folds;
          setTimeout(step, 0);
        } catch (e) {
          btState.running = false; $('btOptProgressWrap').hidden = true;
          showFormErrors(['Erro no walk-forward: ' + e.message]);
        }
      }
      step();
    }).catch(function (e) {
      btState.running = false;
      $('btOptProgressWrap').hidden = true;
      showFormErrors(['Sem dados reais para o walk-forward (' + e.message + ').']);
    });
  }
  /* ---------- salvar / comparar / exportar ---------- */
  function loadSaved() {
    try { btState.saved = JSON.parse(localStorage.getItem(LS + 'runs') || '[]'); }
    catch (e) { btState.saved = []; }
    renderSaved();
  }
  function persistSaved() {
    try { localStorage.setItem(LS + 'runs', JSON.stringify(btState.saved.slice(0, 30))); }
    catch (e) { toast('Sem espaço local para salvar.'); }
  }
  function saveRun() {
    if (!btState.result) { toast('Rode um backtest primeiro.'); return; }
    var name = $('btSaveName').value.trim() ||
      (curStrategy().name + ' · ' + normalizeTicker($('btTicker').value) + ' ' + $('btTf').value);
    var res = btState.result;
    btState.saved.unshift({ id: 'r' + Date.now(), name: name, at: Date.now(),
      ticker: normalizeTicker($('btTicker').value), tf: $('btTf').value,
      strategyId: curStrategy().id, strategyName: curStrategy().name,
      cfg: btState.runCfg, hash: res.hash, metrics: res.metrics,
      trades: res.trades, equity: res.equity, grossEquity: res.grossEquity,
      premissas: PREMISSAS, engine: ENGINE_VERSION,
      period: [btState.bars[res.fromIdx].t, btState.bars[res.toIdx].t] });
    persistSaved(); renderSaved();
    toast('Execução salva: ' + name);
  }
  function renderSaved() {
    $('btSavedBody').innerHTML = btState.saved.map(function (r) {
      return '<tr><td><input type="checkbox" data-compare="' + r.id + '"' +
        (btState.compareIds.includes(r.id) ? ' checked' : '') + ' aria-label="comparar"></td>' +
        '<td><b>' + esc(r.name) + '</b><br><small>' + fmtDate(r.at / 1000) + ' · hash ' +
        esc(r.hash) + '</small></td>' +
        '<td class="' + (r.metrics.net >= 0 ? 'good' : 'bad') + '">' + fmtBRL(r.metrics.net) +
        '<br>' + fmtPct(r.metrics.netPct) + '</td>' +
        '<td>' + r.metrics.trades + '</td><td>' + fmtPct(r.metrics.maxDDPct, 1) + '</td>' +
        '<td><button class="btn small" data-dup="' + r.id + '">Duplicar config</button> ' +
        '<button class="btn small danger" data-del="' + r.id + '">Excluir</button></td></tr>';
    }).join('') || '<tr><td colspan="6">Nenhuma execução salva.</td></tr>';
    (root || document).querySelectorAll('[data-compare]').forEach(function (el) {
      el.addEventListener('change', function () {
        var id = el.dataset.compare;
        if (el.checked) {
          if (btState.compareIds.length >= 4) { el.checked = false; toast('Compare no máximo 4.'); return; }
          btState.compareIds.push(id);
        } else btState.compareIds = btState.compareIds.filter(function (x) { return x !== id; });
        renderCompare();
      });
    });
    (root || document).querySelectorAll('[data-dup]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var r = btState.saved.find(function (x) { return x.id === btn.dataset.dup; });
        if (!r) return;
        saveParamCache();
        $('btStrategy').value = r.strategyId; renderParams(); renderStrategyInfo();
        applyParams(r.cfg.params || {});
        $('btTicker').value = r.ticker; $('btTf').value = r.tf;
        $('btCapital').value = fmtInputNum(r.cfg.capital);
        switchTab('configurar');
        loadData().then(function () { toast('Configuração duplicada: ' + r.name); });
      });
    });
    (root || document).querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        btState.saved = btState.saved.filter(function (x) { return x.id !== btn.dataset.del; });
        btState.compareIds = btState.compareIds.filter(function (x) { return x !== btn.dataset.del; });
        persistSaved(); renderSaved(); renderCompare();
      });
    });
    renderCompare();
  }
  function renderCompare() {
    var runs = btState.compareIds.map(function (id) {
      return btState.saved.find(function (r) { return r.id === id; });
    }).filter(Boolean);
    var box = $('btCompare');
    if (runs.length < 2) {
      box.innerHTML = '<p class="mut">Marque 2 a 4 execuções salvas para comparar.</p>';
      return;
    }
    var rows = [['Líquido', function (m) { return fmtBRL(m.net); }],
      ['Líquido %', function (m) { return fmtPct(m.netPct); }],
      ['CAGR', function (m) { return fmtPct(m.cagr); }],
      ['Trades', function (m) { return m.trades; }],
      ['Win rate', function (m) { return fmtPct(m.winRate, 1); }],
      ['Profit factor', function (m) { return fmtNum(m.profitFactor, 2); }],
      ['Drawdown %', function (m) { return fmtPct(m.maxDDPct, 1); }],
      ['Sharpe', function (m) { return fmtNum(m.sharpe, 2); }],
      ['Custos', function (m) { return fmtBRL(-m.costs); }]];
    box.innerHTML = '<div class="tblwrap"><table class="tbl"><thead><tr><th>Métrica</th>' +
      runs.map(function (r) { return '<th>' + esc(r.name) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (row) {
        return '<tr><td>' + row[0] + '</td>' + runs.map(function (r) {
          return '<td>' + row[1](r.metrics) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<canvas id="btCompareCurve" class="curve" aria-label="Curvas normalizadas"></canvas>' +
      '<p class="mut">Curvas normalizadas: capital inicial = 100 em todas.</p>';
    var colors = ['#22D3EE', '#FFD166', '#F472B6', '#A3E635'];
    requestAnimationFrame(function () {
      drawLine($('btCompareCurve'), runs.map(function (r, i) {
        var cap = r.cfg.capital || 100000;
        return { color: colors[i % 4], width: 2,
          points: r.equity.map(function (p) { return { t: p.t, v: p.v / cap * 100 }; }) };
      }), { fmt: function (v) { return fmtNum(v, 0); } });
    });
  }
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain;charset=utf-8' }));
    a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function csvNum(v) { return String(Math.round(v * 100) / 100).replace('.', ','); }
  function exportCsv(kind) {
    var res = btState.result;
    if (!res) { toast('Rode um backtest primeiro.'); return; }
    var head = '# FlowGraph backtest · ' + curStrategy().name + ' · ' +
      normalizeTicker($('btTicker').value) + ' ' + $('btTf').value + ' · hash ' + res.hash +
      '\n# Premissas: ' + PREMISSAS.join(' ') + '\n';
    var body;
    if (kind === 'trades') {
      body = 'entrada;saida;lado;qtd;preco_entrada;preco_saida;motivo;bruto;liquido;custos;R;mae;mfe;ambiguo\n' +
        res.trades.map(function (t) {
          return [fmtDate(t.entryTime), fmtDate(t.exitTime),
            t.side === 1 ? 'compra' : 'venda', t.qty, csvNum(t.entry), csvNum(t.exit),
            t.reason, csvNum(t.gross), csvNum(t.net), csvNum(t.costs), csvNum(t.netR),
            csvNum(t.mae), csvNum(t.mfe), t.ambiguous ? 'sim' : 'nao'].join(';');
        }).join('\n');
    } else {
      body = 'data;capital_liquido;capital_bruto\n' + res.equity.map(function (p, i) {
        return [fmtDate(p.t), csvNum(p.v), csvNum(res.grossEquity[i].v)].join(';');
      }).join('\n');
    }
    download('backtest-' + kind + '-' + normalizeTicker($('btTicker').value) + '.csv',
      '﻿' + head + body, 'text/csv;charset=utf-8');
  }
  var NTSL_OK = { classic_ema_cross: 1, classic_rsi: 1, classic_macd: 1,
    classic_donchian: 1, classic_bollinger: 1, classic_stoch: 1, classic_ifr2: 1 };
  function exportNtsl() {
    var s = curStrategy();
    if (!NTSL_OK[s.id]) {
      toast(s.id === 'macd_varredura_sm'
        ? 'MACD × Varredura SM não é exportável para NTSL: a detecção de varredura (pivôs/equal lows) não tem tradução segura aqui.'
        : 'Estratégia não traduzível com segurança para NTSL neste módulo.');
      return;
    }
    var p = readParams(), cfg = readConfig();
    var inputs = (s.params || []).filter(function (x) { return typeof x.def === 'number'; })
      .map(function (x) { return '  ' + x.key + '(' + (p[x.key] != null ? p[x.key] : x.def) + ');'; })
      .join('\n');
    var body = {
      classic_ema_cross:
        '  emaR := MediaExp(rapida, Close);\n  emaL := MediaExp(lenta, Close);\n' +
        '  if (emaR > emaL) and (emaR[1] <= emaL[1]) and (IsBought = false) then\n' +
        '    BuyAtMarket;\n' +
        '  if permitirVendaBool and (emaR < emaL) and (emaR[1] >= emaL[1]) and (IsSold = false) then\n' +
        '    SellShortAtMarket;',
      classic_rsi:
        '  r := RSI(periodo, 0);\n' +
        '  if (r[1] <= sobrevenda) and (r > sobrevenda) and (IsBought = false) then BuyAtMarket;\n' +
        '  if permitirVendaBool and (r[1] >= sobrecompra) and (r < sobrecompra) and (IsSold = false) then SellShortAtMarket;',
      classic_macd:
        '  m := MACD(12, 26, 9) | 0;\n  ms := MACD(12, 26, 9) | 1;\n' +
        '  if (m > ms) and (m[1] <= ms[1]) and (IsBought = false) then BuyAtMarket;\n' +
        '  if permitirVendaBool and (m < ms) and (m[1] >= ms[1]) and (IsSold = false) then SellShortAtMarket;',
      classic_donchian:
        '  hi := Highest(Close, periodo)[1];\n  lo := Lowest(Close, periodo)[1];\n' +
        '  if (Close > hi) and (IsBought = false) then BuyAtMarket;\n' +
        '  if permitirVendaBool and (Close < lo) and (IsSold = false) then SellShortAtMarket;',
      classic_bollinger:
        '  sup := BollingerBands(periodo, desvios) | 0;\n  inf := BollingerBands(periodo, desvios) | 1;\n' +
        '  if (Close[1] <= inf[1]) and (Close > inf) and (IsBought = false) then BuyAtMarket;\n' +
        '  if permitirVendaBool and (Close[1] >= sup[1]) and (Close < sup) and (IsSold = false) then SellShortAtMarket;',
      classic_stoch:
        '  k := Stochastic(14) | 0;\n  d := Stochastic(14) | 1;\n' +
        '  if (k > d) and (k[1] <= d[1]) and (k[1] <= sobrevenda) and (IsBought = false) then BuyAtMarket;\n' +
        '  if permitirVendaBool and (k < d) and (k[1] >= d[1]) and (k[1] >= sobrecompra) and (IsSold = false) then SellShortAtMarket;',
      classic_ifr2:
        '  r := RSI(2, 0);\n  mma200 := Media(200, Close);\n' +
        '  if (r < limiar) and (Close > mma200) and (IsBought = false) then BuyAtMarket;'
    }[s.id];
    var txt = '// ' + s.name + ' — exportado do Backtest do FlowGraph\n' +
      '// Criar como ESTRATEGIA DE EXECUCAO no Profit. NAO compilado/testado no seu Profit.\n' +
      '// Fills e custos do Profit podem diferir daqui (premissas no relatório).\n' +
      '// Stop/alvo por ATR/R do FlowGraph: configure no painel de backtest do Profit\n' +
      '// (stopAtr/targetR abaixo) ou adapte com SetStopLoss/SetStopGain da sua versão.\n' +
      'input\n' + inputs + '\n  permitirVendaBool(' + (p.permitirVenda ? 1 : 0) + ');\n' +
      '  ZerarFimDia(' + (cfg.flattenEod ? 1 : 0) + ');\n\n' +
      'var\n  emaR, emaL, r, m, ms, hi, lo, sup, inf, k, d, mma200 : Float;\n\nbegin\n' +
      body + '\nend;\n';
    download('estrategia-' + s.id + '-profit.txt', txt);
    toast('NTSL exportado — não compilado; confira funções na sua versão do Profit.');
  }
  /* ---------- abas / boot ---------- */
  function switchTab(name) {
    (root || document).querySelectorAll('[data-tab]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === name);
      b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false');
    });
    (root || document).querySelectorAll('[data-panel]').forEach(function (p) {
      p.hidden = p.dataset.panel !== name;
    });
    if (name === 'relatorio' && btState.result) renderReport();
    if (root) root.scrollTop = 0;
  }
  function boot() {
    buildView();
    $('btClose').addEventListener('click', closeBacktest);
    $('btPremissas').innerHTML = PREMISSAS.map(function (p) {
      return '<li>' + esc(p) + '</li>';
    }).join('');
    (root || document).querySelectorAll('[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.dataset.tab); });
    });
    $('btStrategy').addEventListener('change', function () {
      saveParamCache(); /* valores digitados voltam ao retornar à estratégia */
      renderParams(); renderStrategyInfo();
    });
    root.addEventListener('input', function (e) {
      if (e.target && e.target.classList &&
          e.target.classList.contains('bt-invalid'))
        setFieldError(e.target, '');
      var box = $('btFormError');
      if (box && !box.hidden) box.hidden = true;
    });
    $('btLoad').addEventListener('click', function () {
      loadData().catch(function () {});
    });
    $('btTicker').addEventListener('change', function () {
      loadData().catch(function () {}); /* período preservado, só ajusta à faixa */
    });
    $('btTf').addEventListener('change', function () {
      renderStrategyInfo();
      loadData().catch(function () {});
    });
    $('btParams').addEventListener('input', function () {
      if (curStrategy() && curStrategy().id === 'macd_varredura_sm')
        renderStrategyInfo();
    });
    $('btRun').addEventListener('click', runBacktestUI);
    $('btCancelRun').addEventListener('click', function () {
      btState.optCancel = true; toast('Cancelamento solicitado.');
    });
    $('btTradeFilter').addEventListener('change', renderTrades);
    $('btOptRun').addEventListener('click', runOptimization);
    $('btOptCancel').addEventListener('click', function () { btState.optCancel = true; });
    $('btWfRun').addEventListener('click', runWalkForward);
    $('btOptParams').addEventListener('change', updateOptEstimate);
    $('btOptParams').addEventListener('input', updateOptEstimate);
    (root || document).querySelectorAll('[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () { renderOptTable(th.dataset.sort); });
    });
    $('btSave').addEventListener('click', saveRun);
    $('btCsvTrades').addEventListener('click', function () { exportCsv('trades'); });
    $('btCsvCurve').addEventListener('click', function () { exportCsv('curva'); });
    $('btNtsl').addEventListener('click', exportNtsl);
    ['btEquity', 'btDD'].forEach(function (id) {
      var c = $(id);
      var show = function (e) {
        if (!c._series || !c._series[0]) return;
        var rect = c.getBoundingClientRect();
        var x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
        var pts = c._series[c._series.length - 1].points;
        var k = Math.max(0, Math.min(pts.length - 1,
          Math.round((x - 6) / Math.max(1, rect.width - 12) * (pts.length - 1))));
        $('btCurveTip').textContent = fmtDay(pts[k].t) + ' · ' +
          (id === 'btEquity' ? fmtBRL(pts[k].v) : fmtPct(pts[k].v, 2));
      };
      c.addEventListener('click', show);
      c.addEventListener('touchstart', show, { passive: true });
    });
    var resizeT = null;
    global.addEventListener('resize', function () {
      clearTimeout(resizeT);
      resizeT = setTimeout(function () {
        if (btState.result && !$('panel-relatorio').hidden) renderReport();
      }, 180);
    });
    fetch('data-pro/index.json').then(function (r) { return r.json(); })
      .then(function (idx) {
        var tickers = Array.isArray(idx.tickers) ? idx.tickers.map(function(t){return typeof t==='string'?t:t.ticker;}).filter(Boolean) : Object.keys(idx.coverage || idx.tickers || {});
        $('btTickers').innerHTML = tickers.map(function (t) {
          return '<option value="' + esc(t) + '">';
        }).join('');
      }).catch(function () {});
    loadSaved();
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('module') === 'backtest' || location.hash === '#backtest')
        openBacktest();
    } catch (e) {}
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
