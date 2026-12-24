/* FlowGraph — PROTÓTIPO P0 (separado da oficial v33 e do workspace).
   Melhorias de fluxo inspiradas em terminal de janelas ligadas:
   vínculo global por ativo, workspaces por contexto, alerta a partir
   do gráfico, plano paper arrastável e carimbo de frescor.
   Sem marca/assets/textos de terceiros. Estado isolado pelo shim em
   prototipo-profit.html: escrita só em chaves proto-profit:, leitura
   cai para proto-workspace: e depois para a oficial. */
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
  var api = { WORKSPACES: WORKSPACES, planMetrics: planMetrics,
    alertTriggered: alertTriggered, freshness: freshness,
    divergenceLabel: divergenceLabel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FlowProfitProto = api;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  body.classList.add('proto-profit');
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

  /* badge do protótipo */
  var badge = $('wsProtoBadge');
  if (badge) {
    badge.textContent = 'PROTÓTIPO P0';
    badge.title = 'Protótipo P0 separado — oficial v33 e protótipo ' +
      'workspace intactos. Alterações aqui ficam só neste protótipo.';
  }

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
  setInterval(function () { saveWorkspaceState(currentWs); }, 4000);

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
      'enviada. O plano fica só neste protótipo, separado da posição ' +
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
        '<button type="button" data-pp-more-plan>🎯 Plano paper</button>';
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
    }).observe(document.body, { childList: true });
  }

  /* API para auditoria/teste (disparo rotulado como teste) */
  api.checkAlerts = checkAlerts;
  api.applyWorkspace = applyWorkspace;
  api.setLinked = setLinked;
  api.openAlertForm = openAlertForm;
  api.openAlertCentral = openAlertCentral;
  api.newPlan = newPlan;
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
