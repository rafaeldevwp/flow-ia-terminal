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

  /* linha esmaecida de virada de dia no gráfico: desenhada no mesmo
     canvas logo após cada redesenho oficial, então acompanha pan/zoom
     e não captura toque/clique. Intradiário marca o pregão; diário
     marca a semana e semanal marca o mês, ainda mais sutis. */
  var SP_FMT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
    day: '2-digit', weekday: 'short' });
  function spParts(t) {
    var o = {};
    SP_FMT.formatToParts(new Date(t * 1000)).forEach(function (p) {
      o[p.type] = p.value; });
    return o;
  }
  function boundaryKey(p, tf) {
    if (tf === '15m' || tf === '30m' || tf === '60m')
      return p.year + '-' + p.month + '-' + p.day;
    if (tf === '1wk') return p.year + '-' + p.month;
    /* diário: segunda-feira da semana */
    var d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day));
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }
  function drawDayLines() {
    if (!geom || !state.bars.length) return;
    var tf = state.tf;
    if (['15m', '30m', '60m', '1d', '1wk'].indexOf(tf) < 0) return;
    var intraday = tf !== '1d' && tf !== '1wk';
    var TD = themeDerived();
    var bounds = [];
    var prev = geom.start > 0
      ? boundaryKey(spParts(state.bars[geom.start - 1].t), tf) : null;
    for (var i = geom.start; i < geom.end; i++) {
      var p = spParts(state.bars[i].t), k = boundaryKey(p, tf);
      if (prev !== null && k !== prev) {
        var x = geom.X(i) - geom.step / 2;
        if (x > 0 && x < geom.plotW) bounds.push({ x: x, p: p });
      }
      prev = k;
    }
    ctx.save();
    ctx.strokeStyle = TD.dateText;
    ctx.lineWidth = 1;
    ctx.globalAlpha = intraday ? 0.34 : 0.18;
    ctx.beginPath();
    bounds.forEach(function (b) {
      var x = Math.round(b.x) + 0.5;
      ctx.moveTo(x, 0); ctx.lineTo(x, geom.mainH);
    });
    ctx.stroke();
    /* rótulo discreto do dia no topo, só quando há respiro */
    ctx.fillStyle = TD.dateText;
    ctx.font = '600 9.5px Inter,sans-serif';
    ctx.textAlign = 'left';
    var labels = 0;
    bounds.forEach(function (b, idx) {
      var nextX = idx + 1 < bounds.length ? bounds[idx + 1].x : geom.plotW;
      var prevX = idx > 0 ? bounds[idx - 1].x : 0;
      if (intraday && Math.min(nextX - b.x, b.x - prevX) < 42) return;
      if (tf === '1d' && +b.p.day > 7) return;
      if (tf === '1wk' && (+b.p.month - 1) % 3 !== 0) return;
      if (b.x > geom.plotW - 34) return;
      var mon = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul',
        'ago', 'set', 'out', 'nov', 'dez'][+b.p.month - 1];
      ctx.globalAlpha = intraday ? 0.62 : 0.45;
      ctx.fillText(intraday ? (+b.p.day) + ' ' + mon : mon,
        b.x + 4, 12);
      labels++;
    });
    ctx.restore();
    window.__protoDayLinesInfo = {
      tf: tf, lines: bounds.length, labels: labels };
  }
  function installDayLines() {
    if (window.__protoDayLines) return;
    if (typeof draw !== 'function') return;
    window.__protoDayLines = true;
    var origDraw = draw;
    draw = function () {
      origDraw();
      try { drawDayLines(); } catch (e) { /* nunca quebra o gráfico */ }
    };
    draw();
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', installDayLines);
  else installDayLines();
  window.addEventListener('load', installDayLines);
})();
