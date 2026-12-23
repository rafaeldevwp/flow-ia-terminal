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
})();
