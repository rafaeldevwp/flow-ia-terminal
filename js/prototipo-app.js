/* Protótipo da casca do app: reaproveita integralmente o terminal
   oficial (gráfico, módulos, dados e estado) e só reorganiza a
   moldura ao redor do gráfico para avaliação visual. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  /* marca do app à esquerda do topo */
  var topbar = $('topbar');
  if (topbar && !$('protoBrand')) {
    var brand = document.createElement('div');
    brand.id = 'protoBrand';
    brand.innerHTML = '<span class="proto-mark" aria-hidden="true">∿</span>' +
      '<span class="proto-name">Flow.IA</span>' +
      '<span class="proto-chip">Protótipo</span>';
    topbar.insertBefore(brand, topbar.firstChild);
  }

  /* some com a faixa duplicada: preço sobe para o topo,
     papéis recentes descem para a barra do gráfico */
  var quote = $('quote'), badge = $('delayBadge');
  if (quote && topbar) topbar.insertBefore(quote, badge || null);
  var row2 = document.querySelector('#chartHead .row2');
  var tabs = $('assetTabs'), tabAdd = $('tabAdd');
  if (row2 && tabs) {
    row2.insertBefore(tabs, row2.firstChild);
    if (tabAdd) row2.insertBefore(tabAdd, tabs.nextSibling);
  }

  /* nomes curtos: título do módulo em uma linha só */
  var add = $('addBtn');
  if (add) add.textContent = '＋ Módulos';
  var titles = {
    '#rpNoticias .ttl': '📰 Notícias',
    '#rpRadar .ttl': '📡 Radar',
    '#rpPosicoes .ttl': '💼 Posições'
  };
  Object.keys(titles).forEach(function (sel) {
    var el = document.querySelector(sel);
    if (el) el.textContent = titles[sel];
  });

  /* volta para a versão oficial a partir do protótipo */
  var help = $('helpBtn');
  if (help && !$('protoOfficial')) {
    var back = document.createElement('a');
    back.id = 'protoOfficial';
    back.href = './';
    back.textContent = 'Versão oficial';
    back.title = 'Voltar para a v24 oficial';
    topbar.insertBefore(back, help);
  }

  /* divisão dos dias no Radar de Notícias: rótulo curto junto da
     linha esmaecida (o CSS desenha a linha). Na visão de um dia só,
     onde a lista não traz rótulo, entra um divisor discreto no topo
     dos eventos. Só apresentação do protótipo; dados intactos. */
  var DOW = { domingo: 'dom', segunda: 'seg', 'terça': 'ter',
    quarta: 'qua', quinta: 'qui', sexta: 'sex', 'sábado': 'sáb' };
  var MON = { janeiro: 'jan', fevereiro: 'fev', 'março': 'mar',
    abril: 'abr', maio: 'mai', junho: 'jun', julho: 'jul',
    agosto: 'ago', setembro: 'set', outubro: 'out',
    novembro: 'nov', dezembro: 'dez' };
  function shortDay(text) {
    var m = /(domingo|segunda|terça|quarta|quinta|sexta|sábado)(?:-feira)?,\s*(\d{1,2}) de ([a-zç]+)/i
      .exec(text || '');
    if (!m || !DOW[m[1].toLowerCase()] || !MON[m[3].toLowerCase()]) return '';
    return DOW[m[1].toLowerCase()] + ', ' + m[2] + ' ' +
      MON[m[3].toLowerCase()];
  }
  function decorateNewsDays() {
    var list = $('newsList');
    if (!list) return;
    var labels = list.querySelectorAll('.news-group-label');
    labels.forEach(function (el) {
      if (el.dataset.protoDay) return;
      el.dataset.protoDay = '1';
      var short = shortDay(el.textContent);
      if (short) el.textContent = short;
    });
    if (labels.length) return;
    var timeline = list.querySelector('.news-timeline');
    var head = document.querySelector('#newsSummary .news-day-head');
    if (!timeline || !head) return;
    var short = shortDay(head.textContent);
    if (!short) return;
    var div = document.createElement('div');
    div.className = 'news-group-label';
    div.dataset.protoDay = '1';
    div.textContent = (/^hoje/i.test(head.textContent.trim())
      ? 'hoje · ' : '') + short;
    timeline.insertBefore(div, timeline.firstChild);
  }
  var newsList = $('newsList'), newsSummary = $('newsSummary');
  if (window.MutationObserver && newsList) {
    var obs = new MutationObserver(decorateNewsDays);
    obs.observe(newsList, { childList: true, subtree: true });
    if (newsSummary)
      obs.observe(newsSummary, { childList: true, subtree: true });
  }
  decorateNewsDays();
})();
