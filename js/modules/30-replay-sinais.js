/* FlowGraph v40 — sinais válidos no replay.
   Pedido do usuário (25/12/2026): rodando o replay, os sinais das
   ferramentas têm que aparecer no candle em que seriam conhecidos
   no dia a dia, para simular situações e julgar se vale usar.
   Regra de ouro: tudo é calculado só com candles fechados até o
   cursor (known_time); multi-TF só com TF maior já fechado naquele
   instante. Aceitar um sinal abre paper DA SESSÃO na abertura do
   próximo candle revelado, com stop/alvo da ferramenta (ou o padrão
   declarado 1,5×ATR/2R quando a ferramenta não dá níveis); ignorar
   registra ignorado. Nada toca posição real, alertas reais nem o
   Paper MACD oficial. Radar/Notícias/fundamentos/posições reais/
   agressão importada B3 e ponte seguem pausados e declarados na
   tela — não dá para reconstruí-los sem futuro. */
(function (global) {
  'use strict';

  /* ---------- núcleo puro (testável em Node) ---------- */
  var SOURCES = [
    ['estrategias', 'Estratégias (coloração/execução)', true],
    ['padroes', 'Padrões', true],
    ['estrutura', 'Estrutura BOS/CHoCH', true],
    ['smartmoney', 'Smart Money (varredura/zonas)', true],
    ['warren', 'Warren IA (viés/plano)', true],
    ['alertas', 'Alertas do papel (simulados)', true],
    ['plano', 'Plano paper (toque na entrada)', true],
    ['papermacd', 'Paper MACD (1D, universo)', true],
    ['indicadores', 'Indicadores no gráfico', false],
    ['liquidez', 'Liquidez (varrida/rompida)', false],
    ['agressao', 'Agressão inferida', false],
    ['sm-niveis', 'Smart Money (níveis novos)', false]
  ];
  function atrAt(bars, i, period) {
    var p = period || 14;
    if (i < 1) return 0;
    var from = Math.max(1, i - p + 1), sum = 0, cnt = 0;
    for (var j = from; j <= i; j++) {
      var b = bars[j], prev = bars[j - 1];
      sum += Math.max(b.h - b.l, Math.abs(b.h - prev.c),
        Math.abs(b.l - prev.c));
      cnt++;
    }
    return cnt ? sum / cnt : 0;
  }
  function sigId(parts) {
    return parts.map(function (x) {
      return String(x == null ? '' : x).replace(/\|/g, '/');
    }).join('|');
  }
  /* stop/alvo padrão de simulação quando a ferramenta não dá níveis:
     declarado na tela, nunca fingido como regra da ferramenta. */
  function defaultLevels(side, price, atr) {
    if (!(atr > 0) || !(price > 0)) return { stop: null, target: null };
    var risk = 1.5 * atr;
    return { stop: price - side * risk,
      target: price + side * 2 * risk, padrao: true };
  }
  function mkSignal(o) {
    o.id = o.id || sigId([o.source, o.tool, o.knownIdx, o.side,
      o.price != null ? (+o.price).toFixed(2) : '']);
    return o;
  }

  /* Coleta sinais conhecidos nos índices [fromIdx..toIdx] usando SÓ
     bars[0..toIdx] (série visível truncada no cursor). env traz os
     motores e o estado das ferramentas; nada aqui lê futuro porque
     a série entregue já termina no cursor. */
  function collectRange(env, fromIdx, toIdx) {
    var bars = env.bars, out = [];
    if (!bars || toIdx < fromIdx || toIdx < 0) return out;
    toIdx = Math.min(toIdx, bars.length - 1);
    var on = function (src) { return env.sources[src] !== false; };
    var i, b, atr;

    /* --- estratégias visíveis/armadas: sinal direto da regra --- */
    if (on('estrategias') && env.strategies && env.buildContext) {
      var ctx = null;
      try { ctx = env.buildContext(bars); } catch (e) {}
      if (ctx) env.strategies.forEach(function (inst) {
        if (!inst.def || typeof inst.def.signal !== 'function') return;
        if (inst.def.timeframes &&
            inst.def.timeframes.indexOf(env.tf) < 0) return;
        for (i = Math.max(0, fromIdx); i <= toIdx; i++) {
          var s = null;
          try { s = inst.def.signal(ctx, i, inst.params || {}); }
          catch (e) { s = null; }
          if (!s || !s.side) continue;
          b = bars[i]; atr = ctx.atr && ctx.atr[i] ? ctx.atr[i]
            : atrAt(bars, i);
          var stop = s.stop != null ? s.stop
            : (s.stopAtr && atr
              ? b.c - s.side * s.stopAtr * atr : null);
          var risk = stop != null ? Math.abs(b.c - stop) : null;
          var target = s.targetPrice != null ? s.targetPrice
            : (s.targetR && risk ? b.c + s.side * s.targetR * risk
              : null);
          out.push(mkSignal({ source: 'estrategias',
            tool: inst.def.name, uid: inst.uid,
            mode: inst.mode, armed: !!inst.armed,
            side: s.side, knownIdx: i, price: b.c,
            stop: stop, target: target,
            stopAtr: s.stop != null ? null : (s.stopAtr || null),
            targetR: s.targetR || null, maxBars: s.maxBars || 30,
            atr: atr, note: s.note || '',
            rule: 'Sinal da estratégia no fecho do candle' +
              (s.note ? ' (' + s.note + ')' : '') +
              '; entrada na abertura seguinte, como no dia a dia.' }));
        }
      });
    }

    /* --- indicadores visíveis: cruzamentos declarados --- */
    if (on('indicadores') && env.indicators) {
      env.indicators.forEach(function (ind) {
        var lines = ind.lines || [];
        if (!lines.length || !lines[0].arr) return;
        var osc = { rsi: [30, 70], mfi: [20, 80], cci: [-100, 100],
          williams: [-80, -20] }[ind.type];
        for (i = Math.max(1, fromIdx); i <= toIdx; i++) {
          b = bars[i]; atr = atrAt(bars, i);
          var side = 0, rule = '';
          var a0 = lines[0].arr[i - 1], a1 = lines[0].arr[i];
          if (a0 == null || a1 == null) continue;
          if ((ind.type === 'macd' || ind.type === 'stoch' ||
               ind.type === 'adx') && lines[1] && lines[1].arr) {
            var b0 = lines[1].arr[i - 1], b1 = lines[1].arr[i];
            if (b0 == null || b1 == null) continue;
            if (a1 > b1 && a0 <= b0) { side = 1; }
            else if (a1 < b1 && a0 >= b0) { side = -1; }
            if (side) rule = lines[0].label + ' cruzou ' +
              lines[1].label + (side > 0 ? ' para cima' : ' para baixo');
          } else if (osc) {
            if (a0 <= osc[0] && a1 > osc[0]) {
              side = 1; rule = lines[0].label + ' saiu da sobrevenda (' +
                osc[0] + ')'; }
            else if (a0 >= osc[1] && a1 < osc[1]) {
              side = -1; rule = lines[0].label +
                ' saiu da sobrecompra (' + osc[1] + ')'; }
          } else if (ind.overlay) {
            var p0 = bars[i - 1].c;
            if (p0 <= a0 && b.c > a1) {
              side = 1; rule = 'Fecho cruzou ' + lines[0].label +
                ' para cima'; }
            else if (p0 >= a0 && b.c < a1) {
              side = -1; rule = 'Fecho cruzou ' + lines[0].label +
                ' para baixo'; }
          }
          if (!side) continue;
          var lv = defaultLevels(side, b.c, atr);
          out.push(mkSignal({ source: 'indicadores', tool: ind.label,
            side: side, knownIdx: i, price: b.c, stop: lv.stop,
            target: lv.target, padrao: true, atr: atr,
            maxBars: 30, rule: rule +
              '. Indicador não dá stop/alvo: simulação usa o padrão ' +
              'declarado 1,5×ATR/2R.' }));
        }
      });
    }

    /* --- padrões: rompimento/invalidação no fecho do cursor --- */
    if (on('padroes') && env.detectPatterns) {
      for (i = Math.max(1, fromIdx); i <= toIdx; i++) {
        var scan = null;
        try { scan = env.detectPatterns(bars.slice(0, i + 1)); }
        catch (e) {}
        if (!scan || !scan.patterns) continue;
        b = bars[i]; atr = atrAt(bars, i);
        scan.patterns.forEach(function (p) {
          if (!p.projection || p.status !== 'rompido') return;
          var dir = p.projection.dir || 0;
          if (!dir) return;
          var trig = p.projection.trigger;
          var prev = bars[i - 1].c;
          var crossed = dir > 0
            ? (prev <= trig && b.c > trig)
            : (prev >= trig && b.c < trig);
          if (!crossed) return;
          out.push(mkSignal({
            id: sigId(['padroes', p.type, p.startIdx, p.endIdx, i]),
            source: 'padroes', tool: 'Padrão: ' + p.name,
            side: dir, knownIdx: i, price: b.c,
            stop: p.projection.invalidation,
            target: p.projection.target,
            maxBars: p.projection.horizon || 30, atr: atr,
            rule: 'Fecho rompeu o gatilho do padrão em ' +
              trig.toFixed(2).replace('.', ',') +
              '; alvo geométrico e invalidação do próprio padrão ' +
              '(projeção, não garantia).' }));
        });
      }
    }

    /* --- estrutura BOS/CHoCH (sensibilidade da ferramenta) --- */
    if (on('estrutura') && env.structure) {
      for (i = Math.max(0, fromIdx); i <= toIdx; i++) {
        var r = null;
        try {
          r = env.structure.compute(bars.slice(0, i + 1),
            { sensitivity: env.structureSensitivity || 'interna',
              cap: 50 });
        } catch (e) {}
        if (!r || !r.events) continue;
        r.events.forEach(function (ev) {
          if (ev.breakIdx !== i) return;
          b = bars[i]; atr = atrAt(bars, i);
          var lv = defaultLevels(ev.dir, b.c, atr);
          out.push(mkSignal({
            id: sigId(['estrutura', ev.type, ev.pivotIdx, i]),
            source: 'estrutura',
            tool: 'Estrutura ' + ev.type, side: ev.dir,
            knownIdx: i, price: b.c, stop: lv.stop,
            target: lv.target, padrao: true, atr: atr, maxBars: 30,
            rule: ev.type + ': fecho além do pivô em ' +
              ev.level.toFixed(2).replace('.', ',') +
              '. Stop/alvo da simulação: padrão 1,5×ATR/2R.' }));
        });
      }
    }

    /* --- liquidez: nível confirmado varrido ou rompido --- */
    if (on('liquidez') && env.liquidity) {
      var pivs = env.liquidity.pivots(bars, 3, 0) || [];
      pivs.forEach(function (pv) {
        var known = pv.idx + 3;
        for (i = Math.max(fromIdx, known + 1); i <= toIdx; i++) {
          b = bars[i];
          var high = pv.side === 'compra';
          var beyond = high ? b.h > pv.price : b.l < pv.price;
          if (!beyond) continue;
          var closedBeyond = high ? b.c > pv.price : b.c < pv.price;
          atr = atrAt(bars, i);
          var side = closedBeyond ? (high ? 1 : -1)
            : (high ? -1 : 1);
          var lv = defaultLevels(side, b.c, atr);
          out.push(mkSignal({
            id: sigId(['liquidez', pv.side, pv.idx, i]),
            source: 'liquidez',
            tool: 'Liquidez ' + (closedBeyond ? 'rompida' : 'varrida'),
            side: side, knownIdx: i, price: b.c,
            stop: lv.stop, target: lv.target, padrao: true,
            atr: atr, maxBars: 30,
            rule: 'Nível de liquidez de ' + pv.side + ' em ' +
              pv.price.toFixed(2).replace('.', ',') + ' ' +
              (closedBeyond
                ? 'rompido no fecho.'
                : 'varrido pelo pavio com fecho de volta dentro.') +
              ' Stop/alvo da simulação: padrão 1,5×ATR/2R.' }));
          break; /* primeiro toque decide o evento do nível */
        }
      });
    }

    /* --- agressão inferida (importada/ponte pausadas) --- */
    if (on('agressao') && env.aggression) {
      var evs = [];
      try {
        evs = env.aggression.detect(bars, { window: 100000 }) || [];
      } catch (e) {}
      evs.forEach(function (ev) {
        if (ev.idx < fromIdx || ev.idx > toIdx) return;
        b = bars[ev.idx]; atr = ev.atr || atrAt(bars, ev.idx);
        var side = ev.side === 'compra' ? 1 : -1;
        var lv = defaultLevels(side, b.c, atr);
        out.push(mkSignal({
          id: sigId(['agressao', ev.kind, ev.idx]),
          source: 'agressao',
          tool: 'Agressão inferida' +
            (ev.kind === 'absorcao' ? ' (absorção)' : ''),
          side: side, knownIdx: ev.idx, price: b.c,
          stop: lv.stop, target: lv.target, padrao: true,
          atr: atr, maxBars: 30,
          rule: 'Volume relativo ' +
            (+ev.relVol).toFixed(1).replace('.', ',') +
            '× com deslocamento/rejeição no candle. Inferência ' +
            'OHLCV, não leitura real de agressão. Stop/alvo da ' +
            'simulação: padrão 1,5×ATR/2R.' }));
      });
    }

    /* --- Smart Money: marcas por knownIdx --- */
    if ((on('smartmoney') || on('sm-niveis')) && env.smartMoney) {
      var sm = null;
      try {
        sm = env.smartMoney.analyze(bars, env.smParams || {}, env.tf);
      } catch (e) {}
      if (sm && sm.marks) sm.marks.forEach(function (m) {
        if (m.knownIdx < fromIdx || m.knownIdx > toIdx) return;
        if (m.layer === 'premium' || !m.dir) return;
        var isLevel = m.layer === 'liquidez';
        if (isLevel && !on('sm-niveis')) return;
        if (!isLevel && !on('smartmoney')) return;
        b = bars[m.knownIdx]; atr = atrAt(bars, m.knownIdx);
        var stop = null, target = null, padrao = false;
        if (m.zone) {
          stop = m.dir > 0 ? m.zone.bottom : m.zone.top;
          var risk = Math.abs(b.c - stop);
          target = risk > 0 ? b.c + m.dir * 2 * risk : null;
          if (!(risk > 0) || (m.dir > 0 && stop >= b.c) ||
              (m.dir < 0 && stop <= b.c)) {
            var lv2 = defaultLevels(m.dir, b.c, atr);
            stop = lv2.stop; target = lv2.target; padrao = true;
          }
        } else if (m.layer === 'varredura' && m.extreme != null) {
          stop = m.extreme - m.dir * 0.1 * atr;
          var r2 = Math.abs(b.c - stop);
          target = r2 > 0 ? b.c + m.dir * 2 * r2 : null;
          if (!(r2 > 0) || (m.dir > 0 && stop >= b.c) ||
              (m.dir < 0 && stop <= b.c)) {
            var lv3 = defaultLevels(m.dir, b.c, atr);
            stop = lv3.stop; target = lv3.target; padrao = true;
          }
        } else {
          var lv4 = defaultLevels(m.dir, b.c, atr);
          stop = lv4.stop; target = lv4.target; padrao = true;
        }
        out.push(mkSignal({
          id: sigId(['sm', m.layer, m.type, m.idx, m.knownIdx,
            m.price != null ? (+m.price).toFixed(2)
              : (m.zone ? m.zone.bottom.toFixed(2) + '-' +
                  m.zone.top.toFixed(2) : '')]),
          source: isLevel ? 'sm-niveis' : 'smartmoney',
          tool: 'Smart Money: ' + m.type, side: m.dir,
          knownIdx: m.knownIdx, price: b.c, stop: stop,
          target: target, padrao: padrao, atr: atr, maxBars: 30,
          rule: m.rule + (padrao
            ? ' Stop/alvo da simulação: padrão 1,5×ATR/2R.' : '') }));
      });
    }

    /* --- Warren IA: viés novo com plano, ou gatilho cruzado --- */
    if (on('warren') && env.warrenAnalyze) {
      var prevBias = null;
      if (fromIdx > 0) {
        try {
          var pa = env.warrenAnalyze(bars.slice(0, fromIdx));
          prevBias = pa && pa.bias;
        } catch (e) {}
      }
      for (i = Math.max(0, fromIdx); i <= toIdx; i++) {
        var a = null;
        try { a = env.warrenAnalyze(bars.slice(0, i + 1)); }
        catch (e) {}
        if (!a || !a.ok) { prevBias = null; continue; }
        b = bars[i]; atr = atrAt(bars, i);
        var plan = a.plan && a.plan.dir ? a.plan : null;
        if (plan && a.bias !== prevBias &&
            (a.bias === 'comprador' || a.bias === 'vendedor')) {
          out.push(mkSignal({
            id: sigId(['warren', a.bias, i]),
            source: 'warren', tool: 'Warren IA: viés ' + a.bias,
            side: plan.dir, knownIdx: i, price: b.c,
            stop: plan.stop, target: plan.target,
            maxBars: plan.horizon || 20, atr: atr,
            rule: 'Viés do Warren virou ' + a.bias +
              ' (confiança ' + a.confidence + ') com plano paper: ' +
              'gatilho, stop e alvo 2R do próprio Warren. Sem ' +
              'fundamentos no replay (pausados).' }));
        }
        prevBias = a.bias;
      }
    }

    /* --- alertas do papel: disparo simulado no cursor --- */
    if (on('alertas') && env.alerts) {
      env.alerts.forEach(function (al) {
        if (al.ticker !== env.ticker || al.status !== 'ativo') return;
        for (i = Math.max(1, fromIdx); i <= toIdx; i++) {
          var prev = bars[i - 1].c, cur = bars[i].c;
          var hit = al.cond === 'abaixo'
            ? (prev > al.price && cur <= al.price)
            : (prev < al.price && cur >= al.price);
          if (!hit) continue;
          b = bars[i]; atr = atrAt(bars, i);
          var side = al.cond === 'abaixo' ? -1 : 1;
          var lv = defaultLevels(side, b.c, atr);
          out.push(mkSignal({
            id: sigId(['alerta', al.id, i]),
            source: 'alertas', tool: 'Alerta ' + al.ticker,
            side: side, knownIdx: i, price: b.c, stop: lv.stop,
            target: lv.target, padrao: true, atr: atr, maxBars: 30,
            rule: 'Alerta ' + (al.cond === 'abaixo' ? 'abaixo' :
              'acima') + ' de ' +
              (+al.price).toFixed(2).replace('.', ',') +
              ' dispararia neste fecho (simulado; alerta real ' +
              'não dispara no replay). Stop/alvo da simulação: ' +
              'padrão 1,5×ATR/2R.' }));
          break;
        }
      });
    }

    /* --- plano paper salvo: toque na entrada --- */
    if (on('plano') && env.plan && env.plan.ticker === env.ticker) {
      var pl = env.plan;
      for (i = Math.max(0, fromIdx); i <= toIdx; i++) {
        b = bars[i];
        if (b.l <= pl.entry && b.h >= pl.entry) {
          atr = atrAt(bars, i);
          out.push(mkSignal({
            id: sigId(['plano', pl.id || pl.ticker, i]),
            source: 'plano', tool: 'Plano paper: toque na entrada',
            side: pl.side === 'venda' ? -1 : 1, knownIdx: i,
            price: b.c, stop: pl.stop, target: pl.target,
            maxBars: 30, atr: atr,
            rule: 'Preço tocou a entrada do plano salvo em ' +
              (+pl.entry).toFixed(2).replace('.', ',') +
              '; stop/alvo são os do plano. Plano real não é ' +
              'alterado.' }));
          break;
        }
      }
    }

    /* --- Paper MACD: só 1D e papel do universo congelado --- */
    if (on('papermacd') && env.paperMacd && env.tf === '1d' &&
        env.paperMacd.RULE.universe.indexOf(env.ticker) >= 0) {
      var pm = env.paperMacd;
      var closes = bars.map(function (x) { return x.c; });
      var macd = pm._macd(closes, 12, 26, 9);
      var sweeps = [];
      try { sweeps = pm._sweepsBuy(bars) || []; } catch (e) {}
      var atrW = pm._atrWilder(bars, 14);
      for (i = Math.max(1, fromIdx); i <= toIdx; i++) {
        var cross = macd.line[i] != null && macd.signal[i] != null &&
          macd.line[i - 1] != null && macd.signal[i - 1] != null &&
          macd.line[i] > macd.signal[i] &&
          macd.line[i - 1] <= macd.signal[i - 1];
        if (!cross) continue;
        var sw = sweeps.some(function (s) {
          return s.knownIdx <= i &&
            s.knownIdx > i - pm.RULE.sweepWindow;
        });
        if (!sw) continue;
        b = bars[i]; atr = atrW[i] || atrAt(bars, i);
        var stopPm = b.c - pm.RULE.stopAtr * atr;
        out.push(mkSignal({
          id: sigId(['papermacd', env.ticker, i]),
          source: 'papermacd', tool: 'Paper MACD × varredura',
          side: 1, knownIdx: i, price: b.c, stop: stopPm,
          target: b.c + pm.RULE.targetR * (b.c - stopPm),
          stopAtr: pm.RULE.stopAtr, targetR: pm.RULE.targetR,
          maxBars: pm.RULE.maxBars, atr: atr,
          rule: 'Regra congelada do Paper MACD (hash ' +
            pm.RULE_HASH + '): cruzamento MACD 12/26/9 no fecho ' +
            'diário + varredura sell-side conhecida nos últimos ' +
            pm.RULE.sweepWindow + ' candles. Simulação da sessão; ' +
            'o Paper oficial não é tocado.' }));
      }
    }

    out.sort(function (x, y) {
      return x.knownIdx - y.knownIdx ||
        String(x.tool).localeCompare(String(y.tool));
    });
    return out;
  }

  var api = { SOURCES: SOURCES, collectRange: collectRange,
    atrAt: atrAt, defaultLevels: defaultLevels };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  global.ReplaySignalsCore = api;
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return;

  /* ---------- UI + integração com a sessão de replay ---------- */
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;',
        '"': '&quot;' }[c];
    });
  };
  var fmtP = function (v) {
    return v != null && isFinite(v)
      ? (+v).toFixed(2).replace('.', ',') : '—';
  };
  var prefs = { pause: true, sources: {}, open: true };
  try {
    var saved = JSON.parse(localStorage.getItem(
      'flowgraph:replay-sinais:prefs') || 'null');
    if (saved && typeof saved === 'object') {
      prefs.pause = saved.pause !== false;
      prefs.sources = saved.sources || {};
      prefs.open = saved.open !== false;
    }
  } catch (e) {}
  SOURCES.forEach(function (s) {
    if (prefs.sources[s[0]] == null) prefs.sources[s[0]] = s[2];
  });
  function savePrefs() {
    try {
      localStorage.setItem('flowgraph:replay-sinais:prefs',
        JSON.stringify(prefs));
    } catch (e) {}
  }

  var panel = document.createElement('section');
  panel.id = 'fgReplaySignals';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Sinais das ferramentas no replay');
  var replayBar = document.getElementById('ppReplayBar');
  if (replayBar && replayBar.parentNode)
    replayBar.parentNode.insertBefore(panel, replayBar.nextSibling);
  else document.body.appendChild(panel);

  var session = null; /* {key, signals:[], collectedTo, sig} */
  var lastInfo = null;
  var freshIds = {};

  function toolsSignature() {
    try {
      return JSON.stringify({
        strat: (state.stratInstances || []).map(function (x) {
          return [x.uid, x.stratId, x.mode, x.armed, x.visible,
            x.params];
        }),
        ind: (state.indInstances || []).map(function (x) {
          return [x.uid, x.type, x.visible, x.params];
        }),
        liq: state.liquidity, est: state.structure,
        agg: state.aggression,
        sm: state.smartMoney
          ? { on: state.smartMoney.on, layers: state.smartMoney.layers,
              params: state.smartMoney.params } : null,
        sources: prefs.sources
      });
    } catch (e) { return ''; }
  }
  function buildEnv(info) {
    var strategies = [];
    try {
      (state.stratInstances || []).forEach(function (inst) {
        if (!inst.visible && !inst.armed) return;
        var def = typeof stratDef === 'function'
          ? stratDef(inst.stratId) : null;
        if (def) strategies.push({ uid: inst.uid, def: def,
          params: inst.params, mode: inst.mode, armed: inst.armed });
      });
    } catch (e) {}
    var indicators = [];
    try {
      (state.indInstances || []).forEach(function (inst) {
        if (!inst.visible) return;
        var calc = typeof IND_CALC !== 'undefined'
          ? IND_CALC[inst.uid] : null;
        var type = typeof IND_TYPES !== 'undefined'
          ? IND_TYPES[inst.type] : null;
        if (!calc || !type) return;
        indicators.push({ type: inst.type,
          label: typeof indLabel === 'function'
            ? indLabel(inst) : type.name,
          overlay: !!type.overlay, lines: calc.lines || [] });
      });
    } catch (e) {}
    var alerts = [], plan = null;
    try {
      alerts = JSON.parse(localStorage.getItem('pp:alertas') || '[]');
      if (!Array.isArray(alerts)) alerts = [];
    } catch (e) {}
    try {
      var plans = JSON.parse(localStorage.getItem('pp:planos') || '[]');
      if (Array.isArray(plans))
        plan = plans.filter(function (p) {
          return p.ticker === info.ticker;
        })[0] || null;
    } catch (e) {}
    return {
      bars: info.visibleBars, ticker: info.ticker, tf: info.tf,
      sources: prefs.sources, strategies: strategies,
      buildContext: typeof LabEngine !== 'undefined'
        ? LabEngine.buildContext : null,
      indicators: indicators,
      detectPatterns: typeof detectPatterns === 'function'
        ? detectPatterns : null,
      structure: typeof StructureCore !== 'undefined'
        ? StructureCore : null,
      structureSensitivity: state.structure &&
        state.structure.sensitivity,
      liquidity: typeof LiquidityCore !== 'undefined'
        ? LiquidityCore : null,
      aggression: typeof AggressionCore !== 'undefined'
        ? AggressionCore : null,
      smartMoney: typeof SmartMoneyCore !== 'undefined'
        ? SmartMoneyCore : null,
      smParams: state.smartMoney && state.smartMoney.params,
      warrenAnalyze: typeof WarrenCore !== 'undefined'
        ? function (bars) {
            return WarrenCore.analyze(bars, { ticker: info.ticker,
              tf: info.tf,
              tfLabel: typeof tfLabelOf === 'function'
                ? tfLabelOf(info.tf) : info.tf });
          } : null,
      alerts: alerts, plan: plan,
      paperMacd: typeof PaperMacdCore !== 'undefined'
        ? PaperMacdCore : null
    };
  }
  function decisions(info) {
    var map = {};
    (info.actions || []).forEach(function (a) {
      if (a.kind === 'signal' && a.signal)
        map[a.signal.id] = a.decision;
    });
    return map;
  }
  function outcomes(info) {
    var map = {};
    (info.journal || []).forEach(function (j) {
      if (!j.signalId) return;
      map[j.signalId] = map[j.signalId] || {};
      if (j.kind === 'fill' && j.realizedR == null)
        map[j.signalId].entry = j;
      if (j.kind === 'fill' && j.realizedR != null)
        map[j.signalId].exit = j;
      if (j.kind === 'sinal-nao-executado')
        map[j.signalId].skipped = j;
    });
    return map;
  }
  function collect(info) {
    var key = info.ticker + '|' + info.tf + '|' + info.startIdx;
    var sig = toolsSignature();
    if (!session || session.key !== key || session.sig !== sig) {
      session = { key: key, sig: sig, signals: [],
        collectedTo: info.startIdx - 1 };
      freshIds = {};
    }
    if (info.cursor > session.collectedTo) {
      var env = buildEnv(info);
      var news = collectRange(env, session.collectedTo + 1,
        info.cursor);
      var seen = {};
      session.signals.forEach(function (s) { seen[s.id] = true; });
      news.forEach(function (s) {
        if (!seen[s.id]) session.signals.push(s);
      });
      session.collectedTo = info.cursor;
    }
    return session.signals.filter(function (s) {
      return s.knownIdx <= info.cursor &&
        s.knownIdx >= info.startIdx;
    });
  }
  function fmtTime(t, tf) {
    var d = new Date(t * 1000);
    var base = d.toLocaleDateString('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit',
      month: '2-digit', year: 'numeric' });
    if (tf === '1d' || tf === '1wk') return base;
    return base + ' ' + d.toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo', hour: '2-digit',
      minute: '2-digit' });
  }
  function render(info, signals) {
    var dec = decisions(info), out = outcomes(info);
    var fresh = signals.filter(function (s) {
      return s.knownIdx === info.cursor && !dec[s.id];
    });
    var totalR = 0, closed = 0, accepted = 0, ignored = 0;
    signals.forEach(function (s) {
      if (dec[s.id] === 'ignorado') ignored++;
      if (dec[s.id] === 'aceito' || dec[s.id] === 'auto') accepted++;
      var o = out[s.id];
      if (o && o.exit && o.exit.realizedR != null) {
        totalR += o.exit.realizedR; closed++;
      }
    });
    var rows = signals.slice().reverse().slice(0, 60).map(function (s) {
      var d = dec[s.id], o = out[s.id] || {};
      var isFresh = s.knownIdx === info.cursor && !d;
      var status, cls = '';
      if (o.exit) {
        status = 'fechado ' +
          (o.exit.realizedR >= 0 ? '+' : '') +
          o.exit.realizedR.toFixed(2).replace('.', ',') + 'R · ' +
          esc(o.exit.rule || '');
        cls = o.exit.realizedR >= 0 ? 'pos' : 'neg';
      } else if (o.entry) status = 'posição paper da sessão aberta';
      else if (o.skipped) status = 'não executado: ' +
        esc(o.skipped.rule || 'paper ocupado');
      else if (d === 'ignorado') status = 'ignorado';
      else if (d) status = 'aceito — entra na abertura do ' +
        'próximo candle';
      else if (isFresh) status = 'novo neste candle';
      else status = 'expirado (não decidido no candle)';
      return '<article class="fgrs-row' +
        (freshIds[s.id] ? ' fresh' : '') + '">' +
        '<div class="fgrs-main"><b>' + esc(s.tool) + '</b> ' +
        '<span class="fgrs-side ' + (s.side > 0 ? 'buy' : 'sell') +
        '">' + (s.side > 0 ? 'COMPRA' : 'VENDA') + '</span>' +
        (s.armed ? ' <span class="fgrs-armed">execução armada</span>'
          : '') +
        '<span class="fgrs-meta">' +
        fmtTime(info.visibleBars[s.knownIdx].t, info.tf) +
        ' · fecho R$ ' + fmtP(s.price) + ' · stop R$ ' +
        fmtP(s.stop) + ' · alvo R$ ' + fmtP(s.target) +
        (s.padrao ? ' (padrão 1,5×ATR/2R)' : '') + '</span>' +
        '<span class="fgrs-rule">' + esc(s.rule) + '</span>' +
        '<span class="fgrs-status ' + cls + '">' + status +
        '</span></div>' +
        (isFresh
          ? '<div class="fgrs-actions">' +
            '<button type="button" data-fgrs-accept="' + esc(s.id) +
            '">Aceitar e simular</button>' +
            '<button type="button" data-fgrs-ignore="' + esc(s.id) +
            '">Ignorar</button></div>' : '') +
        '</article>';
    }).join('');
    panel.innerHTML =
      '<div class="fgrs-head">' +
      '<button type="button" id="fgrsToggle" aria-expanded="' +
      prefs.open + '">🔔 Sinais no replay (' + signals.length +
      (fresh.length ? ' · ' + fresh.length + ' novo(s)' : '') +
      ')</button>' +
      '<label class="fgrs-pause"><input type="checkbox" ' +
      'id="fgrsPause"' + (prefs.pause ? ' checked' : '') +
      '> pausar ao surgir sinal</label>' +
      '<span class="fgrs-sum">' + accepted + ' aceito(s) · ' +
      ignored + ' ignorado(s) · ' + closed + ' fechado(s) · ' +
      (totalR >= 0 ? '+' : '') +
      totalR.toFixed(2).replace('.', ',') + 'R' +
      (info.exploratory ? ' · exploratória' : '') + '</span></div>' +
      (prefs.open
        ? '<details class="fgrs-valid"><summary>O que está válido ' +
          'neste replay — e o que está pausado</summary>' +
          '<p><b>Válidos no cursor</b> (só candles fechados até ' +
          'aqui, histórico completo anterior): indicadores, ' +
          'padrões com projeção, estratégias visíveis/armadas ' +
          '(coloração e execução), liquidez, Estrutura BOS/CHoCH, ' +
          'agressão inferida, Smart Money (todas as camadas; viés ' +
          'diário só de sessões anteriores), Warren IA (viés/' +
          'padrão/plano, multi-TF só com TF maior fechado), ' +
          'alertas do papel simulados, plano paper, desenhos com ' +
          'âncora até o cursor e Paper MACD quando 1D no universo. ' +
          'Estratégia de execução armada registra e simula igual ' +
          'ao dia a dia, na conta paper da sessão.</p>' +
          '<p><b>Pausados de propósito</b> (não dá para ' +
          'reconstruir sem futuro): Radar, Notícias, fundamentos/' +
          'eventos do Warren, posições reais, agressão importada ' +
          'da B3 e ponte Profit, alertas reais e o Paper MACD ' +
          'oficial. Aceitar sinal nunca envia ordem real.</p>' +
          '<div class="fgrs-sources">' +
          SOURCES.map(function (s) {
            return '<label><input type="checkbox" data-fgrs-src="' +
              s[0] + '"' + (prefs.sources[s[0]] ? ' checked' : '') +
              '> ' + esc(s[1]) + '</label>';
          }).join('') + '</div></details>' +
          '<div class="fgrs-list">' +
          (rows || '<p class="fgrs-empty">Nenhum sinal das fontes ' +
            'ligadas até este candle. Avance candle a candle ou ' +
            'ligue uma ferramenta (estratégia, Smart Money, ' +
            'estrutura…) — o sinal aparece no candle em que seria ' +
            'conhecido.</p>') + '</div>'
        : '');
    var toggle = panel.querySelector('#fgrsToggle');
    if (toggle) toggle.onclick = function () {
      prefs.open = !prefs.open; savePrefs();
      render(lastInfo, collect(lastInfo));
    };
    var pause = panel.querySelector('#fgrsPause');
    if (pause) pause.onchange = function () {
      prefs.pause = pause.checked; savePrefs();
    };
    panel.querySelectorAll('[data-fgrs-src]').forEach(function (c) {
      c.onchange = function () {
        prefs.sources[c.dataset.fgrsSrc] = c.checked;
        savePrefs(); session = null;
        render(lastInfo, collect(lastInfo));
      };
    });
    panel.querySelectorAll('[data-fgrs-accept]').forEach(function (b) {
      b.onclick = function () { decide(b.dataset.fgrsAccept, 'aceito'); };
    });
    panel.querySelectorAll('[data-fgrs-ignore]').forEach(function (b) {
      b.onclick = function () {
        decide(b.dataset.fgrsIgnore, 'ignorado');
      };
    });
  }
  function decide(id, decision) {
    if (!lastInfo || !session) return;
    var s = session.signals.filter(function (x) {
      return x.id === id;
    })[0];
    if (!s) return;
    if (global.FlowP0 && FlowP0.replaySignalDecision)
      FlowP0.replaySignalDecision(s, decision);
  }

  /* chamado pelo replay a cada cursor; devolve true p/ pausar */
  function onCursor(info) {
    lastInfo = info;
    if (!info) { panel.hidden = true; session = null; return false; }
    panel.hidden = false;
    var before = session ? session.collectedTo : info.startIdx - 1;
    var signals = collect(info);
    var dec = decisions(info);
    var fresh = signals.filter(function (s) {
      return s.knownIdx === info.cursor && !dec[s.id] &&
        info.cursor > before;
    });
    freshIds = {};
    fresh.forEach(function (s) { freshIds[s.id] = true; });
    /* execução armada: registra e simula igual ao dia a dia */
    var auto = fresh.filter(function (s) {
      return s.source === 'estrategias' && s.armed &&
        s.mode === 'exec';
    });
    auto.forEach(function (s) {
      if (global.FlowP0 && FlowP0.replaySignalDecision)
        FlowP0.replaySignalDecision(s, 'auto');
    });
    if (auto.length) {
      info = global.FlowP0.replayInfo();
      lastInfo = info;
      signals = collect(info);
    }
    render(info, signals);
    if (fresh.length && typeof showToast === 'function' &&
        !info.seek) {
      showToast('🔔 ' + fresh.length + ' sinal(is) novo(s) no ' +
        'replay: ' + fresh.map(function (s) {
          return s.tool;
        }).slice(0, 3).join(' · ') +
        '. Aceite ou ignore no feed de sinais.');
    }
    return !!(prefs.pause && fresh.length && !info.seek &&
      info.direction > 0);
  }
  global.FlowReplaySignals = { onCursor: onCursor,
    core: api,
    state: function () {
      return { signals: session ? session.signals.length : 0,
        collectedTo: session ? session.collectedTo : null,
        pause: prefs.pause };
    } };
})(typeof window !== 'undefined' ? window
  : (typeof globalThis !== 'undefined' ? globalThis : this));
