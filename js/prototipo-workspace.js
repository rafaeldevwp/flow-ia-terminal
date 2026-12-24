/* FlowGraph — PROTÓTIPO workspace (separado da oficial v33).
   Organização inspirada em workspace de janelas encaixáveis:
   barra superior única fina, preço dominante, trilho de módulos
   à direita, coluna encaixada Radar|Posições, gaveta de consulta
   (Notícias/Warren/Indicadores/Estratégias), cabeçalho único de
   módulo e layouts salvos nomeados. Sem marca/assets de terceiros.
   Estado isolado pelo shim em prototipo-workspace.html: escrita só
   em chaves proto-workspace:, leitura cai para a oficial. */
(function (global) {
  'use strict';

  /* ---------- helpers puros (testáveis em Node) ---------- */
  var LAYOUTS = {
    'so-grafico': { label: 'Só gráfico', module: null, tf: null },
    'grafico-radar': { label: 'Gráfico + Radar', module: 'radar', tf: null },
    'swing': { label: 'Swing', module: 'radar', tf: '1d' }
  };
  function layoutPlan(name, width) {
    var L = LAYOUTS[name] || LAYOUTS['so-grafico'];
    return { name: LAYOUTS[name] ? name : 'so-grafico', label: L.label,
      module: L.module, tf: L.tf,
      column: !!L.module && width > 900,
      mobileTab: L.module || 'grafico' };
  }
  function columnWidth(width) {
    if (width >= 1441) return 340;
    if (width >= 901) return 300;
    return 0;
  }
  var api = { LAYOUTS: LAYOUTS, layoutPlan: layoutPlan,
    columnWidth: columnWidth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FlowWorkspaceProto = api;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  body.classList.add('proto-workspace');

  /* ---------- barra superior única ---------- */
  var topbar = $('topbar');
  var badge = document.createElement('span');
  badge.id = 'wsProtoBadge';
  badge.textContent = 'PROTÓTIPO';
  badge.title = 'Protótipo workspace separado — a oficial v33 não muda. ' +
    'Alterações aqui ficam só neste protótipo.';
  var brand = $('appBrand');
  if (brand) brand.after(badge); else topbar.insertBefore(badge, topbar.firstChild);

  var spacer = document.createElement('span');
  spacer.className = 'ws-spacer';
  var layoutBtn = document.createElement('button');
  layoutBtn.id = 'wsLayoutBtn';
  layoutBtn.type = 'button';
  layoutBtn.className = 'ws-topbtn';
  layoutBtn.innerHTML = '▦ <span class="btn-txt">Layouts</span>';
  layoutBtn.title = 'Layouts salvos: Só gráfico, Gráfico + Radar, Swing';
  layoutBtn.setAttribute('aria-haspopup', 'true');
  layoutBtn.setAttribute('aria-expanded', 'false');
  var fsBtn = document.createElement('button');
  fsBtn.id = 'wsFsBtn';
  fsBtn.type = 'button';
  fsBtn.className = 'ws-topbtn';
  fsBtn.textContent = '⛶';
  fsBtn.title = 'Tela cheia';
  fsBtn.setAttribute('aria-label', 'Tela cheia');
  fsBtn.onclick = function () {
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
    else if (document.documentElement.requestFullscreen)
      document.documentElement.requestFullscreen().catch(function () {});
  };

  /* TFs, Indicadores, Estratégias e Mais sobem para a barra única;
     Radar/Notícias/Warren saem dela (vão para o trilho direito). */
  ['tfs'].forEach(function (id) { var el = $(id); if (el) topbar.appendChild(el); });
  topbar.appendChild(spacer);
  ['indTopBtn', 'stratTopBtn'].forEach(function (id) {
    var el = $(id); if (el) topbar.appendChild(el);
  });
  topbar.appendChild(layoutBtn);
  topbar.appendChild(fsBtn);
  ['moreBtn', 'helpBtn'].forEach(function (id) {
    var el = $(id); if (el) topbar.appendChild(el);
  });
  ['radarTopBtn', 'newsTopBtn', 'warrenTopBtn', 'moduleToggleBtn',
   'workspaceBtn', 'componentsBtn', 'back'].forEach(function (id) {
    var el = $(id) || document.querySelector('.' + id);
    if (el) el.classList.add('ws-hidden');
  });
  var indBtn = $('indTopBtn'), stratBtn = $('stratTopBtn');
  if (indBtn) indBtn.title = 'Indicadores (gaveta de consulta)';
  if (stratBtn) stratBtn.title = 'Estratégias (gaveta de consulta)';

  /* ---------- trilho direito de módulos ---------- */
  var main = $('main'), rightPanel = $('rightPanel');
  var rail = document.createElement('nav');
  rail.id = 'wsRail';
  rail.setAttribute('aria-label', 'Módulos');
  var RAIL = [
    ['radar', '📡', 'Radar'],
    ['posicoes', '💼', 'Posições'],
    ['noticias', '📰', 'Notícias'],
    ['warren', '✨', 'Warren']
  ];
  rail.innerHTML = RAIL.map(function (r) {
    return '<button type="button" data-ws-module="' + r[0] +
      '" aria-pressed="false" title="' + r[2] + '">' +
      '<span class="ws-rail-ico" aria-hidden="true">' + r[1] + '</span>' +
      '<span class="ws-rail-label">' + r[2] + '</span></button>';
  }).join('');
  main.appendChild(rail);

  /* ---------- cabeçalho único da coluna (32px) ---------- */
  var colHead = document.createElement('div');
  colHead.id = 'wsColHead';
  colHead.innerHTML =
    '<div class="ws-col-tabs" role="tablist" aria-label="Coluna de módulos">' +
    '<button type="button" role="tab" data-ws-tab="radar">Radar</button>' +
    '<button type="button" role="tab" data-ws-tab="posicoes">Posições</button>' +
    '</div>' +
    '<button type="button" id="wsColClose" title="Recolher coluna" ' +
    'aria-label="Recolher coluna">›</button>';
  rightPanel.insertBefore(colHead, rightPanel.firstChild);
  colHead.querySelectorAll('[data-ws-tab]').forEach(function (b) {
    b.onclick = function () { openModule(b.dataset.wsTab, true); };
  });
  $('wsColClose').onclick = function () { closeColumn(); };

  /* largura da coluna: 300 notebook / 340 desktop, redimensionável
     pela alça existente (#rpResize) gravando só no protótipo */
  function applyColumnWidth() {
    var saved = NaN;
    try { saved = parseFloat(localStorage.getItem('ws:coluna-largura') || ''); }
    catch (e) {}
    var w = isFinite(saved) && saved >= 260 && saved <= 440
      ? saved : columnWidth(innerWidth);
    if (w) document.documentElement.style.setProperty('--ws-col', w + 'px');
  }
  applyColumnWidth();
  var rpResize = $('rpResize');
  if (rpResize) {
    rpResize.title = 'Arraste para redimensionar a coluna · duplo clique restaura';
    rpResize.addEventListener('dblclick', function () {
      try { localStorage.removeItem('ws:coluna-largura'); } catch (e) {}
      applyColumnWidth();
      if (typeof resize === 'function') resize();
    });
    rpResize.addEventListener('pointerup', function () {
      var w = Math.round(rightPanel.getBoundingClientRect().width);
      if (w >= 260 && w <= 440) {
        try { localStorage.setItem('ws:coluna-largura', String(w)); } catch (e) {}
        document.documentElement.style.setProperty('--ws-col', w + 'px');
      }
    });
  }

  /* ---------- abrir/fechar módulos ---------- */
  var prevModule = 'radar';
  function moduleVisible() {
    return !body.classList.contains('module-hidden') &&
      getComputedStyle(rightPanel).display !== 'none';
  }
  function isLandscapeSmall() {
    return innerWidth <= 900 && innerHeight <= 560 && innerWidth > innerHeight;
  }
  function openModule(id, force) {
    if (id === 'warren') {
      if (!force && typeof state !== 'undefined' && state.panel === 'warren') {
        if (typeof closePanel === 'function') closePanel();
      } else if (typeof openWarren === 'function') openWarren();
      syncRail(); return;
    }
    if (id === 'noticias') {
      if (!force && body.classList.contains('ws-news-open')) closeNews();
      else openNews();
      syncRail(); return;
    }
    /* radar | posicoes: coluna encaixada */
    closeNews(true);
    var active = moduleVisible() && typeof state !== 'undefined' &&
      state.rpModule === id && !body.classList.contains('ws-news-open');
    if (active && !force) { closeColumn(); syncRail(); return; }
    if (typeof setRightModule === 'function') setRightModule(id);
    if (isLandscapeSmall()) {
      body.dataset.mobile = 'grafico';
      body.classList.add('ws-col-open');
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
    }
    if (typeof resize === 'function') resize();
    syncRail();
  }
  function closeColumn() {
    body.classList.remove('ws-col-open');
    if (typeof setModuleHidden === 'function')
      setModuleHidden(true, { persist: false });
    if (innerWidth <= 900 && !isLandscapeSmall()) {
      body.dataset.mobile = 'grafico';
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
    }
    if (typeof resize === 'function') resize();
    syncRail();
  }
  function openNews() {
    if (typeof state !== 'undefined' && state.rpModule !== 'noticias' &&
        (state.rpModule === 'radar' || state.rpModule === 'posicoes'))
      prevModule = state.rpModule;
    var wasHidden = body.classList.contains('module-hidden');
    if (typeof setRightModule === 'function') setRightModule('noticias');
    body.classList.add('ws-news-open');
    body.dataset.wsNewsWasHidden = wasHidden ? '1' : '0';
    if (innerWidth <= 900 && !isLandscapeSmall()) {
      body.dataset.mobile = 'noticias';
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
    }
    if (typeof resize === 'function') resize();
  }
  function closeNews(silent) {
    if (!body.classList.contains('ws-news-open')) return;
    body.classList.remove('ws-news-open');
    if (innerWidth <= 900 && !isLandscapeSmall()) {
      body.dataset.mobile = 'grafico';
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
      if (typeof setModuleHidden === 'function')
        setModuleHidden(true, { persist: false });
    } else if (body.dataset.wsNewsWasHidden === '1') {
      if (typeof setRightModule === 'function')
        setRightModule(prevModule, { show: false });
      if (typeof setModuleHidden === 'function')
        setModuleHidden(true, { persist: false });
    } else if (typeof setRightModule === 'function') {
      setRightModule(prevModule);
    }
    if (!silent) syncRail();
    if (typeof resize === 'function') resize();
  }
  rail.querySelectorAll('[data-ws-module]').forEach(function (b) {
    b.onclick = function () { openModule(b.dataset.wsModule); };
  });
  /* gaveta de Notícias: Esc e clique fora fecham (TF nunca coberto) */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && body.classList.contains('ws-news-open'))
      closeNews();
  });
  document.addEventListener('pointerdown', function (e) {
    if (!body.classList.contains('ws-news-open') || innerWidth <= 900) return;
    if (rightPanel.contains(e.target) || rail.contains(e.target) ||
        topbar.contains(e.target)) return;
    closeNews();
  }, true);

  function syncRail() {
    var rp = typeof state !== 'undefined' ? state.rpModule : null;
    var vis = moduleVisible();
    var newsOpen = body.classList.contains('ws-news-open');
    rail.querySelectorAll('[data-ws-module]').forEach(function (b) {
      var id = b.dataset.wsModule, on = false;
      if (id === 'warren')
        on = typeof state !== 'undefined' && state.panel === 'warren';
      else if (id === 'noticias') on = newsOpen && vis;
      else on = vis && !newsOpen && rp === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    colHead.querySelectorAll('[data-ws-tab]').forEach(function (b) {
      var on = rp === b.dataset.wsTab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    colHead.classList.toggle('ws-news', newsOpen);
    var title = colHead.querySelector('.ws-col-tabs');
    if (title) title.style.visibility = newsOpen ? 'hidden' : '';
    var close = $('wsColClose');
    if (close) {
      close.title = newsOpen ? 'Fechar Notícias' : 'Recolher coluna';
      close.onclick = newsOpen
        ? function () { closeNews(); } : function () { closeColumn(); };
    }
  }
  setInterval(syncRail, 700);

  /* ---------- layouts salvos nomeados ---------- */
  var layoutMenu = document.createElement('div');
  layoutMenu.id = 'wsLayoutMenu';
  layoutMenu.className = 'popover';
  layoutMenu.hidden = true;
  layoutMenu.setAttribute('role', 'menu');
  layoutMenu.setAttribute('aria-label', 'Layouts salvos');
  topbar.appendChild(layoutMenu);
  function currentLayout() {
    try { return localStorage.getItem('ws:layout') || ''; } catch (e) { return ''; }
  }
  function renderLayoutMenu() {
    var cur = currentLayout();
    layoutMenu.innerHTML = '<h3>Layouts</h3>' + Object.keys(LAYOUTS).map(
      function (name) {
        return '<button type="button" class="menu-item" role="menuitem" ' +
          'data-ws-layout="' + name + '"><span>' + LAYOUTS[name].label +
          '<span class="mod-desc">' +
          (name === 'so-grafico' ? 'Gráfico em toda a largura'
            : name === 'grafico-radar' ? 'Radar encaixado à direita'
            : 'Gráfico 1D + Radar encaixado, Warren no trilho') +
          '</span></span>' +
          (name === cur ? '<span class="mod-check" aria-label="layout atual">✓</span>' : '') +
          '</button>';
      }).join('');
    layoutMenu.querySelectorAll('[data-ws-layout]').forEach(function (b) {
      b.onclick = function () {
        layoutMenu.hidden = true;
        layoutBtn.setAttribute('aria-expanded', 'false');
        applyLayout(b.dataset.wsLayout);
      };
    });
  }
  function applyLayout(name) {
    var plan = layoutPlan(name, innerWidth);
    try { localStorage.setItem('ws:layout', plan.name); } catch (e) {}
    closeNews(true);
    if (typeof closePanel === 'function') closePanel();
    if (plan.tf && typeof applyTf === 'function' &&
        typeof state !== 'undefined' && state.tf !== plan.tf)
      applyTf(plan.tf);
    if (plan.module) openModule(plan.module, true);
    else closeColumn();
    if (typeof showToast === 'function')
      showToast('Layout: ' + plan.label +
        ' (desenhos e posições preservados)');
    syncRail();
  }
  layoutBtn.onclick = function (e) {
    e.stopPropagation();
    renderLayoutMenu();
    layoutMenu.hidden = !layoutMenu.hidden;
    layoutBtn.setAttribute('aria-expanded', String(!layoutMenu.hidden));
    if (!layoutMenu.hidden) {
      var r = layoutBtn.getBoundingClientRect();
      layoutMenu.style.left = Math.max(8,
        Math.min(innerWidth - layoutMenu.offsetWidth - 8, r.left)) + 'px';
      layoutMenu.style.top = (r.bottom + 6) + 'px';
      layoutMenu.style.right = 'auto';
    }
  };
  document.addEventListener('pointerdown', function (e) {
    if (!layoutMenu.hidden && !layoutMenu.contains(e.target) &&
        e.target !== layoutBtn && !layoutBtn.contains(e.target)) {
      layoutMenu.hidden = true;
      layoutBtn.setAttribute('aria-expanded', 'false');
    }
  }, true);


  /* celular: Layouts/Ajuda escondidos do topo entram no menu ⋯ Mais */
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(function () {
      var menu = document.querySelector('.menu-pop[data-more]');
      if (!menu || menu.querySelector('[data-ws-more-layouts]')) return;
      var extra = document.createElement('div');
      extra.innerHTML =
        '<button type="button" data-ws-more-layouts>▦ Layouts salvos</button>' +
        '<button type="button" data-ws-more-help>? Ajuda</button>';
      menu.appendChild(extra);
      extra.querySelector('[data-ws-more-layouts]').onclick = function () {
        if (typeof closeMenus === 'function') closeMenus();
        layoutBtn.click();
      };
      extra.querySelector('[data-ws-more-help]').onclick = function () {
        if (typeof closeMenus === 'function') closeMenus();
        var hb = $('helpBtn'); if (hb) hb.click();
      };
    }).observe(document.body, { childList: true });
  }

  /* ---------- celular: 5 destinos ---------- */
  document.querySelectorAll('[data-mobile-tab="lista"],[data-mobile-tab="boleta"]')
    .forEach(function (b) { b.classList.add('ws-hidden'); });

  /* ---------- estado vazio/carregando/erro com ação ---------- */
  function decorateMsg() {
    var msg = $('msg');
    if (!msg || msg.style.display === 'none' || !msg.textContent.trim()) return;
    if (msg.querySelector('.ws-msg-actions')) return;
    var box = msg.querySelector('div') || msg;
    var actions = document.createElement('div');
    actions.className = 'ws-msg-actions';
    actions.innerHTML =
      '<button type="button" class="pbtn" data-ws-retry>Tentar de novo</button>' +
      '<button type="button" class="pbtn" data-ws-search>Trocar papel</button>';
    box.appendChild(actions);
    actions.querySelector('[data-ws-retry]').onclick = function () {
      if (typeof refreshLive === 'function') refreshLive('retry');
      else if (typeof selectTicker === 'function' &&
               typeof state !== 'undefined') selectTicker(state.ticker);
    };
    actions.querySelector('[data-ws-search]').onclick = function () {
      var s = $('search');
      if (s) { s.focus(); s.select(); }
    };
  }
  var msgEl = $('msg');
  if (msgEl && typeof MutationObserver !== 'undefined')
    new MutationObserver(decorateMsg).observe(msgEl,
      { childList: true, subtree: true, attributes: true,
        attributeFilter: ['style'] });
  setInterval(decorateMsg, 1200);

  /* ---------- rodapé de status fino, sem botões ---------- */
  if (typeof updateStatus === 'function') {
    var origUpdateStatus = updateStatus;
    updateStatus = function () {
      origUpdateStatus();
      var foot = $('status');
      if (foot && !/Yahoo/.test(foot.textContent))
        foot.innerHTML += ' <span class="ws-foot-src">· Yahoo Finance, ' +
          'delay ~15 min · protótipo workspace (oficial v33 intacta)</span>';
    };
  }

  /* ---------- padrão por faixa: notebook recolhido, desktop Radar ---------- */
  function initDefault() {
    if (innerWidth <= 900) { syncRail(); return; }
    var saved = currentLayout();
    if (saved && LAYOUTS[saved]) { applyLayout(saved); return; }
    if (innerWidth >= 1600) openModule('radar', true);
    else closeColumn();
    syncRail();
  }
  setTimeout(initDefault, 350);
  window.addEventListener('resize', function () {
    applyColumnWidth();
    if (innerWidth > 900) body.classList.remove('ws-col-open');
    syncRail();
  });
  syncRail();
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
