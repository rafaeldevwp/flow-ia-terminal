/* FlowGraph v33 — layout por faixas de tela (largura × altura).
   Promovido do protótipo UX aprovado para a oficial: gráfico
   dominante, módulo proporcional/recolhido, painéis docked ou folha
   inferior, régua recolhível, Warren só desenha a pedido, Radar
   compacto, status único. Chaves de armazenamento oficiais
   preservadas; a única chave nova é flowgraph:warren-shown.
   Dados reais, delay ~15 min declarado. */
(function (global) {
  'use strict';

  /* ---------- helpers puros (testáveis em Node) ---------- */
  function numBR(v, casas) {
    if (v == null || !isFinite(v)) return '—';
    return Number(v).toLocaleString('pt-BR', {
      minimumFractionDigits: casas, maximumFractionDigits: casas });
  }
  function pctBR(v) {
    if (v == null || !isFinite(v)) return '—';
    return (v >= 0 ? '+' : '') + numBR(v, 2) + '%';
  }
  function moneyBR(v) {
    if (v == null || !isFinite(v)) return '—';
    if (Math.abs(v) >= 1e9) return 'R$ ' + numBR(v / 1e9, 1) + ' bi';
    if (Math.abs(v) >= 1e6) return 'R$ ' + numBR(v / 1e6, 1) + ' mi';
    if (Math.abs(v) >= 1e3) return 'R$ ' + numBR(v / 1e3, 0) + ' mil';
    return 'R$ ' + numBR(v, 0);
  }
  function durCurta(sec) {
    sec = Math.max(0, Math.ceil(sec || 0));
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600),
      m = Math.floor(sec % 3600 / 60), s = sec % 60,
      p2 = function (n) { return String(n).padStart(2, '0'); };
    if (d > 0) return d + 'd ' + p2(h) + ':' + p2(m);
    if (h > 0) return p2(h) + ':' + p2(m) + ':' + p2(s);
    return p2(m) + ':' + p2(s);
  }
  /* Um selo só: estado do pregão + delay + próximo marco. Sem "AO VIVO". */
  function statusText(o) {
    o = o || {};
    if (o.inFlight) return 'Atualizando · delay 15 min';
    if (o.sessionOpen) {
      var base = o.mode === 'live' ? 'Pregão aberto' : 'Snapshot';
      return base + ' · delay 15 min · candle ' + durCurta(o.remainSec);
    }
    return 'Fechado · delay 15 min · abre em ' + durCurta(o.remainSec);
  }
  function radarNote(tab) {
    if (tab === 'mov') return 'Movimentação do dia com delay ~15 min: ordena por alta, baixa e volume de hoje. Triagem, não recomendação. Toque num papel para abrir no gráfico.';
    if (tab === 'sub') return '“Barata” é preço nominal baixo, não valuation. Triagem, não recomendação. Toque num papel para abrir no gráfico.';
    if (tab === 'all') return 'Universo catalogado da B3; papel sem métricas no snapshot importa sob demanda ao abrir. Triagem, não recomendação.';
    return 'Triagem, não recomendação: score por tendência, momentum, volume, rompimento, Flow.IA e liquidez. Toque num papel para abrir no gráfico.';
  }
  /* filtros ativos do Radar -> chips removíveis */
  function radarChips(o) {
    o = o || {};
    var chips = [];
    if (o.q && String(o.q).trim())
      chips.push({ id: 'q', label: 'Busca: ' + String(o.q).trim() });
    if (o.tab === 'mov') {
      if (+o.movMin > 0)
        chips.push({ id: 'movMin', label: 'Volume hoje ≥ ' + moneyBR(+o.movMin) });
    } else if (o.tab !== 'all' && +o.liq > 0) {
      chips.push({ id: 'liq', label: 'Liquidez média ≥ ' + moneyBR(+o.liq) + '/dia' });
    }
    if (o.tab === 'sub' && +o.maxPrice > 0 && +o.maxPrice !== 20)
      chips.push({ id: 'maxPrice', label: 'Preço até R$ ' + numBR(+o.maxPrice, 2) });
    return chips;
  }
  /* faixas de tela: largura × altura (sistema, não remendo) */
  function bandFor(w, h) {
    var faixa = w <= 640 ? 'celular' : w <= 900 ? 'compacto'
      : w <= 1100 ? 'tablet' : w <= 1440 ? 'notebook'
      : w <= 1920 ? 'desktop' : 'ultrawide';
    var altura = h <= 560 ? 'baixo' : h <= 760 ? 'medio' : 'alto';
    return faixa + '/' + altura;
  }
  function statusShort(o) {
    o = o || {};
    if (o.inFlight) return 'Atualizando · 15m';
    if (o.sessionOpen) return (o.mode === 'live' ? 'Aberto' : 'Snapshot') + ' · 15m';
    return 'Fechado · 15m';
  }
  var TOOL_SHORT = {
    cursorCat: 'Cursor', lines: 'Linhas', fib: 'Fibonacci',
    patterns: 'Padrões', shapes: 'Formas', annotate: 'Medida',
    erase: 'Apagar', liqRailBtn: 'Liquidez', structRailBtn: 'Estrutura',
    aggRailBtn: 'Agressão', smRailBtn: 'Smart Money', indBtn: 'Indicadores', drawBtn: 'Desenhos',
    undoBtn: 'Desfazer', eyeRailBtn: 'Ocultar', clearDraw: 'Limpar',
    gearBtn: 'Ajustes'
  };
  function toolGroup(key) {
    if (['cursorCat', 'lines', 'fib', 'patterns', 'shapes', 'annotate', 'erase'].indexOf(key) >= 0) return 'Desenho';
    if (['liqRailBtn', 'structRailBtn', 'aggRailBtn', 'smRailBtn', 'indBtn'].indexOf(key) >= 0) return 'Análise';
    return 'Gestão';
  }

  var api = { numBR: numBR, pctBR: pctBR, moneyBR: moneyBR,
    durCurta: durCurta, statusText: statusText, radarNote: radarNote,
    radarChips: radarChips, toolGroup: toolGroup, TOOL_SHORT: TOOL_SHORT,
    bandFor: bandFor, statusShort: statusShort };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FlowLayout = api;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- marcações da casca oficial ---------- */
  var addBtnEl = $('addBtn');
  if (addBtnEl) addBtnEl.textContent = '＋ Módulos';
  var modTgl = $('moduleToggleBtn');
  if (modTgl) modTgl.innerHTML = '◧ <span class="btn-txt">Módulo</span>';

  /* ---------- 2) status único ---------- */
  function syncStatusBadge() {
    var badge = $('delayBadge');
    if (!badge || typeof state === 'undefined') return;
    var inf = null;
    try { inf = CandleClock.info(state.tf, Date.now()); } catch (e) {}
    var L = state.live || {};
    var statusOpts = {
      inFlight: !!L.inFlight, mode: L.mode,
      sessionOpen: !!(inf && inf.sessionOpen),
      remainSec: inf ? inf.remainSec : 0 };
    badge.textContent = innerWidth <= 640
      ? statusShort(statusOpts) : statusText(statusOpts);
    badge.className = 'badge fg-status' +
      (inf && inf.sessionOpen ? ' live' : ' snap');
    badge.title = 'Dados reais do Yahoo Finance com delay de ~15 minutos ' +
      '(não é tempo real). ' +
      (L.mode === 'live' && L.updatedAt
        ? 'Atualizado às ' + new Date(L.updatedAt).toLocaleTimeString('pt-BR') +
          (L.proxy ? ' via ' + L.proxy : '') + '.'
        : 'Lendo snapshot gravado' + (L.error ? ' — busca falhou: ' + L.error : '') + '.') +
      (inf ? ' Relógio do pregão B3 (10h–17h, São Paulo).' : '');
    /* os outros lugares de status somem (CSS) e ficam sem texto,
       para o menu Mais não repetir a mesma informação */
    ['liveStatus', 'candleClock', 'countdown'].forEach(function (id) {
      var el = $(id); if (el) el.textContent = '';
    });
    var tag = $('candleClockTag'); if (tag) tag.hidden = true;
  }
  if (typeof syncLiveUi === 'function') {
    var origSyncLiveUi = syncLiveUi;
    syncLiveUi = function () { origSyncLiveUi(); syncStatusBadge(); };
  }
  if (typeof updateCountdown === 'function') {
    var origCountdown = updateCountdown;
    updateCountdown = function () { origCountdown(); syncStatusBadge(); };
  }
  if (typeof updateStatus === 'function') {
    var origUpdateStatus = updateStatus;
    updateStatus = function () {
      origUpdateStatus();
      var foot = $('status');
      if (!foot || typeof state === 'undefined') return;
      var full = foot.textContent;
      foot.title = full;
      var last = state.bars && state.bars[state.bars.length - 1];
      var warn = '';
      if (/fallback diário/i.test(full)) warn += ' · fallback diário (sem intradiário na fonte)';
      if (/renomeado\/convertido/i.test(full)) warn += ' · ticker renomeado/convertido';
      if (/busca ao vivo falhou/i.test(full)) warn += ' · atualização falhou, snapshot mantido';
      foot.innerHTML = '<b>' + esc(state.ticker) + ' · ' +
        esc(typeof tfLabelOf === 'function' ? tfLabelOf(state.tf) : state.tf) +
        '</b>' + (last
          ? ' · último candle ' + esc(fmtFull(last.t)) + ' · ' +
            state.bars.length + ' candles'
          : ' · sem candles') + esc(warn) +
        ' <span class="fg-foot-hint">detalhes no selo de status</span>';
    };
  }
  syncStatusBadge();
  setInterval(syncStatusBadge, 1000);

  /* ---------- 1) Warren: só desenha a pedido ---------- */
  var SHOWN_KEY = 'flowgraph:warren-shown';
  var shownPrefs = {};
  try { shownPrefs = JSON.parse(localStorage.getItem(SHOWN_KEY) || '{}') || {}; }
  catch (e) { shownPrefs = {}; }
  var explicitDraw = false;
  function warrenKey(ticker, tf) { return ticker + '|' + tf; }
  function shownPref(ticker, tf) {
    return !!shownPrefs[warrenKey(ticker || state.ticker, tf || state.tf)];
  }
  function saveShownPrefs() {
    try { localStorage.setItem(SHOWN_KEY, JSON.stringify(shownPrefs)); } catch (e) {}
  }
  function warrenGroup() {
    return typeof warrenGroupDrawings === 'function' ? warrenGroupDrawings() : [];
  }
  function warrenVisible() {
    var g = warrenGroup();
    return g.length > 0 && g.some(function (d) { return !d.warrenHidden; });
  }
  /* contexto nunca mostrado: grupo salvo fica oculto, nunca aparece
     sozinho ao abrir o Warren ou trocar papel/TF */
  function enforceWarrenVisibility() {
    if (typeof state === 'undefined' || !state.drawings) return;
    var g = warrenGroup();
    if (!g.length) return;
    var want = shownPref();
    var changed = false;
    g.forEach(function (d) {
      if (!!d.warrenHidden === want) { d.warrenHidden = !want; changed = true; }
    });
    if (changed) {
      if (typeof saveDrawings === 'function') saveDrawings();
      if (typeof draw === 'function') draw();
    }
    syncWarrenToggle();
  }
  if (typeof warrenApplyDrawings === 'function') {
    var origApply = warrenApplyDrawings;
    warrenApplyDrawings = function (a, opts) {
      var allowed = explicitDraw ||
        (a && shownPref(a.ticker, a.tf || state.tf));
      if (!allowed) return null;
      return origApply(a, opts);
    };
  }
  function setWarrenShown(show) {
    var key = warrenKey(state.ticker, state.tf);
    if (show) {
      shownPrefs[key] = true; saveShownPrefs();
      var g = warrenGroup();
      if (g.length && g.every(function (d) { return d.warrenHidden; }) &&
          typeof warrenToggleDrawings === 'function') {
        warrenToggleDrawings();
      } else if (!warrenVisible()) {
        explicitDraw = true;
        try {
          var a = (typeof warrenState !== 'undefined' && warrenState.analysis &&
              warrenState.key === warrenCtxKey())
            ? warrenState.analysis : warrenAnalyze();
          warrenApplyDrawings(a, { force: true });
        } finally { explicitDraw = false; }
      }
    } else {
      delete shownPrefs[key]; saveShownPrefs();
      if (warrenVisible() && typeof warrenToggleDrawings === 'function')
        warrenToggleDrawings();
    }
    if (typeof warrenSyncDrawButtons === 'function') warrenSyncDrawButtons();
    syncWarrenToggle();
    if (show) {
      /* mostrar = ver: painel recolhe, faixa com Ocultar fica visível */
      if (typeof closePanel === 'function') closePanel();
      if (typeof syncMobileTabs === 'function') syncMobileTabs();
    }
  }
  function syncWarrenToggle() {
    var btn = $('fgWarrenToggle');
    var vis = warrenVisible();
    if (btn) {
      btn.textContent = vis ? 'Ocultar análise' : 'Mostrar no gráfico';
      btn.setAttribute('aria-pressed', String(vis));
    }
    var strip = $('fgWarrenStrip');
    if (strip) strip.classList.toggle('on', vis);
    var chip = $('warrenDrawChip');
    if (chip) {
      var g = warrenGroup();
      chip.textContent = vis
        ? g.length + ' objeto(s) da análise no gráfico'
        : 'análise fora do gráfico — toque em Mostrar';
    }
  }
  if (typeof warrenSyncDrawButtons === 'function') {
    var origSyncDrawBtns = warrenSyncDrawButtons;
    warrenSyncDrawButtons = function () {
      origSyncDrawBtns(); syncWarrenToggle();
    };
  }
  /* texto da análise: seções escaneáveis + nada de "já está desenhado" */
  function fixWarrenText(root) {
    if (!root) return;
    root.querySelectorAll('.warren-msg p').forEach(function (p) {
      if (/^—\s/.test(p.textContent)) {
        p.classList.add('fg-section');
        p.textContent = p.textContent.replace(/^—\s*/, '');
      }
      if (/estão desenhados no gráfico/.test(p.textContent))
        p.textContent = 'Toque em “Mostrar no gráfico” para ver os preços-chave ' +
          'como objetos editáveis (modo simples mostra só o mais relevante; ' +
          'Completa mostra todos).';
    });
  }
  if (typeof warrenPush === 'function') {
    var origPush = warrenPush;
    warrenPush = function (role, title, lines, evidence) {
      var fixed = (lines || []).map(function (l) {
        return String(l).replace(
          'Os preços-chave estão desenhados no gráfico como objetos editáveis do Warren IA',
          'Toque em “Mostrar no gráfico” para ver os preços-chave como objetos editáveis');
      });
      var r = origPush(role, title, fixed, evidence);
      fixWarrenText($('sidePanel'));
      return r;
    };
  }
  function postWarrenPanel(panel) {
    if (!panel || state.panel !== 'warren') return;
    enforceWarrenVisibility();
    var sub = panel.querySelector('.sub');
    if (sub && !sub.dataset.fg) {
      sub.dataset.fg = '1';
      sub.innerHTML = 'Conversa sobre os dados deste aparelho — motor local, ' +
        'sem tokens. O desenho só entra no gráfico quando você toca em ' +
        '<b>Mostrar no gráfico</b>. Sem ordem real.';
    }
    var actions = panel.querySelector('.warren-actions');
    if (actions && !$('fgWarrenToggle')) {
      var refresh = $('warrenRefresh');
      var toggle = document.createElement('button');
      toggle.className = 'pbtn fg-primary';
      toggle.id = 'fgWarrenToggle';
      toggle.type = 'button';
      toggle.onclick = function () { setWarrenShown(!warrenVisible()); };
      var moreBtn = document.createElement('button');
      moreBtn.className = 'pbtn';
      moreBtn.id = 'fgWarrenMore';
      moreBtn.type = 'button';
      moreBtn.textContent = '⋯ Mais';
      moreBtn.setAttribute('aria-expanded', 'false');
      var more = document.createElement('div');
      more.className = 'fg-warren-more';
      more.id = 'fgWarrenMoreBox';
      more.hidden = true;
      /* secundárias atrás do ⋯: copiar, indicadores, redesenhar,
         ocultar grupo, fixar, limpar, densidade, limpar conversa */
      ['warrenCopy', 'warrenInd', 'warrenDraw', 'warrenToggleDraw',
       'warrenFixDraw', 'warrenClearDraw', 'warrenClear'].forEach(function (id) {
        var el = $(id); if (el) more.appendChild(el);
      });
      var density = panel.querySelector('.warren-density');
      if (density) more.appendChild(density);
      var drawBtn = more.querySelector('#warrenDraw');
      if (drawBtn) {
        drawBtn.textContent = 'Redesenhar análise';
        var origDrawClick = drawBtn.onclick;
        drawBtn.onclick = function (e) {
          shownPrefs[warrenKey(state.ticker, state.tf)] = true;
          saveShownPrefs();
          explicitDraw = true;
          try { if (origDrawClick) origDrawClick.call(drawBtn, e); }
          finally { explicitDraw = false; }
          syncWarrenToggle();
        };
      }
      var densSel = more.querySelector('#warrenDensity');
      if (densSel) {
        var origDens = densSel.onchange;
        densSel.onchange = function (e) {
          if (warrenVisible()) {
            explicitDraw = true;
            try { if (origDens) origDens.call(densSel, e); }
            finally { explicitDraw = false; }
          } else if (typeof warrenState !== 'undefined') {
            warrenState.density = densSel.value;
            if (typeof warrenSaveDrawPrefs === 'function') warrenSaveDrawPrefs();
          }
          syncWarrenToggle();
        };
      }
      moreBtn.onclick = function () {
        more.hidden = !more.hidden;
        moreBtn.setAttribute('aria-expanded', String(!more.hidden));
      };
      actions.innerHTML = '';
      if (refresh) actions.appendChild(refresh);
      actions.appendChild(toggle);
      actions.appendChild(moreBtn);
      actions.parentNode.insertBefore(more, actions.nextSibling);
    }
    /* chips com affordance de rolagem */
    var quick = panel.querySelector('.warren-quick');
    if (quick && !quick.parentNode.classList.contains('fg-quick-wrap')) {
      var wrap = document.createElement('div');
      wrap.className = 'fg-quick-wrap';
      quick.parentNode.insertBefore(wrap, quick);
      wrap.appendChild(quick);
      var hint = document.createElement('span');
      hint.className = 'fg-quick-hint';
      hint.setAttribute('aria-hidden', 'true');
      hint.textContent = '›';
      wrap.appendChild(hint);
    }
    fixWarrenText(panel);
    syncWarrenToggle();
  }
  if (typeof renderWarrenPanel === 'function') {
    var origRenderWarren = renderWarrenPanel;
    renderWarrenPanel = function (panel) {
      origRenderWarren(panel);
      postWarrenPanel(panel);
    };
  }
  if (typeof selectTicker === 'function') {
    var origSelectTicker = selectTicker;
    selectTicker = function () {
      var r = origSelectTicker.apply(this, arguments);
      if (r && r.then) r.then(function () { enforceWarrenVisibility(); });
      return r;
    };
  }
  if (typeof applyTf === 'function') {
    var origApplyTf = applyTf;
    applyTf = function () {
      var r = origApplyTf.apply(this, arguments);
      setTimeout(enforceWarrenVisibility, 0);
      return r;
    };
  }

  /* ---------- 3) Radar compacto ---------- */
  if (typeof moverRowHtml === 'function') {
    moverRowHtml = function (r, i) {
      var ch = r.changePct;
      return '<button class="radar-row' + (r.ticker === state.ticker ? ' on' : '') +
        '" data-radar-t="' + esc(r.ticker) + '" title="Abrir ' + esc(r.ticker) +
        ' no gráfico"><span class="r1"><span class="rank">' + (i + 1) +
        '</span><span class="tk">' + esc(r.ticker) + '</span>' +
        '<span class="pr">R$ ' + numBR(r.price, 2) +
        '<span class="chg" style="color:' + (ch >= 0 ? '#16C784' : '#FF3B5C') +
        '">' + pctBR(ch) + '</span></span></span>' +
        '<span class="why">' + moneyBR(r.finVol) + ' hoje' +
        (r.relVol != null ? ' · ' + numBR(r.relVol, 1) + '× média 20d'
          : ' · sem média 20d') + '</span></button>';
    };
  }
  function syncRadarChrome(fullMeta) {
    if (typeof state === 'undefined' || !state.radar) return;
    var R = state.radar, tab = R.tab;
    var note = $('radarNote');
    if (note) note.textContent = radarNote(tab);
    var liqBox = $('radarLiqBox'), movBox = $('radarMovMinBox');
    if (liqBox) liqBox.hidden = tab === 'mov' || tab === 'all';
    if (movBox) movBox.hidden = tab !== 'mov';
    /* meta em 1 linha; metodologia completa no Como funciona */
    var meta = $('radarMeta'), how = $('radarHow');
    if (meta && fullMeta) {
      if (how) how.textContent = fullMeta;
      if (tab === 'mov' && R.mov && R.mov.rows) {
        meta.textContent = 'Atualizado ' +
          new Date(R.mov.at).toLocaleTimeString('pt-BR',
            { hour: '2-digit', minute: '2-digit' }) +
          ' · ' + R.mov.rows.length + ' papéis';
      } else if (R.data) {
        meta.textContent = '' +
          new Date(R.data.generatedAt).toLocaleString('pt-BR',
            { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) +
          ' · ' + R.data.rows.length + ' papéis';
      } else {
        meta.textContent = fullMeta.length > 90
          ? fullMeta.slice(0, 90) + '…' : fullMeta;
      }
      meta.title = fullMeta;
    }
    /* contador + chips removíveis */
    var chips = radarChips({ tab: tab, q: R.q, liq: R.liq,
      movMin: R.mov ? R.mov.minFin : 0, maxPrice: R.maxPrice });
    var btn = $('radarCtlToggle');
    if (btn) btn.textContent = 'Filtros' + (chips.length ? ' (' + chips.length + ')' : '');
    var box = $('radarChips');
    if (box) {
      box.innerHTML = chips.map(function (c) {
        return '<button type="button" class="fg-chip" data-chip="' + c.id +
          '" title="Remover filtro">' + esc(c.label) + ' <span aria-hidden="true">✕</span></button>';
      }).join('');
      box.querySelectorAll('[data-chip]').forEach(function (b) {
        b.onclick = function () {
          var id = b.dataset.chip;
          if (id === 'q') { R.q = ''; var s = $('radarSearch'); if (s) s.value = ''; }
          if (id === 'liq') { R.liq = 0; var l = $('radarLiq'); if (l) l.value = '0'; }
          if (id === 'movMin') { R.mov.minFin = 0; var m = $('radarMovMin'); if (m) m.value = '0'; }
          if (id === 'maxPrice') { R.maxPrice = 20; var p = $('radarMaxPrice'); if (p) p.value = '20'; }
          if (typeof savePrefs === 'function') savePrefs();
          if (typeof syncCtlIndicators === 'function') syncCtlIndicators();
          renderRadarModule();
        };
      });
    }
  }
  if (typeof renderRadarModule === 'function') {
    var origRenderRadar = renderRadarModule;
    renderRadarModule = function () {
      origRenderRadar();
      var meta = $('radarMeta');
      syncRadarChrome(meta ? meta.textContent : '');
    };
  }
  var howBtn = $('radarHowBtn');
  if (howBtn) howBtn.onclick = function () {
    var how = $('radarHow');
    if (!how) return;
    how.hidden = !how.hidden;
    howBtn.setAttribute('aria-expanded', String(!how.hidden));
  };
  /* selects de filtro disparam render oficial; chips acompanham */
  ['radarLiq', 'radarMovMin', 'radarMaxPrice', 'radarSearch'].forEach(function (id) {
    var el = $(id);
    if (el) el.addEventListener('change', function () {
      setTimeout(function () { syncRadarChrome(); }, 0);
    });
  });

  /* ---------- 4) ferramentas agrupadas e nomeadas ---------- */
  function railKey(btn) {
    return btn.dataset.toolcat ||
      (btn.hasAttribute('data-patterns') ? 'patterns' : '') ||
      btn.id || btn.dataset.tool || '';
  }
  function decorateRail() {
    var rail = $('toolrail');
    if (!rail) return;
    if (!$('fgRailToggle')) {
      var tgl = document.createElement('button');
      tgl.id = 'fgRailToggle';
      tgl.type = 'button';
      tgl.textContent = '☰';
      tgl.title = 'Ferramentas de desenho e análise — expandir com nomes';
      tgl.setAttribute('aria-label', 'Expandir ferramentas com nomes');
      tgl.setAttribute('aria-expanded', 'false');
      tgl.onclick = function () {
        var open = document.body.classList.toggle('rail-open');
        tgl.textContent = open ? '✕ Ferramentas' : '☰';
        tgl.setAttribute('aria-expanded', String(open));
        if (typeof resize === 'function') resize();
      };
      rail.insertBefore(tgl, rail.firstChild);
    }
    var seen = {};
    rail.querySelectorAll('.fg-rail-group').forEach(function (el) { el.remove(); });
    rail.querySelectorAll('.toolbtn').forEach(function (btn) {
      var key = railKey(btn);
      var short = TOOL_SHORT[key];
      if (short && !btn.querySelector('.fg-tool-name')) {
        var nm = document.createElement('span');
        nm.className = 'fg-tool-name';
        nm.textContent = short;
        btn.appendChild(nm);
      }
      var group = toolGroup(key);
      if (!seen[group]) {
        seen[group] = true;
        var label = document.createElement('div');
        label.className = 'fg-rail-group';
        label.textContent = group;
        var wrap = btn.closest('.railbtn-wrap') || btn;
        rail.insertBefore(label, wrap);
      }
    });
  }
  function decorateTfs() {
    var tfs = $('tfs');
    if (tfs) tfs.setAttribute('aria-label', 'Tempo de cada candle');
  }
  if (typeof buildControls === 'function') {
    var origBuildControls = buildControls;
    buildControls = function () {
      origBuildControls();
      decorateRail();
      decorateTfs();
      syncStatusBadge();
    };
  }
  var railEl = $('toolrail');
  if (railEl && typeof MutationObserver !== 'undefined') {
    var railTimer = null;
    new MutationObserver(function () {
      /* botão da agressão entra depois; nomeia sem loop infinito */
      var agg = $('aggRailBtn');
      var sm = $('smRailBtn');
      if ((agg && !agg.querySelector('.fg-tool-name')) ||
          (sm && !sm.querySelector('.fg-tool-name'))) {
        clearTimeout(railTimer);
        railTimer = setTimeout(decorateRail, 0);
      }
    }).observe(railEl, { childList: true, subtree: true });
  }

  /* ---------- médias: legenda +N, Período, estratégias ---------- */
  if (typeof syncLegendToggle === 'function') {
    var origSyncLegend = syncLegendToggle;
    syncLegendToggle = function () {
      origSyncLegend();
      var leg = $('legend'), btn = $('legendToggle');
      if (!leg || !btn || btn.hidden) return;
      var open = document.body.classList.contains('legend-open');
      if (open) { btn.textContent = 'Recolher'; return; }
      var chips = Array.prototype.slice.call(
        leg.querySelectorAll('.legend-chip'));
      var hidden = chips.filter(function (c) {
        return c.offsetTop - leg.scrollTop >= leg.clientHeight - 6;
      });
      if (hidden.length) {
        var onlyInd = hidden.every(function (c) {
          return c.dataset.selKind === 'indicator';
        });
        btn.textContent = '+' + hidden.length + ' ' +
          (onlyInd ? (hidden.length === 1 ? 'indicador' : 'indicadores') : 'itens');
        btn.setAttribute('aria-label',
          'Expandir legenda: ' + hidden.length + ' item(ns) oculto(s)');
      } else {
        btn.textContent = 'Expandir';
      }
      btn.style.left = '';
    };
  }
  if (typeof renderRangeBar === 'function') {
    var origRangeBar = renderRangeBar;
    renderRangeBar = function () {
      origRangeBar();
      var bar = $('rangeBar');
      if (!bar || bar.querySelector('.fg-group-label')) return;
      var first = bar.querySelector('[data-range]');
      if (!first) return;
      var label = document.createElement('span');
      label.className = 'fg-group-label';
      label.textContent = 'Período';
      label.title = 'Janela mostrada no gráfico';
      bar.insertBefore(label, first);
    };
  }
  if (typeof renderStratPanel === 'function') {
    var origStratPanel = renderStratPanel;
    renderStratPanel = function (panel) {
      origStratPanel(panel);
      panel.querySelectorAll('[data-strat-add]').forEach(function (item) {
        if (item.dataset.fgDetails) return;
        item.dataset.fgDetails = '1';
        var def = typeof stratDef === 'function'
          ? stratDef(item.dataset.stratAdd) : null;
        if (!def || !def.description) return;
        var row = document.createElement('div');
        row.className = 'fg-strat-row';
        item.parentNode.insertBefore(row, item);
        row.appendChild(item);
        var det = document.createElement('button');
        det.type = 'button';
        det.className = 'fg-strat-details-btn';
        det.textContent = 'Detalhes';
        det.setAttribute('aria-expanded', 'false');
        var box = document.createElement('div');
        box.className = 'fg-strat-details';
        box.hidden = true;
        box.textContent = def.description;
        det.onclick = function (e) {
          e.stopPropagation();
          box.hidden = !box.hidden;
          det.setAttribute('aria-expanded', String(!box.hidden));
          det.textContent = box.hidden ? 'Detalhes' : 'Fechar';
        };
        row.appendChild(det);
        row.appendChild(box);
      });
    };
  }


  /* ---------- sistema por faixas: layout reconstruído ---------- */
  var moduleWasOpen = false, layoutInit = false;
  function layoutBands() {
    document.body.dataset.band = bandFor(innerWidth, innerHeight);
    var chartcol = $('chartcol'), chartBody = $('chartBody'), main = $('main');
    if (!chartcol || !chartBody || !main) return;
    /* legenda + selo fora da plotagem, em barra própria */
    var bar = $('fgLegendBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'fgLegendBar';
      chartcol.insertBefore(bar, chartBody);
    }
    var legend = $('legend'), legendToggle = $('legendToggle'), badge = $('delayBadge');
    if (legend && legend.parentNode !== bar) bar.appendChild(legend);
    if (legendToggle && legendToggle.parentNode !== bar) bar.appendChild(legendToggle);
    if (badge && badge.parentNode !== bar) bar.appendChild(badge);
    if (legend) { legend.style.left = ''; legend.style.top = ''; }
    /* faixa do Warren visível, com Ocultar sempre alcançável */
    var strip = $('fgWarrenStrip');
    if (!strip) {
      strip = document.createElement('div');
      strip.id = 'fgWarrenStrip';
      strip.innerHTML = '<span>✨ Análise do Warren visível no gráfico</span>' +
        '<button type="button" id="fgWarrenHide">Ocultar análise</button>';
      chartcol.insertBefore(strip, chartBody);
      strip.querySelector('#fgWarrenHide').onclick = function () {
        setWarrenShown(false);
      };
    }
    /* painéis de liquidez/estrutura/agressão em faixa, não sobre candles */
    var toolStrip = $('fgToolStrip');
    if (!toolStrip) {
      toolStrip = document.createElement('div');
      toolStrip.id = 'fgToolStrip';
      chartcol.insertBefore(toolStrip, chartBody);
    }
    ['liqPanel', 'structPanel', 'aggPanel', 'smPanel'].forEach(function (id) {
      var el = $(id);
      if (el && el.parentNode !== toolStrip) toolStrip.appendChild(el);
    });
    toolStrip.classList.toggle('on',
      ['liqPanel', 'structPanel', 'aggPanel', 'smPanel'].some(function (id) {
        var el = $(id); return el && !el.hidden;
      }));
    /* painel docked: empurra o gráfico, nunca cobre TF */
    var panel = $('sidePanel');
    if (panel) {
      panel.classList.add('fg-docked');
      panel.classList.toggle('fg-sheet', innerWidth <= 900);
      if (panel.parentNode !== main)
        main.insertBefore(panel, $('rightPanel'));
      panel.style.left = ''; panel.style.top = '';
      panel.style.width = ''; panel.style.maxHeight = '';
    }
    /* busca do Radar na mesma linha dos filtros */
    var radarBar = document.querySelector('.fg-radar-bar');
    var radarSearch = $('radarSearch');
    if (radarBar && radarSearch && radarSearch.parentNode !== radarBar)
      radarBar.insertBefore(radarSearch, radarBar.firstChild);
    var metaRow = document.querySelector('.fg-radar-meta');
    var chipsBox = $('radarChips');
    if (metaRow && chipsBox && chipsBox.parentNode !== metaRow)
      metaRow.insertBefore(chipsBox, $('radarHowBtn'));
    var newsSearch = $('newsSearch'), newsCtl = $('newsCtlToggle');
    if (newsSearch && newsCtl && !$('fgNewsBar')) {
      var newsBar = document.createElement('div');
      newsBar.id = 'fgNewsBar';
      newsBar.className = 'fg-news-bar';
      newsSearch.parentNode.insertBefore(newsBar, newsSearch);
      newsBar.appendChild(newsSearch);
      newsBar.appendChild(newsCtl);
    }
    var tabLabels = { radar: 'Dia', mov: 'Movimentação', sub: 'Baratas', all: 'Universo' };
    document.querySelectorAll('[data-radar-tab]').forEach(function (b) {
      if (tabLabels[b.dataset.radarTab]) b.textContent = tabLabels[b.dataset.radarTab];
    });
    syncWarrenToggle();
  }
  function panelModuleDance() {
    if (typeof state === 'undefined' || innerWidth <= 900) return;
    if (state.panel && !document.body.classList.contains('module-hidden')) {
      moduleWasOpen = true;
      if (typeof setModuleHidden === 'function')
        setModuleHidden(true, { persist: false });
    } else if (!state.panel && moduleWasOpen) {
      moduleWasOpen = false;
      if (typeof setModuleHidden === 'function')
        setModuleHidden(false, { persist: false });
    }
  }
  if (typeof buildControls === 'function') {
    var origBuild2 = buildControls;
    buildControls = function () {
      origBuild2();
      layoutBands();
      panelModuleDance();
    };
  }
  if (typeof renderPanel === 'function') {
    var origRenderPanel = renderPanel;
    renderPanel = function () { origRenderPanel(); layoutBands(); };
  }
  /* módulo: Radar é o padrão; recolhido abaixo de 1600px */
  function initModuleDefault() {
    if (layoutInit || typeof state === 'undefined' ||
        typeof setRightModule !== 'function') return;
    layoutInit = true;
    var q = new URLSearchParams(location.search).get('module');
    if (q === 'noticias' || q === 'radar' || q === 'posicoes') {
      setRightModule(q);
      return;
    }
    var savedMod = null, savedHidden = null;
    try {
      savedMod = localStorage.getItem('grafico-pro:modulo-direito');
      savedHidden = localStorage.getItem('grafico-pro:modulo-oculto');
    } catch (e) {}
    if (!savedMod) setRightModule('radar', { show: false });
    if (savedHidden == null && typeof setModuleHidden === 'function')
      setModuleHidden(innerWidth < 1600, { persist: false });
    if (typeof resize === 'function') resize();
  }
  /* menus ancorados ao botão, sempre dentro da janela, sem morto */
  function anchorMenus() {
    document.querySelectorAll('.popover:not([hidden]),.menu-pop').forEach(function (m) {
      var btnId = m.id === 'addMenu' ? 'addBtn' : m.id === 'helpPop' ? 'helpBtn'
        : m.id === 'workspaceMenu' ? 'workspaceBtn' : null;
      var btn = btnId ? $(btnId) : $('moreBtn');
      if (!btn) return;
      var r = btn.getBoundingClientRect();
      m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left)) + 'px';
      m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 6)) + 'px';
      m.style.right = 'auto'; m.style.bottom = 'auto';
    });
    var add = $('addMenu');
    if (add && !add.hidden) {
      var h = add.querySelector('h3');
      if (h) h.textContent = 'Módulos';
      add.querySelectorAll('[data-module="book"],[data-module="negocios"]')
        .forEach(function (el) { el.remove(); });
    }
    var more = document.querySelector('.menu-pop[data-more]');
    if (more) {
      more.querySelectorAll('[data-more-target]').forEach(function (b) {
        var target = $(b.dataset.moreTarget);
        if (target && getComputedStyle(target).display !== 'none' &&
            target.getBoundingClientRect().width > 0) b.remove();
      });
    }
    var results = $('results');
    var search = $('search');
    if (results && !results.hidden && search) {
      var sr = search.getBoundingClientRect();
      results.style.position = 'fixed';
      results.style.left = Math.max(8, Math.min(innerWidth - 388, sr.left)) + 'px';
      results.style.top = (sr.bottom + 6) + 'px';
      results.style.width = Math.min(380, innerWidth - 16) + 'px';
    }
  }
  if (typeof MutationObserver !== 'undefined') {
    var menuTimer = null;
    new MutationObserver(function () {
      clearTimeout(menuTimer);
      menuTimer = setTimeout(function () { anchorMenus(); layoutBands(); }, 0);
    }).observe(document.body, { childList: true, subtree: false,
      attributes: true, attributeFilter: ['hidden'] });
  }
  window.addEventListener('resize', function () {
    document.body.dataset.band = bandFor(innerWidth, innerHeight);
    layoutBands();
    syncStatusBadge();
  });

  /* primeira pintura do layout por faixas */
  layoutBands();
  decorateRail();
  decorateTfs();
  setTimeout(initModuleDefault, 0);
  setTimeout(initModuleDefault, 900);
  if (typeof renderRangeBar === 'function') renderRangeBar();
  syncRadarChrome();
  enforceWarrenVisibility();
})(typeof window !== 'undefined' ? window : this);
