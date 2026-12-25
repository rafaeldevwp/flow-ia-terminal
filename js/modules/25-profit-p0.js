/* FlowGraph v34 — vínculo, workspaces, alertas, plano e replay oficiais.
   Melhorias de fluxo inspiradas em terminal de janelas ligadas:
   vínculo global por ativo, workspaces por contexto, alerta a partir
   do gráfico, plano paper arrastável e carimbo de frescor.
   Sem marca/assets/textos de terceiros. */
(function (global) {
  'use strict';

  /* ---------- helpers puros (testáveis em Node) ---------- */
  var WORKSPACES = {
    'swing-analise': { label: 'Swing — análise', module: 'radar', tf: '1d',
      desc: 'Gráfico 1D + Radar encaixado, Warren no trilho' },
    'posicoes': { label: 'Posições', module: 'posicoes', tf: null,
      desc: 'Posições e planos paper ao lado do gráfico' },
    'revisao': { label: 'Revisão', module: 'noticias', tf: '1d',
      desc: 'Fim de semana: gráfico 1D + calendário de notícias' },
    'so-grafico': { label: 'Só gráfico', module: null, tf: null,
      desc: 'Gráfico em toda a largura' },
    'grafico-radar': { label: 'Gráfico + Radar', module: 'radar', tf: null,
      desc: 'Radar encaixado à direita' }
  };
  function planMetrics(p) {
    if (!p || !(p.entry > 0) || !(p.stop > 0) || !(p.target > 0)) return null;
    var risk = Math.abs(p.entry - p.stop);
    var reward = Math.abs(p.target - p.entry);
    var qty = Math.max(0, +p.qty || 0);
    return {
      riskPerShare: risk, rewardPerShare: reward,
      r: risk > 0 ? reward / risk : null,
      riskBRL: risk * qty, rewardBRL: reward * qty,
      stopPct: (p.stop / p.entry - 1) * 100,
      targetPct: (p.target / p.entry - 1) * 100,
      valid: p.side === 'venda'
        ? (p.target < p.entry && p.entry < p.stop)
        : (p.stop < p.entry && p.entry < p.target)
    };
  }
  function alertTriggered(alert, price) {
    if (!alert || alert.status !== 'ativo' || !isFinite(price)) return false;
    return alert.cond === 'abaixo' ? price <= alert.price
      : price >= alert.price;
  }
  var TF_MIN = { '15m': 15, '30m': 30, '60m': 60 };
  /* frescor honesto: horário real do dado, sem inventar.
     Velho = intradiário >45 min depois do fechamento do candle;
     1D/1S >4 dias do candle. Limiar declarado na ajuda e no carimbo. */
  function freshness(tf, lastTsec, nowMs) {
    if (!lastTsec || !isFinite(lastTsec))
      return { stale: true, ageMin: null, known: false };
    var closeMs = lastTsec * 1000 + (TF_MIN[tf] || 0) * 60000;
    var ageMin = Math.max(0, (nowMs - closeMs) / 60000);
    var limit = TF_MIN[tf] ? 45 : 4 * 24 * 60;
    return { stale: ageMin > limit, ageMin: ageMin, known: true, limit: limit };
  }
  function divergenceLabel(div, chartTicker) {
    if (!div || !div.ticker || div.ticker === chartTicker) return '';
    var mod = { radar: 'Radar', posicoes: 'Posições',
      noticias: 'Notícias' }[div.module] || 'Módulo';
    return mod + ' ' + div.ticker + ' ≠ gráfico ' + chartTicker;
  }
  /* ---------- REPLAY de swing (núcleo puro, testável) ----------
     Adaptação sem tick/book: a unidade é o candle FECHADO real.
     Nada aqui inventa caminho intra-candle: ordem a mercado executa
     na abertura do próximo candle revelado; limite executa ao tocar
     (abertura se o gap for melhor); stop e alvo no mesmo candle =
     regra conservadora "stop primeiro", registrada no diário. No
     candle do fill só o stop é avaliado (alvo a partir do próximo).
     Seek para frente marca a sessão exploratória; voltar reconstrói
     por reexecução determinística das ações até o cursor. */
  var ReplayCore = (function () {
    var TF_SEC = { '15m': 900, '30m': 1800, '60m': 3600 };
    function barEnd(tf, bar) {
      if (!bar) return 0;
      if (TF_SEC[tf]) return bar.t + TF_SEC[tf];
      if (tf === '1wk') return bar.t + 4 * 86400 + 7 * 3600;
      return bar.t + 7 * 3600; /* 1d: t=10h SP, fecha 17h */
    }
    function cursorInstant(tf, bars, idx) {
      return bars && bars[idx] ? barEnd(tf, bars[idx]) : 0;
    }
    /* último candle do TF alvo já fechado no instante-cursor */
    function indexAtInstant(tf, bars, instant) {
      var lo = 0, hi = (bars || []).length - 1, ans = -1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (barEnd(tf, bars[mid]) <= instant + 1) { ans = mid; lo = mid + 1; }
        else hi = mid - 1;
      }
      return ans;
    }
    function firstIndexAtOrAfter(bars, tsSec) {
      for (var i = 0; i < (bars || []).length; i++)
        if (bars[i].t >= tsSec) return i;
      return -1;
    }
    function lastIndexAtOrBefore(bars, tsSec) {
      var ans = -1;
      for (var i = 0; i < (bars || []).length; i++)
        if (bars[i].t <= tsSec) ans = i; else break;
      return ans;
    }
    /* semanal agregado só com diários até o instante (sem futuro) */
    function weeklyUntil(daily, instant) {
      var out = [], cur = null, key = null;
      (daily || []).forEach(function (b) {
        if (barEnd('1d', b) > instant + 1) return;
        var k = Math.floor((b.t + 3 * 86400) / (7 * 86400));
        if (k !== key) {
          key = k;
          cur = { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 };
          out.push(cur);
        } else {
          cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l);
          cur.c = b.c; cur.v += b.v || 0;
        }
      });
      return out;
    }
    function gapNotice(tf, prev, bar) {
      if (!prev || !bar) return '';
      var gapDays = (bar.t - prev.t) / 86400;
      var limit = tf === '1wk' ? 10 : tf === '1d' ? 4 : 3.2;
      if (gapDays > limit)
        return 'Lacuna de ' + Math.round(gapDays) +
          ' dias entre candles (feriado/falta de dado na fonte) — ' +
          'nada foi interpolado.';
      return '';
    }
    function newPaper(capital, costPct) {
      return { capital: capital, costPct: costPct, cash: capital,
        position: null, pending: [], journal: [], realized: 0,
        trades: 0, wins: 0 };
    }
    function equity(paper, price) {
      var eq = paper.cash;
      if (paper.position && isFinite(price))
        eq += paper.position.side * paper.position.qty * price;
      return eq;
    }
    function log(paper, entry) { paper.journal.push(entry); }
    function applyFill(paper, order, price, bar, idx, rule) {
      var qty = order.qty, side = order.side; /* +1 compra, -1 venda */
      var cost = Math.abs(qty * price) * paper.costPct / 100;
      var pos = paper.position;
      var closed = 0, realizedNow = 0;
      if (pos && pos.side !== side) {
        closed = Math.min(qty, pos.qty);
        realizedNow = pos.side * closed * (price - pos.avg);
        paper.realized += realizedNow;
        paper.cash += pos.side * closed * price;
        pos.qty -= closed;
        if (pos.qty <= 0) paper.position = null;
        qty -= closed;
        paper.trades++;
        if (realizedNow > 0) paper.wins++;
      }
      var closedPos = closed && pos ? { avg: pos.avg,
        risk: pos.risk || null, signalId: pos.signalId || null } : null;
      if (qty > 0) {
        paper.cash -= side * qty * price;
        if (paper.position && paper.position.side === side) {
          var p = paper.position;
          p.avg = (p.avg * p.qty + price * qty) / (p.qty + qty);
          p.qty += qty;
          if (order.stop) p.stop = order.stop;
          if (order.target) p.target = order.target;
        } else {
          paper.position = { side: side, qty: qty, avg: price,
            stop: order.stop || null, target: order.target || null,
            entryIdx: idx, entryT: bar.t,
            signalId: order.signalId || null,
            risk: order.stop ? Math.abs(price - order.stop)
              : (order.atr ? 1.5 * order.atr : null),
            maxBars: order.maxBars || null,
            note: order.note || '' };
        }
      }
      paper.cash -= cost;
      paper.realized -= cost;
      log(paper, { kind: 'fill', idx: idx, t: bar.t,
        side: side > 0 ? 'compra' : 'venda', qty: order.qty,
        price: price, cost: cost, rule: rule,
        realized: realizedNow - cost,
        signalId: closedPos ? closedPos.signalId
          : (order.signalId || null),
        realizedR: closedPos && closedPos.risk
          ? (realizedNow - cost) / (closedPos.risk * closed) : null,
        note: order.note || '' });
      return { closed: closed, opened: qty };
    }
    function exitPosition(paper, price, bar, idx, rule) {
      var pos = paper.position;
      if (!pos) return;
      var order = { side: -pos.side, qty: pos.qty, note: rule };
      /* limpa stop/alvo para o fill de saída não reabrir posição */
      paper.position = pos;
      applyFill(paper, order, price, bar, idx, rule);
    }
    /* revela um candle: executa pendências e stop/alvo da posição.
       Retorna eventos para a UI anunciar. */
    function revealBar(paper, bar, idx) {
      var events = [];
      var justFilled = false;
      var stillPending = [];
      paper.pending.forEach(function (order) {
        var fillPrice = null, rule = '';
        if (order.type === 'market') {
          fillPrice = bar.o; rule = 'mercado: abertura do candle';
        } else if (order.type === 'limit') {
          if (order.side > 0 && bar.l <= order.limit) {
            fillPrice = Math.min(order.limit, bar.o);
            rule = bar.o < order.limit
              ? 'limite: gap melhor, executou na abertura'
              : 'limite: tocou o preço';
          } else if (order.side < 0 && bar.h >= order.limit) {
            fillPrice = Math.max(order.limit, bar.o);
            rule = bar.o > order.limit
              ? 'limite: gap melhor, executou na abertura'
              : 'limite: tocou o preço';
          }
        }
        if (fillPrice == null) { stillPending.push(order); return; }
        var notional = order.qty * fillPrice;
        var pos = paper.position;
        var closing = pos && pos.side !== order.side;
        if (!closing && notional > Math.max(0, equity(paper, bar.o)) &&
            order.qty > 0) {
          log(paper, { kind: 'rejeitada', idx: idx, t: bar.t,
            side: order.side > 0 ? 'compra' : 'venda', qty: order.qty,
            price: fillPrice, rule: 'sem capital paper suficiente' });
          events.push('Ordem rejeitada: sem capital paper suficiente.');
          return;
        }
        if (order.stopAtr && order.atr && !order.stop)
          order.stop = fillPrice - order.side * order.stopAtr *
            order.atr;
        if (order.targetR && order.stop && !order.target)
          order.target = fillPrice + order.side * order.targetR *
            Math.abs(fillPrice - order.stop);
        if (!closing && order.stop &&
            (order.side > 0 ? order.stop >= fillPrice
              : order.stop <= fillPrice)) {
          log(paper, { kind: 'sinal-nao-executado', idx: idx,
            t: bar.t, signalId: order.signalId || null,
            rule: 'stop do sinal do lado errado na abertura' });
          events.push('Sinal não executado: stop do lado errado ' +
            'na abertura.');
          return;
        }
        var before = paper.position;
        applyFill(paper, order, fillPrice, bar, idx, rule);
        if (!before || paper.position !== before) justFilled = true;
        events.push((order.side > 0 ? 'Compra' : 'Venda') + ' paper: ' +
          order.qty + ' a R$ ' + fillPrice.toFixed(2).replace('.', ',') +
          ' (' + rule + ').');
      });
      paper.pending = stillPending;
      var pos2 = paper.position;
      if (pos2 && (pos2.stop || pos2.target)) {
        var stopHit = pos2.stop && (pos2.side > 0
          ? bar.l <= pos2.stop : bar.h >= pos2.stop);
        var targetHit = pos2.target && (pos2.side > 0
          ? bar.h >= pos2.target : bar.l <= pos2.target);
        if (stopHit) {
          var sp = pos2.side > 0 ? Math.min(pos2.stop, bar.o)
            : Math.max(pos2.stop, bar.o);
          var both = targetHit && !justFilled;
          exitPosition(paper, sp, bar, idx,
            both ? 'stop primeiro (stop e alvo no mesmo candle)'
              : 'stop atingido');
          events.push('Stop paper executado a R$ ' +
            sp.toFixed(2).replace('.', ',') +
            (both ? ' — stop e alvo tocaram no mesmo candle; valeu a ' +
              'regra conservadora "stop primeiro".' : '.'));
        } else if (targetHit && !justFilled) {
          var tp = pos2.side > 0 ? Math.max(pos2.target, bar.o)
            : Math.min(pos2.target, bar.o);
          exitPosition(paper, tp, bar, idx, 'alvo atingido');
          events.push('Alvo paper executado a R$ ' +
            tp.toFixed(2).replace('.', ',') + '.');
        }
      }
      var pos3 = paper.position;
      if (pos3 && pos3.maxBars && !justFilled &&
          idx - pos3.entryIdx >= pos3.maxBars) {
        exitPosition(paper, bar.c, bar, idx,
          'tempo: ' + pos3.maxBars + ' candles (regra do sinal)');
        events.push('Saída por tempo paper a R$ ' +
          bar.c.toFixed(2).replace('.', ',') + '.');
      }
      return events;
    }
    /* sessão determinística: ações têm atIdx (cursor ao colocar);
       rebuild(cursor) reexecuta do início até o cursor. */
    function createSession(cfg) {
      return { cfg: cfg, cursor: cfg.startIdx - 1, actions: [],
        exploratory: false,
        paper: newPaper(cfg.capital, cfg.costPct) };
    }
    function placeAction(session, action) {
      /* ramificar: ações "futuras" (após voltar) são descartadas */
      session.actions = session.actions.filter(function (a) {
        return a.atIdx <= session.cursor;
      });
      action.atIdx = session.cursor;
      session.actions.push(action);
      applyAction(session, action);
    }
    function applyAction(session, action) {
      var paper = session.paper;
      if (action.kind === 'order') {
        paper.pending.push({ type: action.type, side: action.side,
          qty: action.qty, limit: action.limit || null,
          stop: action.stop || null, target: action.target || null,
          note: action.note || '', placedIdx: action.atIdx });
        log(paper, { kind: 'ordem', idx: action.atIdx,
          t: action.t || null,
          side: action.side > 0 ? 'compra' : 'venda', qty: action.qty,
          price: action.type === 'limit' ? action.limit : null,
          rule: action.type === 'limit'
            ? 'limite aguardando toque'
            : 'mercado: executa na abertura do próximo candle',
          note: action.note || '' });
      } else if (action.kind === 'signal') {
        var sig = action.signal || {};
        if (action.decision === 'ignorado') {
          log(paper, { kind: 'sinal-ignorado', idx: action.atIdx,
            t: action.t || null, signalId: sig.id || null,
            rule: 'sinal ignorado: ' + (sig.tool || '') });
        } else if (paper.position || paper.pending.length) {
          log(paper, { kind: 'sinal-nao-executado',
            idx: action.atIdx, t: action.t || null,
            signalId: sig.id || null,
            rule: paper.position
              ? 'já há posição paper da sessão aberta'
              : 'já há ordem paper pendente' });
        } else {
          var qty = Math.max(1, parseInt(action.qty, 10) || 100);
          paper.pending.push({ type: 'market', side: sig.side,
            qty: qty, limit: null,
            stop: sig.stopAtr ? null : (sig.stop || null),
            target: sig.targetR && sig.stopAtr
              ? null : (sig.target || null),
            stopAtr: sig.stopAtr || null,
            targetR: sig.targetR || null,
            atr: sig.atr || null, maxBars: sig.maxBars || 30,
            signalId: sig.id || null,
            note: (action.decision === 'auto'
              ? 'execução armada: ' : 'sinal aceito: ') +
              (sig.tool || ''),
            placedIdx: action.atIdx });
          log(paper, { kind: 'ordem', idx: action.atIdx,
            t: action.t || null, signalId: sig.id || null,
            side: sig.side > 0 ? 'compra' : 'venda', qty: qty,
            price: null,
            rule: (action.decision === 'auto'
              ? 'execução armada registrada; '
              : 'sinal aceito; ') +
              'entra na abertura do próximo candle revelado',
            note: sig.tool || '' });
        }
      } else if (action.kind === 'cancel') {
        paper.pending = [];
        log(paper, { kind: 'cancelamento', idx: action.atIdx,
          t: action.t || null, rule: 'ordens pendentes canceladas' });
      } else if (action.kind === 'levels') {
        if (paper.position) {
          paper.position.stop = action.stop || null;
          paper.position.target = action.target || null;
        }
        paper.pending.forEach(function (o) {
          o.stop = action.stop || null;
          o.target = action.target || null;
        });
        log(paper, { kind: 'niveis', idx: action.atIdx,
          t: action.t || null,
          rule: 'stop/alvo ajustados (stop R$ ' +
            (action.stop ? action.stop.toFixed(2).replace('.', ',') : '—') +
            ', alvo R$ ' +
            (action.target ? action.target.toFixed(2).replace('.', ',')
              : '—') + ')' });
      }
    }
    function rebuild(session, bars, targetCursor) {
      var cfg = session.cfg;
      session.paper = newPaper(cfg.capital, cfg.costPct);
      var acts = session.actions.slice()
        .sort(function (a, b) { return a.atIdx - b.atIdx; });
      var ai = 0;
      var applyUpTo = function (idx) {
        while (ai < acts.length && acts[ai].atIdx <= idx) {
          applyAction(session, acts[ai]); ai++;
        }
      };
      applyUpTo(cfg.startIdx - 1);
      for (var i = cfg.startIdx; i <= targetCursor; i++) {
        revealBar(session.paper, bars[i], i);
        applyUpTo(i);
      }
      session.cursor = targetCursor;
      return session;
    }
    function summary(session, bars) {
      var paper = session.paper;
      var last = bars[session.cursor];
      var price = last ? last.c : null;
      var eq = equity(paper, price);
      var open = 0;
      if (paper.position && price != null)
        open = paper.position.side * paper.position.qty *
          (price - paper.position.avg);
      return { equity: eq, cash: paper.cash, realized: paper.realized,
        open: open, trades: paper.trades, wins: paper.wins,
        winRate: paper.trades ? paper.wins / paper.trades : null,
        returnPct: session.cfg.capital
          ? (eq / session.cfg.capital - 1) * 100 : null,
        signalR: paper.journal.reduce(function (acc, j) {
          return acc + (j.signalId && j.realizedR != null
            ? j.realizedR : 0);
        }, 0),
        exploratory: session.exploratory };
    }
    return { barEnd: barEnd, cursorInstant: cursorInstant,
      indexAtInstant: indexAtInstant,
      firstIndexAtOrAfter: firstIndexAtOrAfter,
      lastIndexAtOrBefore: lastIndexAtOrBefore,
      weeklyUntil: weeklyUntil, gapNotice: gapNotice,
      newPaper: newPaper, equity: equity, revealBar: revealBar,
      createSession: createSession, placeAction: placeAction,
      rebuild: rebuild, summary: summary };
  })();
  var api = { WORKSPACES: WORKSPACES, planMetrics: planMetrics,
    alertTriggered: alertTriggered, freshness: freshness,
    divergenceLabel: divergenceLabel, ReplayCore: ReplayCore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FlowP0 = api;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  body.classList.add('fg-p0');
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
        "'": '&#39;' }[c];
    });
  };
  var fmtP = function (v) {
    return isFinite(v) ? (+v).toFixed(2).replace('.', ',') : '—';
  };
  var fmtClockSP = function (ms) {
    return new Date(ms).toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit',
      hour: '2-digit', minute: '2-digit' }).replace(',', '');
  };
  function ppGet(key, fallback) {
    try {
      var v = localStorage.getItem('pp:' + key);
      return v == null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function ppSet(key, value) {
    try { localStorage.setItem('pp:' + key, JSON.stringify(value)); }
    catch (e) {}
  }
  function toast(msg) {
    if (typeof showToast === 'function') showToast(msg);
  }
  function chartTicker() {
    return (typeof state !== 'undefined' && state.ticker) || 'PETR4';
  }
  function lastPrice() {
    if (typeof state === 'undefined' || !state.bars || !state.bars.length)
      return null;
    return state.bars[state.bars.length - 1].c;
  }
  function deviceKey() {
    return (innerWidth <= 900 && innerHeight > innerWidth) ? 'celular'
      : 'mesa';
  }
  var replay = null; /* sessão de replay ativa (ver seção 6) */


  /* ================= 1) VÍNCULO GLOBAL POR ATIVO ================= */
  var linked = ppGet('vinculo', true) !== false;
  var divergence = ppGet('divergencia', null); /* {module,ticker} | null */
  var pendingOrigin = null; /* {module,ticker,at} do clique em módulo */

  var topbar = $('topbar');
  var linkChip = document.createElement('button');
  linkChip.id = 'ppLinkChip';
  linkChip.type = 'button';
  var spacer = topbar.querySelector('.ws-spacer');
  if (spacer) topbar.insertBefore(linkChip, spacer);
  else topbar.appendChild(linkChip);

  function renderLinkChip() {
    var t = chartTicker();
    var div = !linked ? divergenceLabel(divergence, t) : '';
    linkChip.classList.toggle('pp-divergent', !!div);
    linkChip.classList.toggle('pp-unlinked', !linked && !div);
    if (div) {
      linkChip.innerHTML = '⚠ <span class="pp-link-txt">' + esc(div) +
        '</span><span class="pp-link-short">' + esc(divergence.ticker) +
        '≠' + esc(t) + '</span>';
      linkChip.title = 'Divergência visível: ' + div +
        '. Toque para revincular e sincronizar tudo em ' +
        divergence.ticker + '.';
      linkChip.setAttribute('aria-label', linkChip.title);
    } else if (linked) {
      linkChip.innerHTML = '🔗 <span class="pp-link-txt">' + esc(t) +
        ' vinculado</span><span class="pp-link-short">' + esc(t) + '</span>';
      linkChip.title = 'Vínculo global ligado: Radar, Posições, Notícias, ' +
        'busca e gráfico trocam de papel juntos. Toque para desvincular.';
      linkChip.setAttribute('aria-label', linkChip.title);
    } else {
      linkChip.innerHTML = '🔓 <span class="pp-link-txt">' + esc(t) +
        ' desvinculado</span><span class="pp-link-short">' + esc(t) +
        '</span>';
      linkChip.title = 'Desvinculado: tocar num papel no Radar/Posições ' +
        'não troca o gráfico, e a divergência aparece aqui. Toque para ' +
        'vincular de novo.';
      linkChip.setAttribute('aria-label', linkChip.title);
    }
    linkChip.setAttribute('aria-pressed', String(linked));
  }
  function setLinked(on, syncTicker) {
    linked = !!on;
    ppSet('vinculo', linked);
    if (linked) {
      var target = syncTicker ||
        (divergence && divergence.ticker) || chartTicker();
      divergence = null;
      ppSet('divergencia', null);
      renderLinkChip();
      if (target !== chartTicker() && typeof selectTicker === 'function')
        selectTicker(target);
      else syncModulesToChart();
      toast('🔗 Vinculado em ' + target +
        ' — gráfico, Radar, Posições e Warren juntos.');
    } else {
      renderLinkChip();
      toast('🔓 Desvinculado. Se um módulo divergir do gráfico, o chip ' +
        'mostra a divergência — nunca silenciosa.');
    }
  }
  linkChip.onclick = function () {
    if (!linked) setLinked(true);
    else setLinked(false);
  };
  function syncModulesToChart() {
    if (typeof renderRadarModule === 'function') renderRadarModule();
    if (typeof renderPositionsModule === 'function')
      renderPositionsModule();
    if (typeof state !== 'undefined' && state.panel === 'warren' &&
        typeof openWarren === 'function') openWarren();
    highlightModuleTicker();
    renderLinkChip();
  }
  function highlightModuleTicker() {
    var focus = (!linked && divergence && divergence.ticker) ||
      chartTicker();
    document.querySelectorAll('#radarList .radar-row').forEach(
      function (r) {
        r.classList.toggle('pp-focus', r.dataset.radarT === focus);
      });
    document.querySelectorAll('#posList .pos-card').forEach(function (c) {
      var b = c.querySelector('.pos-card-main b');
      c.classList.toggle('pp-focus',
        !!b && b.textContent.trim() === focus);
    });
  }

  /* origem do clique: captura antes dos handlers dos módulos */
  document.addEventListener('click', function (e) {
    var radar = e.target.closest && e.target.closest('[data-radar-t]');
    if (radar) {
      pendingOrigin = { module: 'radar', ticker: radar.dataset.radarT,
        at: Date.now() };
      return;
    }
    var pos = e.target.closest && e.target.closest('[data-pos-open-chart]');
    if (pos) {
      var card = pos.closest('.pos-card');
      var b = card && card.querySelector('.pos-card-main b');
      pendingOrigin = { module: 'posicoes',
        ticker: b ? b.textContent.trim() : null, at: Date.now() };
      return;
    }
    var news = e.target.closest &&
      e.target.closest('#newsList [data-news-ticker]');
    if (news) {
      pendingOrigin = { module: 'noticias',
        ticker: news.dataset.newsTicker, at: Date.now() };
    }
  }, true);

  /* intercepta a troca de papel: desvinculado, módulo não arrasta o
     gráfico; a divergência fica registrada e visível no chip */
  if (typeof selectTicker === 'function') {
    var origSelect = selectTicker;
    selectTicker = function (ticker, keepTf) {
      var t = String(ticker || '').toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      var origin = pendingOrigin &&
        Date.now() - pendingOrigin.at < 1500 ? pendingOrigin : null;
      pendingOrigin = null;
      if (!linked && origin && origin.ticker === t &&
          t !== chartTicker()) {
        divergence = { module: origin.module, ticker: t };
        ppSet('divergencia', divergence);
        renderLinkChip();
        highlightModuleTicker();
        toast('⚠ ' + divergenceLabel(divergence, chartTicker()) +
          ' — toque no chip para sincronizar.');
        return Promise.resolve();
      }
      var p = origSelect(ticker, keepTf);
      if (linked) {
        divergence = null;
        ppSet('divergencia', null);
      } else if (divergence && divergence.ticker === t) {
        divergence = null;
        ppSet('divergencia', null);
      }
      renderLinkChip();
      if (p && p.then) p.then(function () {
        syncModulesToChart(); onDataUpdate();
      });
      return p;
    };
  }

  /* ================= 2) WORKSPACES POR CONTEXTO ================= */
  var wsBtn = document.createElement('button');
  wsBtn.id = 'ppWsBtn';
  wsBtn.type = 'button';
  wsBtn.className = 'ws-topbtn';
  wsBtn.innerHTML = '▦ <span class="btn-txt">Workspaces</span>';
  wsBtn.title = 'Workspaces por contexto: Swing — análise, Posições, ' +
    'Revisão, Só gráfico, Gráfico + Radar';
  wsBtn.setAttribute('aria-haspopup', 'true');
  wsBtn.setAttribute('aria-expanded', 'false');
  var oldLayoutBtn = $('wsLayoutBtn');
  if (oldLayoutBtn) {
    oldLayoutBtn.classList.add('ws-hidden');
    oldLayoutBtn.after(wsBtn);
  } else topbar.appendChild(wsBtn);

  var currentWs = ppGet('workspace-atual', 'swing-analise');
  if (!WORKSPACES[currentWs]) currentWs = 'swing-analise';

  function snapshotWorkspace() {
    var module = null;
    if (typeof state !== 'undefined') {
      if (body.classList.contains('ws-news-open')) module = 'noticias';
      else if (!body.classList.contains('module-hidden') &&
          (state.rpModule === 'radar' || state.rpModule === 'posicoes' ||
           state.rpModule === 'noticias')) module = state.rpModule;
      if (innerWidth <= 900 && innerHeight > innerWidth &&
          body.dataset.mobile && body.dataset.mobile !== 'grafico')
        module = body.dataset.mobile;
    }
    return {
      ticker: chartTicker(),
      tf: typeof state !== 'undefined' ? state.tf : '1d',
      module: module,
      indicators: typeof state !== 'undefined'
        ? JSON.parse(JSON.stringify(state.indInstances || [])) : [],
      savedAt: Date.now()
    };
  }
  function saveWorkspaceState(name) {
    var all = ppGet('workspaces', {});
    all[deviceKey() + ':' + name] = snapshotWorkspace();
    ppSet('workspaces', all);
  }
  function openModuleForce(id) {
    /* v37: aplicar workspace (inclusive o do boot) nunca fecha o
       Backtest aberto — ele se fechava sozinho no celular */
    if (body.classList.contains('bt-open')) return;
    if (!id) {
      if (innerWidth <= 900 && innerHeight > innerWidth) {
        var g = document.querySelector('[data-mobile-tab="grafico"]');
        if (g) g.click();
      } else {
        var close = $('wsColClose');
        if (close && !body.classList.contains('module-hidden'))
          close.click();
        if (body.classList.contains('ws-news-open')) {
          var railN = document.querySelector(
            '[data-ws-module="noticias"]');
          if (railN) railN.click();
        }
      }
      return;
    }
    if (innerWidth <= 900 && innerHeight > innerWidth) {
      var tab = document.querySelector(
        '[data-mobile-tab="' + id + '"]');
      if (tab) { tab.click(); return; }
    }
    var already = typeof state !== 'undefined' &&
      !body.classList.contains('module-hidden') &&
      ((id === 'noticias' && body.classList.contains('ws-news-open')) ||
       (id !== 'noticias' && state.rpModule === id &&
        !body.classList.contains('ws-news-open')));
    if (already) return;
    var rail = document.querySelector('[data-ws-module="' + id + '"]');
    if (rail) rail.click();
  }
  function applyWorkspace(name, opts) {
    opts = opts || {};
    if (!WORKSPACES[name]) name = 'swing-analise';
    if (!opts.skipSave && currentWs && currentWs !== name)
      saveWorkspaceState(currentWs);
    currentWs = name;
    ppSet('workspace-atual', name);
    var all = ppGet('workspaces', {});
    var saved = all[deviceKey() + ':' + name];
    var def = WORKSPACES[name];
    var target = saved || { ticker: chartTicker(),
      tf: def.tf || (typeof state !== 'undefined' ? state.tf : '1d'),
      module: def.module, indicators: null };
    var done = function () {
      if (target.tf && typeof applyTf === 'function' &&
          typeof state !== 'undefined' && state.tf !== target.tf)
        applyTf(target.tf);
      if (target.indicators && typeof state !== 'undefined') {
        state.indInstances = JSON.parse(
          JSON.stringify(target.indicators));
        if (typeof saveIndInstances === 'function') saveIndInstances();
        if (typeof computeIndicators === 'function') computeIndicators();
        if (typeof buildControls === 'function') buildControls();
        if (typeof draw === 'function') draw();
      }
      openModuleForce(opts.initialModule !== undefined
        ? opts.initialModule : target.module);
      renderLinkChip();
      if (!opts.silent)
        toast('Workspace: ' + def.label + ' (' + deviceKey() +
          ') — desenhos, posições, alertas e planos preservados.');
    };
    if (target.ticker && target.ticker !== chartTicker() &&
        typeof selectTicker === 'function') {
      var p = selectTicker(target.ticker);
      if (p && p.then) p.then(done); else done();
    } else done();
  }
  var wsMenu = document.createElement('div');
  wsMenu.id = 'ppWsMenu';
  wsMenu.className = 'popover';
  wsMenu.hidden = true;
  wsMenu.setAttribute('role', 'menu');
  wsMenu.setAttribute('aria-label', 'Workspaces por contexto');
  topbar.appendChild(wsMenu);
  function renderWsMenu() {
    wsMenu.innerHTML = '<h3>Workspaces</h3>' +
      Object.keys(WORKSPACES).map(function (name) {
        var w = WORKSPACES[name];
        return '<button type="button" class="menu-item" role="menuitem" ' +
          'data-pp-ws="' + name + '"><span>' + esc(w.label) +
          '<span class="mod-desc">' + esc(w.desc) + '</span></span>' +
          (name === currentWs
            ? '<span class="mod-check" aria-label="workspace atual">✓</span>'
            : '') + '</button>';
      }).join('') +
      '<p class="pp-menu-note">Cada workspace guarda papel, TF, módulo e ' +
      'indicadores neste aparelho (' + deviceKey() + '). Trocar não ' +
      'apaga desenhos, posições, alertas nem planos.</p>';
    wsMenu.querySelectorAll('[data-pp-ws]').forEach(function (b) {
      b.onclick = function () {
        wsMenu.hidden = true;
        wsBtn.setAttribute('aria-expanded', 'false');
        applyWorkspace(b.dataset.ppWs);
      };
    });
  }
  wsBtn.onclick = function (e) {
    e.stopPropagation();
    renderWsMenu();
    wsMenu.hidden = !wsMenu.hidden;
    wsBtn.setAttribute('aria-expanded', String(!wsMenu.hidden));
    if (!wsMenu.hidden) {
      var r = wsBtn.getBoundingClientRect();
      wsMenu.style.left = Math.max(8,
        Math.min(innerWidth - wsMenu.offsetWidth - 8, r.left)) + 'px';
      wsMenu.style.top = (r.bottom + 6) + 'px';
      wsMenu.style.right = 'auto';
    }
  };
  document.addEventListener('pointerdown', function (e) {
    if (!wsMenu.hidden && !wsMenu.contains(e.target) &&
        e.target !== wsBtn && !wsBtn.contains(e.target)) {
      wsMenu.hidden = true;
      wsBtn.setAttribute('aria-expanded', 'false');
    }
  }, true);
  /* salva o estado do workspace atual conforme o uso */
  setInterval(function () {
    if (!replay) saveWorkspaceState(currentWs);
  }, 4000);

  /* ================= 3) ALERTAS A PARTIR DO GRÁFICO ================= */
  var alerts = ppGet('alertas', []);
  if (!Array.isArray(alerts)) alerts = [];
  var notifyOn = ppGet('alertas-notificacao', false) === true;

  var alertBtn = document.createElement('button');
  alertBtn.id = 'ppAlertBtn';
  alertBtn.type = 'button';
  alertBtn.className = 'ws-topbtn';
  alertBtn.title = 'Alertas de preço — criar do gráfico e central única';
  alertBtn.setAttribute('aria-label', 'Alertas de preço');
  var planBtn = document.createElement('button');
  planBtn.id = 'ppPlanBtn';
  planBtn.type = 'button';
  planBtn.className = 'ws-topbtn';
  planBtn.innerHTML = '🎯 <span class="btn-txt">Plano</span>';
  planBtn.title = 'Plano paper: entrada, stop e alvo arrastáveis no ' +
    'gráfico. Nenhuma ordem real é enviada.';
  planBtn.setAttribute('aria-label', 'Plano paper');
  var stratBtn = $('stratTopBtn');
  if (stratBtn) { stratBtn.after(alertBtn); alertBtn.after(planBtn); }
  else { topbar.appendChild(alertBtn); topbar.appendChild(planBtn); }
  function renderAlertBtn() {
    var active = alerts.filter(function (a) {
      return a.status === 'ativo';
    }).length;
    var fired = alerts.filter(function (a) {
      return a.status === 'disparado';
    }).length;
    alertBtn.innerHTML = '🔔 <span class="btn-txt">Alerta</span>' +
      (active ? '<span class="pp-count">' + active + '</span>' : '') +
      (fired ? '<span class="pp-count pp-fired">' + fired + '</span>' : '');
  }

  /* folha única (formulário + central), modal com fechamento óbvio */
  var sheet = document.createElement('div');
  sheet.id = 'ppSheet';
  sheet.hidden = true;
  sheet.innerHTML = '<div class="pp-sheet-back"></div>' +
    '<div class="pp-sheet-card" role="dialog" aria-modal="true">' +
    '<div class="pp-sheet-head"><span id="ppSheetTitle"></span>' +
    '<button type="button" id="ppSheetClose" aria-label="Fechar">✕</button>' +
    '</div><div id="ppSheetBody"></div></div>';
  document.body.appendChild(sheet);
  function openSheet(title, html) {
    $('ppSheetTitle').textContent = title;
    $('ppSheetBody').innerHTML = html;
    sheet.hidden = false;
    var first = sheet.querySelector('input,select,button:not(#ppSheetClose)');
    if (first && innerWidth > 900) first.focus();
  }
  function closeSheet() { sheet.hidden = true; }
  sheet.querySelector('.pp-sheet-back').onclick = closeSheet;
  $('ppSheetClose').onclick = closeSheet;
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !sheet.hidden) closeSheet();
  });

  function nearestLevel(price) {
    /* encaixa em nível BOS/CHoCH ou liquidez próximo (≤10px) */
    try {
      if (typeof geom === 'undefined' || !geom ||
          typeof state === 'undefined' || !state.bars.length) return null;
      var y = geom.Y(price), best = null;
      var consider = function (level, label) {
        if (!isFinite(level)) return;
        var d = Math.abs(geom.Y(level) - y);
        if (d <= 10 && (!best || d < best.d))
          best = { price: level, label: label, d: d };
      };
      if (typeof StructureCore !== 'undefined') {
        StructureCore.compute(state.bars,
          { sensitivity: state.structure.sensitivity })
          .events.forEach(function (ev) {
            consider(ev.level, 'nível ' + ev.type);
          });
      }
      if (typeof LiquidityCore !== 'undefined') {
        LiquidityCore.compute(state.bars, { tf: state.tf })
          .levels.forEach(function (lv) {
            consider(lv.price, 'liquidez ' + lv.side);
          });
      }
      return best;
    } catch (e) { return null; }
  }
  function openAlertForm(prefill) {
    prefill = prefill || {};
    var ticker = prefill.ticker || chartTicker();
    var price = prefill.price != null ? prefill.price : lastPrice();
    var cond = prefill.cond ||
      (price != null && lastPrice() != null && price < lastPrice()
        ? 'abaixo' : 'acima');
    openSheet('Novo alerta de preço',
      '<form id="ppAlertForm" novalidate>' +
      '<label class="pp-field"><span>Papel</span>' +
      '<input id="ppAlertTicker" value="' + esc(ticker) +
      '" autocapitalize="characters" autocomplete="off" required></label>' +
      '<label class="pp-field"><span>Preço (R$)</span>' +
      '<input id="ppAlertPrice" inputmode="decimal" value="' +
      (price != null ? fmtP(price) : '') + '" required></label>' +
      '<div class="pp-seg" role="group" aria-label="Condição">' +
      '<button type="button" data-pp-cond="acima">Acima de</button>' +
      '<button type="button" data-pp-cond="abaixo">Abaixo de</button></div>' +
      '<label class="pp-field"><span>Nota (opcional)</span>' +
      '<input id="ppAlertNote" value="' + esc(prefill.note || '') +
      '" placeholder="Ex.: rompimento do topo"></label>' +
      '<div class="pp-error" id="ppAlertError" role="alert" hidden></div>' +
      '<p class="pp-note">Verificação a cada atualização do dado ' +
      '(Yahoo, atraso ~15 min), com esta página aberta. Sem promessa ' +
      'de push em segundo plano.</p>' +
      '<div class="pp-actions">' +
      '<button type="submit" class="pp-primary">Criar alerta</button>' +
      '<button type="button" id="ppAlertCentral">Central de alertas</button>' +
      '</div></form>');
    var seg = sheet.querySelectorAll('[data-pp-cond]');
    var syncSeg = function () {
      seg.forEach(function (b) {
        b.classList.toggle('on', b.dataset.ppCond === cond);
      });
    };
    seg.forEach(function (b) {
      b.onclick = function () { cond = b.dataset.ppCond; syncSeg(); };
    });
    syncSeg();
    $('ppAlertCentral').onclick = openAlertCentral;
    $('ppAlertForm').onsubmit = function (e) {
      e.preventDefault();
      var t = $('ppAlertTicker').value.toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      var v = parseFloat(String($('ppAlertPrice').value)
        .replace(/\./g, '').replace(',', '.'));
      var err = $('ppAlertError');
      if (!t || !(v > 0)) {
        err.hidden = false;
        err.textContent = 'Confira o papel e um preço maior que zero.';
        return;
      }
      alerts.unshift({ id: 'a' + Date.now().toString(36), ticker: t,
        price: Math.round(v * 100) / 100, cond: cond,
        note: $('ppAlertNote').value.trim().slice(0, 120),
        status: 'ativo', createdAt: Date.now() });
      ppSet('alertas', alerts);
      renderAlertBtn();
      closeSheet();
      toast('🔔 Alerta criado: ' + t + ' ' +
        (cond === 'acima' ? 'acima' : 'abaixo') + ' de R$ ' + fmtP(v) +
        ' (dado com atraso ~15 min).');
    };
  }
  function openAlertCentral() {
    var rows = alerts.map(function (a) {
      var st = a.status === 'ativo' ? 'Ativo'
        : a.status === 'pausado' ? 'Pausado' : 'Disparado';
      return '<div class="pp-alert-row pp-' + a.status + '">' +
        '<div class="pp-alert-main"><b>' + esc(a.ticker) + '</b> ' +
        (a.cond === 'acima' ? 'acima' : 'abaixo') + ' de R$ ' +
        fmtP(a.price) +
        '<span class="pp-alert-state">' + st +
        (a.status === 'disparado' && a.triggerPrice != null
          ? ' a R$ ' + fmtP(a.triggerPrice) +
            (a.test ? ' (teste)' : '') : '') + '</span>' +
        (a.note ? '<span class="pp-alert-note">' + esc(a.note) +
          '</span>' : '') + '</div>' +
        '<div class="pp-alert-actions">' +
        (a.status === 'ativo'
          ? '<button type="button" data-pp-alert-pause="' + a.id +
            '">Pausar</button>'
          : '<button type="button" data-pp-alert-resume="' + a.id +
            '">Reativar</button>') +
        '<button type="button" data-pp-alert-del="' + a.id +
        '">Excluir</button></div></div>';
    }).join('');
    var notifState = typeof Notification === 'undefined'
      ? 'indisponível neste navegador'
      : Notification.permission === 'granted'
        ? (notifyOn ? 'ligada' : 'permitida, desligada aqui')
        : Notification.permission === 'denied'
          ? 'bloqueada no navegador' : 'não pedida';
    openSheet('Central de alertas',
      '<p class="pp-note">Alertas verificados a cada atualização do ' +
      'dado (Yahoo, atraso ~15 min), com esta página aberta. ' +
      'Notificação do navegador: ' + notifState +
      ' — depende de permissão e do navegador aberto; não é push ' +
      'garantido em segundo plano.</p>' +
      '<div class="pp-actions"><button type="button" class="pp-primary" ' +
      'id="ppAlertNew">＋ Novo alerta</button>' +
      '<button type="button" id="ppAlertNotify">' +
      (notifyOn ? 'Desligar notificação' : 'Ligar notificação') +
      '</button></div>' +
      (rows || '<p class="pp-empty">Nenhum alerta ainda. Toque longo ' +
        '(ou clique direito) num preço do gráfico para criar já ' +
        'preenchido.</p>'));
    $('ppAlertNew').onclick = function () { openAlertForm({}); };
    $('ppAlertNotify').onclick = function () {
      if (notifyOn) {
        notifyOn = false; ppSet('alertas-notificacao', false);
        openAlertCentral(); return;
      }
      if (typeof Notification === 'undefined') {
        toast('Notificação indisponível neste navegador. O disparo ' +
          'continua visível na tela.');
        return;
      }
      Notification.requestPermission().then(function (perm) {
        notifyOn = perm === 'granted';
        ppSet('alertas-notificacao', notifyOn);
        toast(notifyOn
          ? 'Notificação ligada (com o navegador aberto).'
          : 'Permissão não concedida. O disparo segue visível na tela.');
        openAlertCentral();
      });
    };
    sheet.querySelectorAll('[data-pp-alert-pause]').forEach(
      function (b) {
        b.onclick = function () {
          setAlertStatus(b.dataset.ppAlertPause, 'pausado');
          openAlertCentral();
        };
      });
    sheet.querySelectorAll('[data-pp-alert-resume]').forEach(
      function (b) {
        b.onclick = function () {
          setAlertStatus(b.dataset.ppAlertResume, 'ativo');
          openAlertCentral();
        };
      });
    sheet.querySelectorAll('[data-pp-alert-del]').forEach(function (b) {
      b.onclick = function () {
        alerts = alerts.filter(function (a) {
          return a.id !== b.dataset.ppAlertDel;
        });
        ppSet('alertas', alerts);
        renderAlertBtn();
        openAlertCentral();
      };
    });
  }
  function setAlertStatus(id, status) {
    alerts.forEach(function (a) {
      if (a.id === id) {
        a.status = status;
        if (status === 'ativo') {
          delete a.triggerPrice; delete a.triggeredAt; delete a.test;
        }
      }
    });
    ppSet('alertas', alerts);
    renderAlertBtn();
  }
  alertBtn.onclick = function () {
    if (alerts.length) openAlertCentral();
    else openAlertForm({});
  };

  var alertBanner = document.createElement('div');
  alertBanner.id = 'ppAlertBanner';
  alertBanner.hidden = true;
  alertBanner.setAttribute('role', 'alert');
  document.body.appendChild(alertBanner);
  function fireAlert(a, price, isTest) {
    a.status = 'disparado';
    a.triggerPrice = price;
    a.triggeredAt = Date.now();
    a.test = !!isTest;
    ppSet('alertas', alerts);
    renderAlertBtn();
    var msg = '🔔 ' + a.ticker + ' ' +
      (a.cond === 'acima' ? 'acima' : 'abaixo') + ' de R$ ' +
      fmtP(a.price) + ' — dado a R$ ' + fmtP(price) +
      ' (atraso ~15 min)' + (isTest ? ' · disparo de teste' : '') +
      (a.note ? ' · ' + a.note : '');
    alertBanner.innerHTML = '<span>' + esc(msg) + '</span>' +
      '<button type="button" id="ppBannerOpen">Ver alertas</button>' +
      '<button type="button" id="ppBannerClose" aria-label="Fechar aviso">' +
      '✕</button>';
    alertBanner.hidden = false;
    $('ppBannerClose').onclick = function () {
      alertBanner.hidden = true;
    };
    $('ppBannerOpen').onclick = function () {
      alertBanner.hidden = true;
      openAlertCentral();
    };
    toast(msg);
    if (notifyOn && typeof Notification !== 'undefined' &&
        Notification.permission === 'granted') {
      try { new Notification('FlowGraph — alerta', { body: msg }); }
      catch (e) {}
    }
  }
  function priceForTicker(ticker) {
    if (ticker === chartTicker()) return lastPrice();
    try {
      var rows = state.radar && state.radar.data &&
        state.radar.data.rows;
      if (rows) {
        var r = rows.find(function (x) { return x.ticker === ticker; });
        if (r && r.metrics && isFinite(r.metrics.price))
          return r.metrics.price;
      }
      var mov = state.radar && state.radar.mov && state.radar.mov.rows;
      if (mov) {
        var m = mov.find(function (x) { return x.ticker === ticker; });
        if (m && isFinite(m.price)) return m.price;
      }
    } catch (e) {}
    return null;
  }
  function checkAlerts(override) {
    if (replay) return []; /* alertas reais pausados no replay */
    var fired = [];
    alerts.forEach(function (a) {
      var price = override && override.ticker === a.ticker
        ? override.price : priceForTicker(a.ticker);
      if (price != null && alertTriggered(a, price)) {
        fireAlert(a, price, !!(override && override.test));
        fired.push(a.id);
      }
    });
    return fired;
  }
  setInterval(function () { checkAlerts(); }, 20000);

  /* toque longo / clique direito num preço do gráfico */
  var wrap = $('wrap'), canvas = $('chart');
  function alertFromChartEvent(clientY) {
    if (typeof geom === 'undefined' || !geom) return;
    var r = wrap.getBoundingClientRect();
    var y = clientY - r.top;
    if (y < 0 || y > geom.priceH) return;
    var price = geom.priceAt(y);
    var snap = nearestLevel(price);
    openAlertForm({ ticker: chartTicker(),
      price: Math.round((snap ? snap.price : price) * 100) / 100,
      note: snap ? snap.label : '' });
  }
  if (canvas) {
    canvas.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      alertFromChartEvent(e.clientY);
    });
    var pressTimer = null, pressStart = null;
    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;
      pressStart = { x: e.clientX, y: e.clientY };
      clearTimeout(pressTimer);
      pressTimer = setTimeout(function () {
        if (pressStart) alertFromChartEvent(pressStart.y);
      }, 600);
    });
    ['pointermove', 'pointerup', 'pointercancel'].forEach(function (ev) {
      canvas.addEventListener(ev, function (e) {
        if (ev === 'pointermove' && pressStart &&
            Math.hypot(e.clientX - pressStart.x,
              e.clientY - pressStart.y) < 8) return;
        clearTimeout(pressTimer);
        if (ev !== 'pointermove') pressStart = null;
      });
    });
  }

  /* ================= 4) PLANO PAPER NO GRÁFICO ================= */
  var plans = ppGet('planos', []);
  if (!Array.isArray(plans)) plans = [];
  var draft = null; /* plano em edição (ainda não salvo ou salvo) */

  var planLayer = document.createElement('div');
  planLayer.id = 'ppPlanLayer';
  if (wrap) wrap.appendChild(planLayer);
  var PLAN_LINES = [
    ['target', 'Alvo', '#16C784'],
    ['entry', 'Entrada', '#38BDF8'],
    ['stop', 'Stop', '#FF3B5C']
  ];
  function activePlan() {
    if (draft && draft.ticker === chartTicker()) return draft;
    var mine = plans.filter(function (p) {
      return p.ticker === chartTicker();
    });
    return mine.length ? mine[0] : null;
  }
  function renderPlanLines() {
    if (replay) { planLayer.innerHTML = ''; return; }
    var plan = activePlan();
    if (!plan || typeof geom === 'undefined' || !geom) {
      planLayer.innerHTML = '';
      return;
    }
    var m = planMetrics(plan);
    var cur = lastPrice();
    planLayer.innerHTML = PLAN_LINES.map(function (cfg) {
      var key = cfg[0], price = plan[key];
      var yRaw = geom.Y(price);
      var y = Math.max(22, Math.min(geom.priceH - 22, yRaw));
      var off = yRaw < 22 ? '↑ ' : yRaw > geom.priceH - 22 ? '↓ ' : '';
      var pct = (price / plan.entry - 1) * 100;
      var rTxt = '';
      if (m && key === 'target' && m.r != null)
        rTxt = ' · ' + m.r.toFixed(1).replace('.', ',') + 'R';
      if (m && key === 'stop') rTxt = ' · −1,0R';
      var dist = cur ? ' · ' +
        ((price / cur - 1) * 100).toFixed(1).replace('.', ',') +
        '% do atual' : '';
      return '<div class="pp-plan-line" data-pp-line="' + key +
        '" style="top:' + Math.round(y) + 'px;--pp-c:' + cfg[2] + '">' +
        '<span class="pp-plan-tag">' + off + cfg[1] + ' R$ ' + fmtP(price) +
        ' (' + (pct >= 0 ? '+' : '') +
        pct.toFixed(1).replace('.', ',') + '%)' + rTxt + dist + '</span>' +
        '<button type="button" class="pp-plan-handle" style="right:' +
        ({ target: 2, entry: 50, stop: 98 }[key]) + 'px" ' +
        'data-pp-handle="' + key + '" aria-label="Arrastar ' + cfg[1] +
        ' do plano paper" title="Arraste para ajustar ' + cfg[1] +
        '">⠿</button></div>';
    }).join('') +
      '<div class="pp-plan-badge">🎯 Plano paper · ' + esc(plan.ticker) +
      (m && m.r != null
        ? ' · ' + m.r.toFixed(1).replace('.', ',') + 'R · risco R$ ' +
          fmtP(m.riskBRL) : '') + '</div>';
    planLayer.querySelectorAll('[data-pp-handle]').forEach(function (h) {
      h.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var key = h.dataset.ppHandle;
        var move = function (ev) {
          var r = wrap.getBoundingClientRect();
          var price = geom.priceAt(ev.clientY - r.top);
          if (!(price > 0)) return;
          plan[key] = Math.round(price * 100) / 100;
          if (draft && draft.id === plan.id) draft = plan;
          renderPlanLines();
          syncPlanForm(plan);
        };
        var up = function () {
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          if (plans.some(function (p) { return p.id === plan.id; })) {
            plans = plans.map(function (p) {
              return p.id === plan.id ? plan : p;
            });
            ppSet('planos', plans);
            renderPlanList();
          }
          toast('Plano paper: ' + key + ' em R$ ' + fmtP(plan[key]) +
            (planMetrics(plan) && planMetrics(plan).r != null
              ? ' · ' + planMetrics(plan).r.toFixed(1)
                  .replace('.', ',') + 'R' : ''));
        };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
      });
    });
  }
  function planFormHtml(plan) {
    var m = planMetrics(plan);
    return '<form id="ppPlanForm" novalidate>' +
      '<div class="pp-seg" role="group" aria-label="Lado do plano">' +
      '<button type="button" data-pp-side="compra">Compra</button>' +
      '<button type="button" data-pp-side="venda">Venda</button></div>' +
      ['entry|Entrada', 'stop|Stop', 'target|Alvo'].map(function (f) {
        var parts = f.split('|');
        return '<label class="pp-field"><span>' + parts[1] +
          ' (R$)</span><input data-pp-plan="' + parts[0] +
          '" inputmode="decimal" value="' + fmtP(plan[parts[0]]) +
          '"></label>';
      }).join('') +
      '<label class="pp-field"><span>Quantidade (opcional)</span>' +
      '<input data-pp-plan="qty" inputmode="numeric" value="' +
      (plan.qty || '') + '" placeholder="100"></label>' +
      '<div class="pp-plan-metrics" id="ppPlanMetrics">' +
      planMetricsHtml(plan) + '</div>' +
      '<div class="pp-error" id="ppPlanError" role="alert" hidden></div>' +
      '<p class="pp-note pp-paper-warn">Paper — nenhuma ordem real é ' +
      'enviada. O plano fica só neste aparelho, separado da posição ' +
      'real cadastrada. Arraste as linhas no gráfico para ajustar.</p>' +
      '<div class="pp-actions">' +
      '<button type="submit" class="pp-primary">Salvar plano paper</button>' +
      (plans.some(function (p) { return p.id === plan.id; })
        ? '<button type="button" id="ppPlanDelete">Excluir plano</button>'
        : '<button type="button" id="ppPlanDiscard">Descartar</button>') +
      '</div></form>';
  }
  function planMetricsHtml(plan) {
    var m = planMetrics(plan);
    if (!m) return 'Preencha entrada, stop e alvo.';
    if (!m.valid)
      return '⚠ Para ' + plan.side + ', a ordem dos preços não fecha: ' +
        (plan.side === 'venda'
          ? 'alvo < entrada < stop.' : 'stop < entrada < alvo.');
    return 'Risco <b>R$ ' + fmtP(m.riskBRL) + '</b> (' +
      fmtP(m.stopPct) + '%) · Alvo <b>+' + fmtP(m.targetPct) +
      '%</b> · <b>' + m.r.toFixed(2).replace('.', ',') + 'R</b>' +
      ' · ganho potencial R$ ' + fmtP(m.rewardBRL);
  }
  function syncPlanForm(plan) {
    var form = $('ppPlanForm');
    if (!form) return;
    form.querySelectorAll('[data-pp-plan]').forEach(function (input) {
      var key = input.dataset.ppPlan;
      if (document.activeElement !== input)
        input.value = key === 'qty' ? (plan.qty || '') : fmtP(plan[key]);
    });
    var box = $('ppPlanMetrics');
    if (box) box.innerHTML = planMetricsHtml(plan);
    form.querySelectorAll('[data-pp-side]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.ppSide === plan.side);
    });
  }
  function openPlanForm(plan) {
    draft = plan;
    renderPlanLines();
    openSheet('Plano paper — ' + plan.ticker, planFormHtml(plan));
    syncPlanForm(plan);
    var form = $('ppPlanForm');
    form.querySelectorAll('[data-pp-side]').forEach(function (b) {
      b.onclick = function () {
        plan.side = b.dataset.ppSide;
        if (plan.side === 'venda' && plan.stop < plan.entry) {
          var s = plan.stop; plan.stop = plan.target; plan.target = s;
        }
        if (plan.side === 'compra' && plan.stop > plan.entry) {
          var s2 = plan.stop; plan.stop = plan.target; plan.target = s2;
        }
        renderPlanLines(); syncPlanForm(plan);
      };
    });
    form.querySelectorAll('[data-pp-plan]').forEach(function (input) {
      input.addEventListener('input', function () {
        var key = input.dataset.ppPlan;
        var v = parseFloat(String(input.value)
          .replace(/\./g, '').replace(',', '.'));
        if (isFinite(v) && v >= 0) {
          plan[key] = key === 'qty' ? Math.round(v)
            : Math.round(v * 100) / 100;
          renderPlanLines();
          var box = $('ppPlanMetrics');
          if (box) box.innerHTML = planMetricsHtml(plan);
        }
      });
    });
    var del = $('ppPlanDelete');
    if (del) del.onclick = function () {
      plans = plans.filter(function (p) { return p.id !== plan.id; });
      ppSet('planos', plans);
      draft = null;
      closeSheet(); renderPlanLines(); renderPlanList();
      toast('Plano paper excluído. Posição real não foi tocada.');
    };
    var discard = $('ppPlanDiscard');
    if (discard) discard.onclick = function () {
      draft = null;
      closeSheet(); renderPlanLines();
    };
    form.onsubmit = function (e) {
      e.preventDefault();
      var m = planMetrics(plan);
      var err = $('ppPlanError');
      if (!m || !m.valid) {
        err.hidden = false;
        err.textContent = 'Ajuste os preços: ' +
          (plan.side === 'venda' ? 'alvo < entrada < stop.'
            : 'stop < entrada < alvo.');
        return;
      }
      plan.savedAt = Date.now();
      if (plans.some(function (p) { return p.id === plan.id; }))
        plans = plans.map(function (p) {
          return p.id === plan.id ? plan : p;
        });
      else plans.unshift(plan);
      ppSet('planos', plans);
      draft = null;
      closeSheet(); renderPlanLines(); renderPlanList();
      toast('🎯 Plano paper salvo: ' + plan.ticker + ' · ' +
        m.r.toFixed(1).replace('.', ',') + 'R · risco R$ ' +
        fmtP(m.riskBRL) + '. Nenhuma ordem real foi enviada.');
    };
  }
  function newPlan() {
    var cur = lastPrice();
    if (!cur) {
      toast('Sem preço carregado para montar o plano. Abra um papel ' +
        'com candles primeiro.');
      return;
    }
    var entry = Math.round(cur * 100) / 100;
    openPlanForm({ id: 'p' + Date.now().toString(36),
      ticker: chartTicker(), side: 'compra', entry: entry,
      stop: Math.round(entry * 0.97 * 100) / 100,
      target: Math.round(entry * 1.06 * 100) / 100,
      qty: 100, createdAt: Date.now() });
  }
  planBtn.onclick = function () {
    var existing = activePlan();
    if (existing && !draft) openPlanForm(
      JSON.parse(JSON.stringify(existing)));
    else newPlan();
  };

  /* lista de planos dentro de Posições, separada da posição real */
  var planSection = document.createElement('div');
  planSection.id = 'ppPlanSection';
  var posList = $('posList');
  if (posList) posList.after(planSection);
  function renderPlanList() {
    if (!planSection) return;
    planSection.innerHTML =
      '<div class="radar-sec">Planos paper · ' + plans.length +
      ' (sem ordem real)</div>' +
      (plans.length ? plans.map(function (p) {
        var m = planMetrics(p);
        return '<div class="pp-plan-card' +
          (p.ticker === chartTicker() ? ' on' : '') + '">' +
          '<button type="button" class="pp-plan-open" ' +
          'data-pp-plan-open="' + p.id + '"><b>' + esc(p.ticker) +
          '</b> ' + p.side + ' · entrada R$ ' + fmtP(p.entry) +
          ' · stop R$ ' + fmtP(p.stop) + ' · alvo R$ ' +
          fmtP(p.target) +
          (m && m.r != null ? ' · <b>' +
            m.r.toFixed(1).replace('.', ',') + 'R</b> · risco R$ ' +
            fmtP(m.riskBRL) : '') + '</button>' +
          '<button type="button" data-pp-plan-edit="' + p.id +
          '">Editar</button>' +
          '<button type="button" data-pp-plan-del="' + p.id +
          '">Excluir</button></div>';
      }).join('')
      : '<p class="pp-empty">Nenhum plano paper. Toque em 🎯 Plano ' +
        'para montar entrada, stop e alvo no gráfico.</p>');
    planSection.querySelectorAll('[data-pp-plan-open]').forEach(
      function (b) {
        b.onclick = function () {
          var p = plans.find(function (x) {
            return x.id === b.dataset.ppPlanOpen;
          });
          if (p && p.ticker !== chartTicker() &&
              typeof selectTicker === 'function') selectTicker(p.ticker);
          if (innerWidth <= 900 && innerHeight > innerWidth) {
            var g = document.querySelector('[data-mobile-tab="grafico"]');
            if (g) g.click();
          }
        };
      });
    planSection.querySelectorAll('[data-pp-plan-edit]').forEach(
      function (b) {
        b.onclick = function () {
          var p = plans.find(function (x) {
            return x.id === b.dataset.ppPlanEdit;
          });
          if (!p) return;
          var open = function () {
            openPlanForm(JSON.parse(JSON.stringify(p)));
          };
          if (p.ticker !== chartTicker() &&
              typeof selectTicker === 'function') {
            var pr = selectTicker(p.ticker);
            if (pr && pr.then) pr.then(open); else open();
          } else open();
        };
      });
    planSection.querySelectorAll('[data-pp-plan-del]').forEach(
      function (b) {
        b.onclick = function () {
          plans = plans.filter(function (p) {
            return p.id !== b.dataset.ppPlanDel;
          });
          ppSet('planos', plans);
          renderPlanList(); renderPlanLines();
          toast('Plano paper excluído. Posição real não foi tocada.');
        };
      });
  }

  /* ================= 5) CARIMBO DE FRESCOR ================= */
  var freshPill = document.createElement('span');
  freshPill.id = 'ppFresh';
  freshPill.title = 'Fonte e horário real do dado. Velho = intradiário ' +
    'mais de 45 min após fechar o candle, ou 1D/1S com mais de 4 dias: ' +
    'aparece esmaecido.';
  var legendBar = $('fgLegendBar');
  if (legendBar) legendBar.appendChild(freshPill);
  else if (wrap) { freshPill.classList.add('pp-fresh-float');
    wrap.appendChild(freshPill); }
  var delayBadge = $('delayBadge');
  if (delayBadge) delayBadge.classList.add('ws-hidden');

  var radarFresh = document.createElement('div');
  radarFresh.id = 'ppRadarFresh';
  var radarList = $('radarList');
  if (radarList) radarList.before(radarFresh);

  function renderFreshness() {
    if (replay) {
      freshPill.textContent = 'REPLAY · histórico Yahoo · sem ordem real';
      freshPill.classList.remove('pp-stale');
      if (wrap) wrap.classList.remove('pp-chart-stale');
      radarFresh.textContent =
        '⏪ Replay: Radar pausado (não mostra o futuro do cursor)';
      radarFresh.classList.add('pp-stale');
      return;
    }
    var now = Date.now();
    /* gráfico */
    if (typeof state !== 'undefined' && state.bars &&
        state.bars.length) {
      var last = state.bars[state.bars.length - 1];
      var f = freshness(state.tf, last.t, now);
      freshPill.textContent = 'Yahoo · ' +
        fmtClockSP(last.t * 1000) + ' · ~15 min' +
        (f.stale ? ' · velho' : '');
      freshPill.classList.toggle('pp-stale', f.stale);
      if (wrap) wrap.classList.toggle('pp-chart-stale', f.stale);
    } else {
      freshPill.textContent =
        'Yahoo · horário indisponível · ~15 min';
      freshPill.classList.add('pp-stale');
    }
    /* Radar */
    try {
      var mov = state.radar && state.radar.mov;
      var gen = state.radar && state.radar.data &&
        state.radar.data.generatedAt;
      if (state.radar && state.radar.tab === 'mov' && mov && mov.at) {
        var fm = freshness('15m', mov.at / 1000, now);
        radarFresh.textContent = 'brapi · ' +
          fmtClockSP(mov.at) + ' · ~15 min' +
          (fm.stale ? ' · velho' : '');
        radarFresh.classList.toggle('pp-stale', fm.stale);
        if (radarList) radarList.classList.toggle('pp-list-stale',
          fm.stale);
      } else if (gen) {
        var genMs = Date.parse(gen);
        var fr = freshness('1d', genMs / 1000, now);
        radarFresh.textContent = 'Snapshot Yahoo · ' +
          fmtClockSP(genMs) + ' · ~15 min' +
          (fr.stale ? ' · velho' : '');
        radarFresh.classList.toggle('pp-stale', fr.stale);
        if (radarList) radarList.classList.toggle('pp-list-stale',
          fr.stale);
      } else {
        radarFresh.textContent =
          'Radar · horário indisponível · ~15 min';
        radarFresh.classList.add('pp-stale');
      }
    } catch (e) {}
    /* Agressão */
    try {
      var aggPanel = $('aggPanel');
      if (aggPanel) {
        var stamp = aggPanel.querySelector('#ppAggFresh');
        if (!stamp) {
          stamp = document.createElement('div');
          stamp.id = 'ppAggFresh';
          var head = $('aggPanelHead');
          if (head) head.after(stamp);
          else aggPanel.prepend(stamp);
        }
        var imp = null;
        try {
          imp = JSON.parse(localStorage.getItem(
            'grafico-pro:proto-agressao-b3') || 'null');
        } catch (e2) {}
        if (imp && imp.date) {
          stamp.textContent = 'Arquivo B3 importado · pregão de ' +
            imp.date.split('-').reverse().join('/') +
            ' · lado do agressor estimado (tick rule)';
          stamp.classList.toggle('pp-stale',
            imp.date < new Date(now - 4 * 86400000)
              .toISOString().slice(0, 10));
        } else if (typeof state !== 'undefined' && state.bars &&
            state.bars.length) {
          var lb = state.bars[state.bars.length - 1];
          var fa = freshness(state.tf, lb.t, now);
          stamp.textContent = 'Inferência Yahoo · ' +
            fmtClockSP(lb.t * 1000) + ' · ~15 min' +
            (fa.stale ? ' · velho' : '');
          stamp.classList.toggle('pp-stale', fa.stale);
        } else {
          stamp.textContent =
            'Agressão · horário do dado indisponível';
          stamp.classList.add('pp-stale');
        }
      }
    } catch (e) {}
  }

  /* ---------- ganchos de atualização ---------- */
  function onDataUpdate() {
    renderLinkChip();
    renderFreshness();
    renderPlanLines();
    highlightModuleTicker();
    checkAlerts();
  }
  if (typeof draw === 'function') {
    var origDraw = draw;
    draw = function () {
      origDraw();
      renderPlanLines();
    };
  }
  if (typeof updateStatus === 'function') {
    var origUpdateStatus = updateStatus;
    updateStatus = function () {
      origUpdateStatus();
      onDataUpdate();
    };
  }
  setInterval(function () {
    renderFreshness();
    highlightModuleTicker();
  }, 30000);

  /* celular: Workspaces/Plano/Alerta também no menu ⋯ Mais */
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(function () {
      var menu = document.querySelector('.menu-pop[data-more]');
      if (!menu || menu.querySelector('[data-pp-more-ws]')) return;
      var extra = document.createElement('div');
      extra.innerHTML =
        '<button type="button" data-pp-more-ws>▦ Workspaces</button>' +
        '<button type="button" data-pp-more-alert>🔔 Alertas</button>' +
        '<button type="button" data-pp-more-plan>🎯 Plano paper</button>' +
        '<button type="button" data-pp-more-replay>⏪ Replay</button>';
      menu.appendChild(extra);
      var go = function (fn) {
        return function () {
          if (typeof closeMenus === 'function') closeMenus();
          fn();
        };
      };
      extra.querySelector('[data-pp-more-ws]').onclick =
        go(function () { wsBtn.click(); });
      extra.querySelector('[data-pp-more-alert]').onclick =
        go(function () { alertBtn.click(); });
      extra.querySelector('[data-pp-more-plan]').onclick =
        go(function () { planBtn.click(); });
      extra.querySelector('[data-pp-more-replay]').onclick =
        go(function () { replayBtn.click(); });
    }).observe(document.body, { childList: true });
  }

  /* ================= 6) REPLAY DE SWING =================
     Candle fechado real (Yahoo), futuro escondido: durante a sessão
     state.bars é a série TRUNCADA no cursor, então indicadores,
     estratégias/coloração, Warren, liquidez, BOS/CHoCH e agressão
     inferida recalculam sem lookahead. Radar/Notícias/alertas reais
     ficam pausados e rotulados; fundamentos do Warren idem (são do
     presente). Desenhos com âncora no futuro somem e voltam ao sair;
     desenho criado no replay é guardado e somado ao sair (só neste
     protótipo). Paper do replay é conta separada, sem ordem real. */
  var replayBtn = document.createElement('button');
  replayBtn.id = 'ppReplayBtn';
  replayBtn.type = 'button';
  replayBtn.className = 'ws-topbtn';
  replayBtn.innerHTML = '⏪ <span class="btn-txt">Replay</span>';
  replayBtn.title = 'Replay de swing: reproduzir candles históricos ' +
    'fechados sem ver o futuro, com paper separado (sem ordem real)';
  replayBtn.setAttribute('aria-label', 'Replay de swing');
  if (planBtn) planBtn.after(replayBtn);
  else topbar.appendChild(replayBtn);

  var replayBar = document.createElement('div');
  replayBar.id = 'ppReplayBar';
  replayBar.hidden = true;
  replayBar.setAttribute('aria-label', 'Controles do replay');
  var rangeBarEl = $('rangeBar');
  if (rangeBarEl) rangeBarEl.after(replayBar);
  var replaySeal = document.createElement('div');
  replaySeal.id = 'ppReplaySeal';
  replaySeal.hidden = true;
  if (wrap) wrap.appendChild(replaySeal);
  var replayPaperLayer = document.createElement('div');
  replayPaperLayer.id = 'ppReplayPaperLayer';
  if (wrap) wrap.appendChild(replayPaperLayer);

  function tfLabel(tf) {
    return ({ '15m': '15m', '30m': '30m', '60m': '60m', '1d': '1D',
      '1wk': '1S' })[tf] || tf;
  }
  function fmtBarTime(t, tf) {
    var d = new Date(t * 1000);
    var base = d.toLocaleDateString('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit',
      year: 'numeric' });
    if (tf === '1d' || tf === '1wk') return base;
    return base + ' ' + d.toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo', hour: '2-digit',
      minute: '2-digit' });
  }
  function toLocalInput(tSec) {
    var d = new Date(tSec * 1000);
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit',
      hourCycle: 'h23' }).formatToParts(d);
    var o = {};
    parts.forEach(function (p) { o[p.type] = p.value; });
    return o.year + '-' + o.month + '-' + o.day + 'T' +
      o.hour + ':' + o.minute;
  }
  function fromLocalInput(v) {
    /* interpreta como horário de São Paulo (UTC-3, sem horário de verão) */
    var m = String(v || '').match(
      /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], (+m[4] || 10) + 3,
      +m[5] || 0) / 1000;
  }
  /* série completa disponível para papel/TF (sem inventar dado) */
  function fullSeries(ticker, tf) {
    if (typeof state === 'undefined') return [];
    var live = state.liveCache && state.liveCache[ticker + '|' + tf];
    if (live && live.length) return live.slice();
    if (ticker === state.ticker && tf === state.tf && !replay &&
        state.bars.length) return state.bars.slice();
    if (state.data && state.ticker === ticker && state.data.series) {
      var rows = state.data.series[tf === '1wk' ? '1d' : tf] || [];
      var bars = rows.map(function (r) {
        var b = { t: r[0], o: r[1], h: r[2], l: r[3], c: r[4],
          v: r[5] || 0 };
        if (isFinite(r[6])) b.n = r[6];
        return b;
      });
      if (tf === '1wk' && typeof toWeekly === 'function')
        return toWeekly(rows);
      return bars;
    }
    if (typeof loadImportedCache === 'function') {
      var cached = loadImportedCache(ticker, tf);
      if (cached) return cached.bars.slice();
    }
    return [];
  }
  function seriesInfo(ticker, tf) {
    var bars = fullSeries(ticker, tf);
    return { bars: bars, count: bars.length,
      first: bars.length ? bars[0].t : null,
      last: bars.length ? bars[bars.length - 1].t : null };
  }

  function openReplayConfig() {
    if (replay) { renderReplayBar(); return; }
    var ticker = chartTicker();
    var tf = typeof state !== 'undefined' ? state.tf : '1d';
    var info = seriesInfo(ticker, tf);
    if (!info.count) {
      toast('Sem candles carregados de ' + ticker + ' em ' +
        tfLabel(tf) + ' para o replay. Abra o papel e aguarde o dado.');
      return;
    }
    var saved = ppGet('replay-config', {});
    var defStartIdx = Math.max(1,
      info.count - (saved.candles || 100));
    var defStart = info.bars[defStartIdx].t;
    var rangeTxt = 'Disponível neste aparelho: ' + info.count +
      ' candles de ' + fmtBarTime(info.first, tf) + ' a ' +
      fmtBarTime(info.last, tf) + ' (Yahoo, atraso ~15 min na coleta; ' +
      'intradiário tem histórico curto na fonte).';
    openSheet('⏪ Replay de swing — ' + ticker + ' · ' + tfLabel(tf),
      '<form id="ppReplayForm" novalidate>' +
      '<p class="pp-note">Reproduz candles <b>fechados reais</b> um a ' +
      'um, com o futuro escondido: indicadores, Warren, liquidez, ' +
      'estrutura e agressão inferida recalculam só até o cursor. ' +
      'Radar, Notícias e alertas reais ficam pausados. Paper ' +
      'separado, <b>sem ordem real</b> e sem tick/book.</p>' +
      '<p class="pp-note" id="ppReplayRange">' + esc(rangeTxt) + '</p>' +
      '<label class="pp-field"><span>Início (primeiro candle a ' +
      'revelar)</span><input id="ppReplayStart" type="datetime-local" ' +
      'value="' + toLocalInput(defStart) + '" required></label>' +
      '<label class="pp-field"><span>Fim (opcional)</span>' +
      '<input id="ppReplayEnd" type="datetime-local" value="' +
      toLocalInput(info.last) + '"></label>' +
      '<label class="pp-field"><span>Candles de contexto antes do ' +
      'início</span><input id="ppReplayContext" type="number" min="0" ' +
      'max="400" step="10" value="' + (saved.context || 80) +
      '"></label>' +
      '<label class="pp-field"><span>Capital paper (R$)</span>' +
      '<input id="ppReplayCapital" inputmode="decimal" value="' +
      fmtP(saved.capital || 100000) + '"></label>' +
      '<label class="pp-field"><span>Custo por lado (% do valor)</span>' +
      '<input id="ppReplayCost" inputmode="decimal" value="' +
      String(saved.costPct != null ? saved.costPct : 0.05)
        .replace('.', ',') + '"></label>' +
      '<div class="pp-error" id="ppReplayError" role="alert" hidden>' +
      '</div>' +
      '<div class="pp-actions"><button type="submit" ' +
      'class="pp-primary">Iniciar replay</button></div>' +
      '<p class="pp-note">Regras paper: mercado executa na abertura ' +
      'do próximo candle revelado; limite ao tocar (abertura se o ' +
      'gap for melhor); stop e alvo no mesmo candle = stop primeiro. ' +
      'Arrastar o progresso para frente marca a sessão como ' +
      'exploratória.</p></form>');
    $('ppReplayForm').onsubmit = function (e) {
      e.preventDefault();
      var err = $('ppReplayError');
      var fail = function (msg) {
        err.hidden = false; err.textContent = msg;
      };
      var startTs = fromLocalInput($('ppReplayStart').value);
      var endTs = fromLocalInput($('ppReplayEnd').value);
      var context = Math.max(0, Math.min(400,
        parseInt($('ppReplayContext').value, 10) || 0));
      var capital = parseFloat(String($('ppReplayCapital').value)
        .replace(/\./g, '').replace(',', '.'));
      var costPct = parseFloat(String($('ppReplayCost').value)
        .replace(',', '.'));
      if (startTs == null) return fail('Informe a data/hora de início.');
      if (!(capital > 0)) return fail('Capital paper precisa ser ' +
        'maior que zero.');
      if (!(costPct >= 0 && costPct <= 5))
        return fail('Custo por lado entre 0% e 5%.');
      var startIdx = ReplayCore.firstIndexAtOrAfter(info.bars, startTs);
      if (startIdx < 0 || startTs < info.first - 1)
        return fail('Início fora do histórico disponível. ' + rangeTxt);
      var endIdx = endTs == null ? info.count - 1
        : ReplayCore.lastIndexAtOrBefore(info.bars, endTs + 86399);
      if (endIdx < startIdx)
        return fail('O fim precisa ser depois do início. ' + rangeTxt);
      ppSet('replay-config', { context: context, capital: capital,
        costPct: costPct, candles: endIdx - startIdx + 1 });
      closeSheet();
      startReplay({ ticker: ticker, tf: tf, bars: info.bars,
        startIdx: startIdx, endIdx: endIdx, context: context,
        capital: capital, costPct: costPct });
    };
  }
  replayBtn.onclick = openReplayConfig;

  function snapshotPreReplay() {
    return {
      ticker: chartTicker(),
      tf: state.tf,
      bars: state.bars.slice(),
      view: { end: state.view.end, count: state.view.count },
      priceScale: { zoom: state.priceScale.zoom,
        center: state.priceScale.center },
      drawings: JSON.parse(JSON.stringify(state.drawings || [])),
      compare: state.compare,
      module: body.classList.contains('ws-news-open') ? 'noticias'
        : (!body.classList.contains('module-hidden')
          ? state.rpModule : null),
      mobile: body.dataset.mobile,
      indInstances: JSON.parse(JSON.stringify(state.indInstances || []))
    };
  }
  function startReplay(cfg) {
    var snap = snapshotPreReplay();
    var session = ReplayCore.createSession(cfg);
    replay = {
      cfg: cfg, session: session, snap: snap,
      fullBars: cfg.bars, tf: cfg.tf, ticker: cfg.ticker,
      playing: false, timer: null,
      speed: ppGet('replay-velocidade', 1),
      qty: ppGet('replay-qty', 100),
      plan: null, ended: false, notice: '',
      maxCursor: cfg.startIdx - 1
    };
    if ([0.25, 0.5, 1, 2, 4, 8].indexOf(replay.speed) < 0)
      replay.speed = 1;
    body.classList.add('pp-replaying');
    /* pausa o que vazaria futuro ou presente */
    if (typeof stopReplay === 'function') stopReplay();
    state.compare = null;
    if (typeof renderCompareTag === 'function') renderCompareTag();
    applyReplayCursor(true);
    renderReplayBar();
    notifyReplaySignals({});
    toast('⏪ Replay iniciado: ' + cfg.ticker + ' · ' +
      tfLabel(cfg.tf) + ' · ' + (cfg.endIdx - cfg.startIdx + 1) +
      ' candles para revelar. Futuro escondido, sem ordem real.');
  }
  function replayCursorBar() {
    return replay.fullBars[replay.session.cursor] || null;
  }
  function applyReplayCursor(first) {
    var s = replay.session, cfg = replay.cfg;
    /* v40: ferramentas calculam com TODO o histórico anterior
       carregado até o cursor (warmup igual ao dia a dia naquela
       data), não só a janela de contexto. Futuro segue fora:
       a série termina no cursor. */
    var upto = Math.max(cfg.startIdx - 1, s.cursor);
    state.bars = replay.fullBars.slice(0, upto + 1);
    state.replay = { on: false, idx: 0, playing: false, timer: null };
    /* desenhos: só âncoras até o cursor */
    var cursorT = replayCursorBar() ? replayCursorBar().t : 0;
    var kept = (replay.snap.drawings || []).filter(function (d) {
      return (d.pts || []).every(function (q) { return q.t <= cursorT; });
    });
    var created = (state.drawings || []).filter(function (d) {
      return !(replay.snap.drawings || []).some(function (o) {
        return JSON.stringify(o) === JSON.stringify(d);
      });
    });
    replay.createdDrawings = created;
    state.drawings = kept.concat(created);
    state.selDraw = -1;
    if (state.selEl && state.selEl.kind === 'drawing')
      state.selEl = null;
    /* janela: contexto + revelados, cursor sempre visível */
    var visibleCount = Math.min(160,
      Math.max(40, cfg.context + (s.cursor - cfg.startIdx + 1)));
    /* cursor é o último candle visível mesmo com histórico longo */
    state.view = { end: state.bars.length,
      count: Math.min(visibleCount, state.bars.length) };
    state.priceScale = { zoom: 1, center: null };
    state.cross = -1;
    if (typeof computeIndicators === 'function') computeIndicators();
    if (typeof computeStrategies === 'function') computeStrategies();
    if (typeof refreshPatternScan === 'function') refreshPatternScan();
    if (typeof buildControls === 'function') buildControls();
    updateReplayQuote();
    renderFreshness();
    renderPlanLines();
    if (typeof draw === 'function') draw();
    renderReplayPaperLines();
    if (!first) renderReplayBar();
  }
  function updateReplayQuote() {
    var bar = replayCursorBar();
    var prev = replay.fullBars[replay.session.cursor - 1];
    var q = $('quote');
    if (!q || !bar) return;
    var chg = prev ? (bar.c / prev.c - 1) * 100
      : (bar.c / bar.o - 1) * 100;
    q.innerHTML = '<span class="qt">' + esc(replay.ticker) +
      '</span><span class="qp">R$ ' + fmtP(bar.c) +
      '</span><span class="qc" style="color:' +
      (chg >= 0 ? '#16C784' : '#FF3B5C') + '">' +
      (chg >= 0 ? '+' : '') + fmtP(chg) +
      '%</span><span class="pp-quote-replay">replay</span>';
    var foot = $('status');
    if (foot) foot.innerHTML = '<b>REPLAY · ' + esc(replay.ticker) +
      ' · ' + tfLabel(replay.tf) + '</b> · dados históricos Yahoo · ' +
      'cursor em <b>' + fmtBarTime(bar.t, replay.tf) + '</b> · ' +
      'sem ordem real · Radar/Notícias/alertas reais pausados';
  }
  function replayProgress() {
    var s = replay.session, cfg = replay.cfg;
    var total = cfg.endIdx - cfg.startIdx + 1;
    var done = Math.max(0, s.cursor - cfg.startIdx + 1);
    return { done: done, total: total,
      pct: total ? done / total * 100 : 100 };
  }
  function setReplayPlaying(on) {
    if (!replay) return;
    replay.playing = !!on && replay.session.cursor < replay.cfg.endIdx;
    clearInterval(replay.timer);
    replay.timer = null;
    if (replay.playing) {
      replay.timer = setInterval(function () {
        stepReplay(1);
      }, Math.max(60, 1000 / replay.speed));
    }
    renderReplayBar();
  }
  function replayInfo(extra) {
    if (!replay) return null;
    var s = replay.session;
    var info = { ticker: replay.ticker, tf: replay.tf,
      cursor: s.cursor, startIdx: replay.cfg.startIdx,
      endIdx: replay.cfg.endIdx, exploratory: s.exploratory,
      playing: replay.playing, ended: replay.ended,
      visibleBars: replay.fullBars.slice(0, s.cursor + 1),
      actions: s.actions, journal: s.paper.journal,
      position: s.paper.position, pending: s.paper.pending };
    if (extra) for (var k in extra) info[k] = extra[k];
    return info;
  }
  function notifyReplaySignals(extra) {
    if (typeof FlowReplaySignals === 'undefined' ||
        !FlowReplaySignals.onCursor) return false;
    try {
      return !!FlowReplaySignals.onCursor(replayInfo(extra));
    } catch (e) { return false; }
  }
  function replaySignalDecision(sig, decision) {
    if (!replay || !sig) return;
    var s = replay.session;
    if (s.actions.some(function (a) {
      return a.kind === 'signal' && a.signal &&
        a.signal.id === sig.id;
    })) return; /* sem duplicar decisão */
    if (sig.knownIdx !== s.cursor) {
      replay.notice = 'Sinal de candle anterior não pode ser ' +
        'aceito retroativamente (seria olhar o futuro).';
      renderReplayBar();
      return;
    }
    if (replay.maxCursor != null && replay.maxCursor > s.cursor &&
        decision !== 'ignorado') {
      s.exploratory = true;
      replay.notice = 'Decisão após já ter visto candles à ' +
        'frente: sessão marcada exploratória.';
    }
    ReplayCore.placeAction(s, { kind: 'signal', decision: decision,
      signal: sig, qty: replay.qty,
      t: replayCursorBar() ? replayCursorBar().t : null });
    renderReplayBar();
    if (decision !== 'auto') notifyReplaySignals({});
  }
  function stepReplay(n, opts) {
    if (!replay) return;
    opts = opts || {};
    var s = replay.session, cfg = replay.cfg;
    var target = Math.max(cfg.startIdx - 1,
      Math.min(cfg.endIdx, s.cursor + n));
    if (target === s.cursor) {
      if (n > 0 && s.cursor >= cfg.endIdx) endReplay();
      return;
    }
    if (opts.seek && target > s.cursor && !s.exploratory) {
      s.exploratory = true;
      replay.notice = 'Sessão exploratória: você avançou pelo ' +
        'progresso/data, então o diário paper não vale como teste ' +
        'limpo (spoiler).';
    }
    var prevBar = replay.fullBars[s.cursor];
    var pauseAtSignal = false;
    if (target > s.cursor) {
      var events = [];
      for (var i = s.cursor + 1; i <= target; i++) {
        events = events.concat(
          ReplayCore.revealBar(s.paper, replay.fullBars[i], i));
        s.cursor = i;
        replay.maxCursor = Math.max(replay.maxCursor || 0, i);
        var gap = ReplayCore.gapNotice(replay.tf,
          replay.fullBars[i - 1], replay.fullBars[i]);
        if (gap) replay.notice = gap;
        /* v40: sinal novo conhecido neste candle pode pausar
           aqui — inclusive no +10 e no play */
        if (notifyReplaySignals({ direction: 1,
            seek: !!opts.seek }) && !opts.seek) {
          pauseAtSignal = true;
          replay.notice = 'Pausado em sinal novo conhecido neste ' +
            'candle. Aceite ou ignore no feed de sinais.';
          break;
        }
      }
      if (events.length && !pauseAtSignal)
        replay.notice = events[events.length - 1];
    } else {
      ReplayCore.rebuild(s, replay.fullBars, target);
    }
    replay.ended = s.cursor >= cfg.endIdx;
    if (pauseAtSignal && replay.playing) setReplayPlaying(false);
    if (replay.ended && replay.playing) setReplayPlaying(false);
    applyReplayCursor();
    notifyReplaySignals({ direction: n > 0 ? 1 : -1,
      seek: !!opts.seek });
    if (replay.ended) showReplaySummary();
  }
  function endReplay() {
    if (!replay) return;
    setReplayPlaying(false);
    replay.ended = true;
    renderReplayBar();
    showReplaySummary();
  }
  function showReplaySummary() {
    var sum = ReplayCore.summary(replay.session, replay.fullBars);
    replay.notice = 'Fim dos dados do replay. Paper: patrimônio R$ ' +
      fmtP(sum.equity) + ' (' + (sum.returnPct >= 0 ? '+' : '') +
      fmtP(sum.returnPct) + '%), realizado R$ ' + fmtP(sum.realized) +
      ', ' + sum.trades + ' fechamento(s)' +
      (sum.winRate != null
        ? ', acerto ' + Math.round(sum.winRate * 100) + '%' : '') +
      (sum.exploratory ? ' · sessão exploratória' : ' · teste limpo') +
      '.';
    renderReplayBar();
  }
  function restartReplay() {
    if (!replay) return;
    setReplayPlaying(false);
    replay.session = ReplayCore.createSession(replay.cfg);
    replay.plan = null;
    replay.ended = false;
    replay.notice = 'Sessão reiniciada: paper zerado, mesma ' +
      'configuração.';
    replay.maxCursor = replay.cfg.startIdx - 1;
    applyReplayCursor();
    notifyReplaySignals({});
  }
  function exitReplay() {
    if (!replay) return;
    var pos = replay.session.paper.position;
    var pending = replay.session.paper.pending.length;
    if ((pos || pending) && !replay.confirmExit) {
      replay.confirmExit = true;
      replay.notice = 'Há ' + (pos ? 'posição paper aberta' : '') +
        (pos && pending ? ' e ' : '') +
        (pending ? pending + ' ordem(ns) pendente(s)' : '') +
        ' no replay. Toque em Sair de novo para encerrar a sessão ' +
        '(o paper do replay é descartado; posição real não é tocada).';
      renderReplayBar();
      return;
    }
    setReplayPlaying(false);
    if (typeof FlowReplaySignals !== 'undefined')
      FlowReplaySignals.onCursor(null);
    var snap = replay.snap;
    var created = replay.createdDrawings || [];
    replay = null;
    body.classList.remove('pp-replaying');
    replayBar.hidden = true;
    replaySeal.hidden = true;
    replayPaperLayer.innerHTML = '';
    /* restaura snapshot pré-replay */
    state.ticker = snap.ticker;
    state.tf = snap.tf;
    state.bars = snap.bars;
    state.view = snap.view;
    state.priceScale = snap.priceScale;
    state.compare = snap.compare;
    state.indInstances = snap.indInstances;
    var merged = snap.drawings.slice();
    created.forEach(function (d) {
      if (!merged.some(function (o) {
        return JSON.stringify(o) === JSON.stringify(d);
      })) merged.push(d);
    });
    state.drawings = merged;
    document.querySelectorAll('#tfs button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tf === snap.tf);
    });
    if (typeof saveDrawings === 'function') saveDrawings();
    if (typeof computeIndicators === 'function') computeIndicators();
    if (typeof computeStrategies === 'function') computeStrategies();
    if (typeof refreshPatternScan === 'function') refreshPatternScan();
    if (typeof buildControls === 'function') buildControls();
    if (typeof renderCompareTag === 'function') renderCompareTag();
    if (typeof updateStatus === 'function') updateStatus();
    if (typeof draw === 'function') draw();
    onDataUpdate();
    toast('Replay encerrado. Tela restaurada como estava antes' +
      (created.length
        ? ' (desenho criado no replay foi mantido neste aparelho).'
        : '.'));
  }
  function switchReplayTf(tf) {
    if (!replay || tf === replay.tf) return;
    var instant = ReplayCore.cursorInstant(replay.tf, replay.fullBars,
      replay.session.cursor);
    var bars;
    if (tf === '1wk') {
      var daily = fullSeries(replay.ticker, '1d');
      bars = ReplayCore.weeklyUntil(daily, instant)
        .concat(ReplayCore.weeklyUntil(daily, Infinity)
          .slice(ReplayCore.weeklyUntil(daily, instant).length));
      /* série completa p/ continuar revelando: semanal do diário todo */
      bars = ReplayCore.weeklyUntil(daily, Infinity);
    } else {
      bars = fullSeries(replay.ticker, tf);
    }
    if (!bars.length) {
      replay.notice = 'Sem candles de ' + replay.ticker + ' em ' +
        tfLabel(tf) + ' neste aparelho — replay continua em ' +
        tfLabel(replay.tf) + '.';
      renderReplayBar();
      return;
    }
    var cursor = ReplayCore.indexAtInstant(tf, bars, instant);
    if (cursor < 0) {
      replay.notice = 'O instante do cursor é anterior ao histórico ' +
        'de ' + tfLabel(tf) + ' disponível (' +
        fmtBarTime(bars[0].t, tf) + '). Replay continua em ' +
        tfLabel(replay.tf) + '.';
      renderReplayBar();
      return;
    }
    /* ações paper são por índice do TF antigo: sessão paper recomeça
       no novo TF a partir do mesmo instante (declarado) */
    var hadPaper = replay.session.actions.length > 0;
    replay.tf = tf;
    state.tf = tf;
    document.querySelectorAll('#tfs button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tf === tf);
    });
    replay.fullBars = bars;
    replay.cfg = { ticker: replay.ticker, tf: tf,
      startIdx: Math.min(cursor + 1, bars.length - 1),
      endIdx: bars.length - 1, context: replay.cfg.context,
      capital: replay.cfg.capital, costPct: replay.cfg.costPct };
    replay.session = ReplayCore.createSession(replay.cfg);
    replay.session.cursor = cursor;
    replay.plan = null;
    replay.ended = cursor >= bars.length - 1;
    replay.notice = 'TF trocado para ' + tfLabel(tf) +
      ' mantendo o instante-cursor (' +
      fmtBarTime(bars[cursor].t, tf) + '), sem candle parcial com ' +
      'futuro.' + (hadPaper
        ? ' O paper recomeçou neste TF (ações eram por candle do TF ' +
          'anterior).' : '');
    replay.maxCursor = cursor;
    applyReplayCursor();
    notifyReplaySignals({});
  }

  /* paper do replay: ordens e plano com linhas arrastáveis */
  function replayPlaceOrder(side, type) {
    if (!replay || replay.ended) return;
    var qty = Math.max(1, parseInt(replay.qty, 10) || 100);
    var plan = replay.plan;
    var action = { kind: 'order', type: type, side: side, qty: qty,
      t: replayCursorBar() ? replayCursorBar().t : null,
      limit: type === 'limit' && plan ? plan.entry : null,
      stop: plan ? plan.stop : null,
      target: plan ? plan.target : null,
      note: type === 'limit' ? 'plano do replay' : '' };
    if (type === 'limit' && !plan) {
      replay.notice = 'Monte o plano (entrada/stop/alvo) antes da ' +
        'ordem limite.';
      renderReplayBar();
      return;
    }
    ReplayCore.placeAction(replay.session, action);
    replay.confirmExit = false;
    replay.notice = (side > 0 ? 'Compra' : 'Venda') + ' paper de ' +
      qty + (type === 'limit'
        ? ' limite a R$ ' + fmtP(action.limit) +
          ' aguardando toque.'
        : ' a mercado: executa na abertura do próximo candle ' +
          'revelado.');
    renderReplayBar();
    renderReplayPaperLines();
  }
  function replayZero() {
    if (!replay) return;
    var pos = replay.session.paper.position;
    if (!pos) {
      replay.notice = 'Sem posição paper aberta para zerar.';
      renderReplayBar();
      return;
    }
    ReplayCore.placeAction(replay.session, { kind: 'order',
      type: 'market', side: -pos.side, qty: pos.qty,
      t: replayCursorBar() ? replayCursorBar().t : null,
      note: 'zerar posição paper' });
    replay.notice = 'Zeragem paper a mercado: executa na abertura ' +
      'do próximo candle revelado.';
    renderReplayBar();
  }
  function openReplayPlanForm() {
    if (!replay) return;
    var cur = replayCursorBar() ? replayCursorBar().c : null;
    if (!cur) return;
    var pos = replay.session.paper.position;
    var plan = replay.plan || (pos
      ? { side: pos.side > 0 ? 'compra' : 'venda', entry: pos.avg,
          stop: pos.stop || Math.round(cur * 0.97 * 100) / 100,
          target: pos.target || Math.round(cur * 1.06 * 100) / 100 }
      : { side: 'compra', entry: Math.round(cur * 100) / 100,
          stop: Math.round(cur * 0.97 * 100) / 100,
          target: Math.round(cur * 1.06 * 100) / 100 });
    replay.plan = plan;
    renderReplayPaperLines();
    openSheet('Plano do replay — ' + replay.ticker,
      '<form id="ppReplayPlanForm" novalidate>' +
      '<div class="pp-seg" role="group" aria-label="Lado">' +
      '<button type="button" data-rp-side="compra">Compra</button>' +
      '<button type="button" data-rp-side="venda">Venda</button></div>' +
      ['entry|Entrada limite', 'stop|Stop', 'target|Alvo']
        .map(function (f) {
          var p = f.split('|');
          return '<label class="pp-field"><span>' + p[1] +
            ' (R$)</span><input data-rp-plan="' + p[0] +
            '" inputmode="decimal" value="' + fmtP(plan[p[0]]) +
            '"></label>';
        }).join('') +
      '<div class="pp-plan-metrics" id="ppReplayPlanMetrics"></div>' +
      '<p class="pp-note pp-paper-warn">Paper do replay — nenhuma ' +
      'ordem real. Limite executa ao tocar; stop e alvo no mesmo ' +
      'candle = stop primeiro. Arraste as linhas no gráfico.</p>' +
      '<div class="pp-actions">' +
      '<button type="submit" class="pp-primary">Aplicar plano</button>' +
      '<button type="button" id="ppReplayPlanLimit">' +
      'Enviar limite paper</button></div></form>');
    var sync = function () {
      sheet.querySelectorAll('[data-rp-side]').forEach(function (b) {
        b.classList.toggle('on', b.dataset.rpSide === plan.side);
      });
      sheet.querySelectorAll('[data-rp-plan]').forEach(function (i) {
        if (document.activeElement !== i)
          i.value = fmtP(plan[i.dataset.rpPlan]);
      });
      var m = planMetrics({ side: plan.side, entry: plan.entry,
        stop: plan.stop, target: plan.target, qty: replay.qty });
      $('ppReplayPlanMetrics').innerHTML = !m
        ? 'Preencha entrada, stop e alvo.'
        : !m.valid
          ? '⚠ Ordem dos preços não fecha para ' + plan.side + '.'
          : 'Risco <b>R$ ' + fmtP(m.riskBRL) + '</b> · alvo <b>' +
            m.r.toFixed(2).replace('.', ',') + 'R</b> · ganho ' +
            'potencial R$ ' + fmtP(m.rewardBRL) + ' (' + replay.qty +
            ' papéis)';
    };
    sheet.querySelectorAll('[data-rp-side]').forEach(function (b) {
      b.onclick = function () {
        plan.side = b.dataset.rpSide;
        if (plan.side === 'venda' && plan.stop < plan.entry) {
          var s = plan.stop; plan.stop = plan.target; plan.target = s;
        }
        if (plan.side === 'compra' && plan.stop > plan.entry) {
          var s2 = plan.stop; plan.stop = plan.target; plan.target = s2;
        }
        renderReplayPaperLines(); sync();
      };
    });
    sheet.querySelectorAll('[data-rp-plan]').forEach(function (i) {
      i.addEventListener('input', function () {
        var v = parseFloat(String(i.value).replace(/\./g, '')
          .replace(',', '.'));
        if (isFinite(v) && v > 0) {
          plan[i.dataset.rpPlan] = Math.round(v * 100) / 100;
          renderReplayPaperLines(); sync();
        }
      });
    });
    replay.syncPlanForm = sync;
    sync();
    $('ppReplayPlanForm').onsubmit = function (e) {
      e.preventDefault();
      ReplayCore.placeAction(replay.session, { kind: 'levels',
        stop: plan.stop, target: plan.target,
        t: replayCursorBar() ? replayCursorBar().t : null });
      closeSheet();
      replay.notice = 'Plano aplicado: stop R$ ' + fmtP(plan.stop) +
        ', alvo R$ ' + fmtP(plan.target) + ' (paper do replay).';
      renderReplayBar();
      renderReplayPaperLines();
    };
    $('ppReplayPlanLimit').onclick = function () {
      ReplayCore.placeAction(replay.session, { kind: 'levels',
        stop: plan.stop, target: plan.target,
        t: replayCursorBar() ? replayCursorBar().t : null });
      closeSheet();
      replayPlaceOrder(plan.side === 'venda' ? -1 : 1, 'limit');
    };
  }
  function renderReplayPaperLines() {
    if (!replay || typeof geom === 'undefined' || !geom) {
      replayPaperLayer.innerHTML = '';
      return;
    }
    var pos = replay.session.paper.position;
    var plan = replay.plan;
    var lines = [];
    if (pos) {
      lines.push(['entry', 'Paper ' + (pos.side > 0 ? 'comprado ' :
        'vendido ') + pos.qty + ' · médio', pos.avg, '#38BDF8']);
      if (pos.stop) lines.push(['stop', 'Stop paper', pos.stop,
        '#FF3B5C']);
      if (pos.target) lines.push(['target', 'Alvo paper', pos.target,
        '#16C784']);
    } else if (plan) {
      lines.push(['entry', 'Entrada limite', plan.entry, '#38BDF8']);
      lines.push(['stop', 'Stop', plan.stop, '#FF3B5C']);
      lines.push(['target', 'Alvo', plan.target, '#16C784']);
    }
    replayPaperLayer.innerHTML = lines.map(function (cfg, i) {
      var yRaw = geom.Y(cfg[2]);
      var y = Math.max(22, Math.min(geom.priceH - 22, yRaw));
      var off = yRaw < 22 ? '↑ ' : yRaw > geom.priceH - 22 ? '↓ ' : '';
      return '<div class="pp-plan-line" style="top:' + Math.round(y) +
        'px;--pp-c:' + cfg[3] + '">' +
        '<span class="pp-plan-tag">' + off + cfg[1] + ' R$ ' +
        fmtP(cfg[2]) + '</span>' +
        (plan && !pos || cfg[0] !== 'entry'
          ? '<button type="button" class="pp-plan-handle" style="right:' +
            (2 + i * 48) + 'px" data-rp-handle="' + cfg[0] +
            '" aria-label="Arrastar ' + cfg[1] +
            '" title="Arraste para ajustar">⠿</button>' : '') +
        '</div>';
    }).join('');
    replayPaperLayer.querySelectorAll('[data-rp-handle]')
      .forEach(function (h) {
        h.addEventListener('pointerdown', function (e) {
          e.preventDefault(); e.stopPropagation();
          var key = h.dataset.rpHandle;
          var move = function (ev) {
            var r = wrap.getBoundingClientRect();
            var price = geom.priceAt(ev.clientY - r.top);
            if (!(price > 0)) return;
            price = Math.round(price * 100) / 100;
            if (!replay.plan) {
              var p = replay.session.paper.position;
              replay.plan = { side: p && p.side < 0 ? 'venda' : 'compra',
                entry: p ? p.avg : price,
                stop: p && p.stop ? p.stop : price,
                target: p && p.target ? p.target : price };
            }
            replay.plan[key] = price;
            renderReplayPaperLines();
            if (replay.syncPlanForm) replay.syncPlanForm();
          };
          var up = function () {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            if (replay.plan) {
              ReplayCore.placeAction(replay.session, {
                kind: 'levels', stop: replay.plan.stop,
                target: replay.plan.target,
                t: replayCursorBar() ? replayCursorBar().t : null });
              replay.notice = 'Stop/alvo do paper ajustados: stop R$ ' +
                fmtP(replay.plan.stop) + ', alvo R$ ' +
                fmtP(replay.plan.target) + '.';
              renderReplayBar();
            }
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
        });
      });
  }
  function openReplayJournal() {
    if (!replay) return;
    var sum = ReplayCore.summary(replay.session, replay.fullBars);
    var rows = replay.session.paper.journal.slice().reverse()
      .map(function (j) {
        return '<div class="pp-alert-row"><div class="pp-alert-main">' +
          '<b>' + esc(j.kind) + '</b>' +
          (j.side ? ' ' + esc(j.side) + ' ' + (j.qty || '') : '') +
          (j.price != null ? ' a R$ ' + fmtP(j.price) : '') +
          '<span class="pp-alert-state">' +
          (j.t ? fmtBarTime(j.t, replay.tf) + ' · ' : '') +
          esc(j.rule || '') +
          (j.cost ? ' · custo R$ ' + fmtP(j.cost) : '') +
          (j.realized ? ' · resultado R$ ' + fmtP(j.realized) : '') +
          '</span>' +
          (j.note ? '<span class="pp-alert-note">' + esc(j.note) +
            '</span>' : '') + '</div></div>';
      }).join('');
    openSheet('Diário paper do replay',
      '<p class="pp-note">Conta paper separada · capital inicial R$ ' +
      fmtP(replay.cfg.capital) + ' · custo ' +
      String(replay.cfg.costPct).replace('.', ',') +
      '% por lado · fonte Yahoo (histórico real) · ' +
      (sum.exploratory
        ? '<b>sessão exploratória — não vale como teste limpo</b>'
        : 'teste limpo (sem seek para frente)') + '.</p>' +
      '<div class="pp-plan-metrics">Patrimônio <b>R$ ' +
      fmtP(sum.equity) + '</b> (' + (sum.returnPct >= 0 ? '+' : '') +
      fmtP(sum.returnPct) + '%) · realizado R$ ' + fmtP(sum.realized) +
      ' · aberto R$ ' + fmtP(sum.open) + ' · caixa R$ ' +
      fmtP(sum.cash) + ' · ' + sum.trades + ' fechamento(s)' +
      (sum.winRate != null ? ' · acerto ' +
        Math.round(sum.winRate * 100) + '%' : '') + '</div>' +
      (rows || '<p class="pp-empty">Nenhuma ordem ainda nesta ' +
        'sessão.</p>'));
  }
  function renderReplayBar() {
    if (!replay) { replayBar.hidden = true; replaySeal.hidden = true;
      return; }
    var s = replay.session, prog = replayProgress();
    var bar = replayCursorBar();
    var sum = ReplayCore.summary(s, replay.fullBars);
    var pos = s.paper.position;
    replaySeal.hidden = false;
    replaySeal.innerHTML = '⏪ REPLAY · dados históricos · sem ordem ' +
      'real' + (s.exploratory ? ' · <b>exploratória</b>' : '');
    replayBar.hidden = false;
    replayBar.innerHTML =
      '<div class="pp-rp-row pp-rp-main">' +
      '<span class="pp-rp-clock" title="Relógio simulado: candle do ' +
      'cursor">⏪ ' + (bar ? fmtBarTime(bar.t, replay.tf) : '—') +
      '</span>' +
      '<span class="pp-rp-prog">' + prog.done + ' de ' + prog.total +
      ' candles</span>' +
      '<button type="button" data-rp="back10" aria-label="Voltar 10 ' +
      'candles" title="Voltar 10 candles (Shift+←)">−10</button>' +
      '<button type="button" data-rp="back1" aria-label="Voltar 1 ' +
      'candle" title="Voltar 1 candle (←)">⏮</button>' +
      '<button type="button" data-rp="play" class="pp-rp-play" ' +
      'aria-label="' + (replay.playing ? 'Pausar' : 'Reproduzir') +
      '" title="Play/pause (Espaço)">' +
      (replay.playing ? '❚❚' : '▶') + '</button>' +
      '<button type="button" data-rp="fwd1" aria-label="Avançar 1 ' +
      'candle" title="Avançar 1 candle (→)">⏭</button>' +
      '<button type="button" data-rp="fwd10" aria-label="Avançar 10 ' +
      'candles" title="Avançar 10 candles (Shift+→)">+10</button>' +
      '<select data-rp="speed" aria-label="Velocidade em candles por ' +
      'segundo" title="Velocidade ([ e ])">' +
      [0.25, 0.5, 1, 2, 4, 8].map(function (v) {
        return '<option value="' + v + '"' +
          (v === replay.speed ? ' selected' : '') + '>' +
          String(v).replace('.', ',') + ' candle/s</option>';
      }).join('') + '</select>' +
      '<input type="range" data-rp="seek" min="0" max="' + prog.total +
      '" step="1" value="' + prog.done + '" aria-label="Progresso do ' +
      'replay (avançar por aqui marca sessão exploratória)">' +
      '<input type="date" data-rp="date" aria-label="Ir para data ' +
      '(avançar marca sessão exploratória)" title="Ir para data">' +
      '<button type="button" data-rp="restart" title="Reiniciar ' +
      'sessão (zera o paper, mantém a configuração)">↺ Reiniciar' +
      '</button>' +
      '<button type="button" data-rp="exit" class="pp-rp-exit" ' +
      'title="Sair do replay e restaurar a tela (Esc)">✕ Sair</button>' +
      '</div>' +
      '<div class="pp-rp-row pp-rp-paper">' +
      '<span class="pp-rp-acct" title="Conta paper separada do ' +
      'replay">Paper R$ ' + fmtP(sum.equity) + ' (' +
      (sum.returnPct >= 0 ? '+' : '') + fmtP(sum.returnPct) + '%)' +
      (pos ? ' · ' + (pos.side > 0 ? 'comprado ' : 'vendido ') +
        pos.qty + ' a R$ ' + fmtP(pos.avg) + ' · aberto R$ ' +
        fmtP(sum.open) : ' · sem posição') +
      (s.paper.pending.length
        ? ' · ' + s.paper.pending.length + ' pendente(s)' : '') +
      '</span>' +
      '<label class="pp-rp-qty">Qtd <input type="number" data-rp="qty" ' +
      'min="1" step="100" value="' + replay.qty +
      '" aria-label="Quantidade paper"></label>' +
      '<button type="button" data-rp="buy" class="pp-rp-buy">Comprar' +
      '</button>' +
      '<button type="button" data-rp="sell" class="pp-rp-sell">Vender' +
      '</button>' +
      '<button type="button" data-rp="plan">🎯 Plano</button>' +
      '<button type="button" data-rp="zero">Zerar</button>' +
      '<button type="button" data-rp="cancel">Cancelar ordens</button>' +
      '<button type="button" data-rp="journal">Diário</button>' +
      (s.exploratory
        ? '<span class="pp-rp-exploratory">exploratória</span>' : '') +
      '</div>' +
      (replay.notice
        ? '<div class="pp-rp-notice" role="status">' +
          esc(replay.notice) + '</div>' : '');
    var on = function (name, ev, fn) {
      var el = replayBar.querySelector('[data-rp="' + name + '"]');
      if (el) el.addEventListener(ev, fn);
    };
    on('play', 'click', function () {
      setReplayPlaying(!replay.playing);
    });
    on('back1', 'click', function () { stepReplay(-1); });
    on('back10', 'click', function () { stepReplay(-10); });
    on('fwd1', 'click', function () { stepReplay(1); });
    on('fwd10', 'click', function () { stepReplay(10); });
    on('speed', 'change', function (e) {
      replay.speed = parseFloat(e.target.value) || 1;
      ppSet('replay-velocidade', replay.speed);
      if (replay.playing) setReplayPlaying(true);
      else renderReplayBar();
    });
    on('seek', 'change', function (e) {
      var done = parseInt(e.target.value, 10) || 0;
      var target = replay.cfg.startIdx + done - 1;
      stepReplay(target - replay.session.cursor, { seek: true });
    });
    on('date', 'change', function (e) {
      if (!e.target.value) return;
      var ts = fromLocalInput(e.target.value + 'T10:00');
      var idx = ReplayCore.lastIndexAtOrBefore(replay.fullBars,
        ts + 86399);
      if (idx < replay.cfg.startIdx - 1) {
        replay.notice = 'Data anterior ao início da sessão (' +
          fmtBarTime(replay.fullBars[replay.cfg.startIdx].t,
            replay.tf) + ').';
        renderReplayBar();
        return;
      }
      idx = Math.min(idx, replay.cfg.endIdx);
      stepReplay(idx - replay.session.cursor, { seek: true });
    });
    on('restart', 'click', restartReplay);
    on('exit', 'click', exitReplay);
    on('qty', 'change', function (e) {
      replay.qty = Math.max(1, parseInt(e.target.value, 10) || 100);
      ppSet('replay-qty', replay.qty);
      renderReplayBar();
    });
    on('buy', 'click', function () { replayPlaceOrder(1, 'market'); });
    on('sell', 'click', function () { replayPlaceOrder(-1, 'market'); });
    on('plan', 'click', openReplayPlanForm);
    on('zero', 'click', replayZero);
    on('cancel', 'click', function () {
      ReplayCore.placeAction(replay.session, { kind: 'cancel',
        t: replayCursorBar() ? replayCursorBar().t : null });
      replay.notice = 'Ordens pendentes do replay canceladas.';
      renderReplayBar();
    });
    on('journal', 'click', openReplayJournal);
  }
  document.addEventListener('keydown', function (e) {
    if (!replay) return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA')
      return;
    if (!sheet.hidden) return;
    if (e.code === 'Space') {
      e.preventDefault();
      setReplayPlaying(!replay.playing);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault(); stepReplay(e.shiftKey ? 10 : 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault(); stepReplay(e.shiftKey ? -10 : -1);
    } else if (e.key === '[' || e.key === ']') {
      var speeds = [0.25, 0.5, 1, 2, 4, 8];
      var i = speeds.indexOf(replay.speed);
      i = Math.max(0, Math.min(speeds.length - 1,
        i + (e.key === ']' ? 1 : -1)));
      replay.speed = speeds[i];
      ppSet('replay-velocidade', replay.speed);
      if (replay.playing) setReplayPlaying(true);
      else renderReplayBar();
    } else if (e.key === 'Escape') {
      exitReplay();
    }
  });

  /* bloqueios anti-futuro durante o replay */
  if (typeof refreshLive === 'function') {
    var origRefreshLive = refreshLive;
    refreshLive = function (reason) {
      if (replay) return Promise.resolve();
      return origRefreshLive(reason);
    };
  }
  if (typeof applyTf === 'function') {
    var origApplyTf = applyTf;
    applyTf = function (tf) {
      if (replay) { switchReplayTf(tf); return; }
      return origApplyTf(tf);
    };
  }
  if (typeof drawPositionLines === 'function') {
    var origDrawPosLines = drawPositionLines;
    drawPositionLines = function () {
      if (replay) return; /* posição real fora do replay */
      return origDrawPosLines();
    };
  }
  if (typeof positionPriceLevels === 'function') {
    var origPosLevels = positionPriceLevels;
    positionPriceLevels = function () {
      return replay ? [] : origPosLevels();
    };
  }
  if (typeof saveDrawings === 'function') {
    var origSaveDrawings = saveDrawings;
    saveDrawings = function () {
      if (replay) return; /* não grava a lista filtrada por cima */
      return origSaveDrawings();
    };
  }
  if (typeof warrenBarsForTf === 'function') {
    var origWarrenBars = warrenBarsForTf;
    warrenBarsForTf = function (tf) {
      if (!replay) return origWarrenBars(tf);
      var instant = ReplayCore.cursorInstant(replay.tf,
        replay.fullBars, replay.session.cursor);
      if (tf === '1wk')
        return ReplayCore.weeklyUntil(fullSeries(replay.ticker, '1d'),
          instant);
      var bars = tf === replay.tf ? replay.fullBars
        : fullSeries(replay.ticker, tf);
      var idx = ReplayCore.indexAtInstant(tf, bars, instant);
      return idx < 0 ? [] : bars.slice(0, idx + 1);
    };
  }
  if (typeof fundLoad === 'function') {
    var origFundLoad = fundLoad;
    fundLoad = function (ticker, price) {
      if (replay) {
        return Promise.resolve({ ticker: ticker, rec: null, news: [],
          newsError: 'Fundamentos e manchetes pausados no replay ' +
            '(são informação do presente, vazaria o futuro).',
          sem: { cor: 'cinza', motivos: ['replay: fundamentos ' +
            'pausados para não vazar o futuro'] } });
      }
      return origFundLoad(ticker, price);
    };
  }
  /* trocar de papel no replay: confirmação clara, sem misturar */
  var origSelectForReplay = selectTicker;
  selectTicker = function (ticker, keepTf) {
    var t = String(ticker || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (replay && t && t !== replay.ticker) {
      if (!replay.confirmTicker || replay.confirmTicker !== t) {
        replay.confirmTicker = t;
        replay.notice = 'Trocar para ' + t + ' encerra o replay de ' +
          replay.ticker + ' (paper da sessão é descartado). Toque ' +
          'de novo em ' + t + ' para confirmar.';
        renderReplayBar();
        toast(replay.notice);
        return Promise.resolve();
      }
      exitReplay();
    }
    return origSelectForReplay(ticker, keepTf);
  };
  /* redraw mantém linhas do paper do replay e selo */
  if (typeof draw === 'function') {
    var origDrawReplay = draw;
    draw = function () {
      origDrawReplay();
      if (replay) renderReplayPaperLines();
    };
  }



  if (typeof checkArmedSignals === 'function') {
    var origCheckArmed = checkArmedSignals;
    checkArmedSignals = function () {
      if (replay) return; /* execução paper armada pausada no replay */
      return origCheckArmed();
    };
  }
  if (typeof updateStatus === 'function') {
    var origUpdateStatusReplay = updateStatus;
    updateStatus = function () {
      if (replay) { updateReplayQuote(); renderFreshness(); return; }
      return origUpdateStatusReplay();
    };
  }

  /* API para auditoria/teste (disparo rotulado como teste) */
  api.checkAlerts = checkAlerts;
  api.applyWorkspace = applyWorkspace;
  api.setLinked = setLinked;
  api.openAlertForm = openAlertForm;
  api.openAlertCentral = openAlertCentral;
  api.newPlan = newPlan;
  api.openReplayConfig = openReplayConfig;
  api.startReplay = startReplay;
  api.stepReplay = stepReplay;
  api.replayInfo = replayInfo;
  api.replaySignalDecision = replaySignalDecision;
  api.exitReplay = exitReplay;
  api.restartReplay = restartReplay;
  api.replayState = function () {
    if (!replay) return null;
    var prog = replayProgress();
    return { ticker: replay.ticker, tf: replay.tf,
      cursor: replay.session.cursor, startIdx: replay.cfg.startIdx,
      endIdx: replay.cfg.endIdx, done: prog.done, total: prog.total,
      playing: replay.playing, speed: replay.speed,
      exploratory: replay.session.exploratory, ended: replay.ended,
      barsVisible: state.bars.length,
      lastVisibleT: state.bars.length
        ? state.bars[state.bars.length - 1].t : null,
      cursorT: replayCursorBar() ? replayCursorBar().t : null,
      position: replay.session.paper.position,
      pending: replay.session.paper.pending.length,
      journal: replay.session.paper.journal.length,
      maxCursor: replay.maxCursor,
      summary: ReplayCore.summary(replay.session, replay.fullBars) };
  };
  api.state = function () {
    return { linked: linked, divergence: divergence,
      workspace: currentWs, alerts: alerts.length, plans: plans.length,
      ticker: chartTicker() };
  };

  /* início: aplica o workspace salvo (silencioso) depois do boot */
  renderLinkChip();
  renderAlertBtn();
  renderPlanList();
  renderFreshness();
  setTimeout(function () {
    /* abertura preserva o padrão do workspace por faixa: celular no
       gráfico, notebook com coluna recolhida, desktop com Radar.
       Workspace salvo pelo usuário continua restaurando o módulo. */
    var hasSaved = !!ppGet('workspaces', {})[deviceKey() + ':' + currentWs];
    applyWorkspace(currentWs, { skipSave: true, silent: true,
      initialModule: hasSaved ? undefined
        : (innerWidth >= 1600 ? 'radar' : null) });
    onDataUpdate();
  }, 900);
})(typeof window !== 'undefined' ? window
  : (typeof globalThis !== 'undefined' ? globalThis : this));
