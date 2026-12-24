/* Núcleo do Radar B3 (sem DOM): ranking, filtros e formatação.
   Usado pela tela cheia (radar.html) e pelo módulo embutido no bloco
   direito do Gráfico Pro — uma regra só, sem divergência entre telas.
   Funciona no browser e no Node (testes). */
(function (global) {
  'use strict';

  var WEIGHT_DEFS = [
    ['trend', 'Tendência', 25],
    ['momentum', 'Momentum', 20],
    ['volume', 'Volume', 15],
    ['breakout', 'Rompimento', 15],
    ['flow', 'Flow.IA', 15],
    ['liquidity', 'Liquidez', 10]
  ];

  function defaultWeights() {
    var w = {};
    WEIGHT_DEFS.forEach(function (d) { w[d[0]] = d[2]; });
    return w;
  }

  /* Score 0-100: média ponderada dos componentes gravados no snapshot. */
  function scoreOf(row, weights) {
    var c = row && row.metrics && row.metrics.components;
    if (!c) return null;
    var w = weights || defaultWeights(), s = 0, tot = 0;
    WEIGHT_DEFS.forEach(function (d) {
      var peso = +w[d[0]] || 0;
      s += (c[d[0]] || 0) * peso;
      tot += peso;
    });
    return tot ? s / tot : 0;
  }

  function typeLabel(row) {
    var map = {
      stock: 'Ação', unit: 'Unit', fii: 'FII', etf: 'ETF', bdr: 'BDR',
      'fi-agro': 'FI-Agro', 'fi-infra': 'FI-Infra', fip: 'FIP', fidc: 'FIDC'
    };
    return map[row.subType || row.type] || row.type || '—';
  }

  function fmtMoney(v) {
    if (v == null) return '—';
    if (v >= 1e9) return 'R$ ' + (v / 1e9).toFixed(1) + ' bi';
    if (v >= 1e6) return 'R$ ' + (v / 1e6).toFixed(1) + ' mi';
    if (v >= 1e3) return 'R$ ' + (v / 1e3).toFixed(0) + ' mil';
    return 'R$ ' + v.toFixed(0);
  }

  function fmtPrice(v) {
    return v == null ? '—' : 'R$ ' + Number(v).toFixed(2).replace('.', ',');
  }

  function sortValue(row, key) {
    if (key === 'score') return row._score;
    if (key === 'ticker') return row.ticker;
    if (key === 'price') return row.metrics ? row.metrics.price : row.brapiClose;
    if (key === 'change') return row.metrics ? row.metrics.changePct : row.brapiChange;
    return row.metrics ? row.metrics[key] : null;
  }

  /* Filtra e ordena o universo. opts: {tab:'radar'|'sub'|'all', q, type,
     sector, liq (R$/dia mínimo), maxPrice (aba sub), weights,
     sortKey, sortDir}. Não altera as linhas além de gravar _score. */
  function filterRows(data, opts) {
    opts = opts || {};
    var tab = opts.tab || 'radar';
    var q = String(opts.q || '').trim().toLowerCase();
    var liq = +opts.liq || 0;
    var maxP = +opts.maxPrice || Infinity;
    var weights = opts.weights || defaultWeights();
    var rows = (data && data.rows || []).filter(function (r) {
      if (q && !(r.ticker.toLowerCase().indexOf(q) >= 0 ||
          (r.name || '').toLowerCase().indexOf(q) >= 0)) return false;
      if (opts.type && (r.subType || r.type) !== opts.type) return false;
      if (opts.sector && r.sector !== opts.sector) return false;
      if (tab !== 'all') {
        if (!r.metrics || r.metrics.anomaly) return false;
        if ((r.metrics.finVol20 || 0) < liq) return false;
        if (tab === 'sub' && r.metrics.price > maxP) return false;
      }
      return true;
    });
    rows.forEach(function (r) { r._score = scoreOf(r, weights); });
    var key = opts.sortKey || 'score';
    var dir = opts.sortDir == null ? -1 : opts.sortDir;
    rows.sort(function (a, b) {
      var va = sortValue(a, key), vb = sortValue(b, key);
      if (va == null) return 1;
      if (vb == null) return -1;
      return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir;
    });
    return rows;
  }

  /* Agrupa por setor, setores ordenados pelo melhor score do grupo. */
  function groupBySector(rows) {
    var bySec = {};
    (rows || []).forEach(function (r) {
      var k = r.sector || 'Sem setor na fonte';
      (bySec[k] = bySec[k] || []).push(r);
    });
    return Object.keys(bySec)
      .sort(function (a, b) {
        return ((bySec[b][0] && bySec[b][0]._score) || 0) -
               ((bySec[a][0] && bySec[a][0]._score) || 0);
      })
      .map(function (sec) { return { sector: sec, rows: bySec[sec] }; });
  }


  /* ---------- Movimentação do dia (brapi /api/quote/list) ----------
     Uma chamada traz o mercado inteiro: preço, variação % do dia e
     quantidade negociada. Volume financeiro do dia é ESTIMADO
     (preço atual x quantidade), declarado na tela. Volume relativo
     compara esse financeiro com a média de 20d do snapshot do Radar.
     Anomalia (|variação| > 35%, típico de evento societário) e
     índice disfarçado (preço > R$ 10 mil) ficam fora, contados. */
  var MOVER_SORTS = [
    ['altas', 'Maiores altas'],
    ['baixas', 'Maiores baixas'],
    ['finvol', 'Volume financeiro'],
    ['relvol', 'Volume relativo']
  ];
  function parseMovers(stocks, finVol20ByTicker) {
    var rows = [], anomalies = 0, semDados = 0;
    (stocks || []).forEach(function (x) {
      if (!x || !x.stock) return;
      var price = +x.close, chg = +x.change, qty = +x.volume;
      if (!(price > 0) || !isFinite(chg) || !(qty > 0)) { semDados++; return; }
      if (price > 10000 || Math.abs(chg) > 35) { anomalies++; return; }
      var finVol = price * qty;
      var base = finVol20ByTicker ? finVol20ByTicker[x.stock] : null;
      rows.push({
        ticker: x.stock, name: x.name || '', type: x.type || '',
        subType: x.subType || x.type || '', sector: x.sector || '',
        price: price, changePct: chg, qty: qty, finVol: finVol,
        relVol: base > 0 ? finVol / base : null
      });
    });
    return { rows: rows, anomalies: anomalies, semDados: semDados,
             total: (stocks || []).length };
  }
  function rankMovers(rows, opts) {
    opts = opts || {};
    var sort = opts.sort || 'altas';
    var minFin = +opts.minFin || 0;
    var q = String(opts.q || '').trim().toLowerCase();
    var out = (rows || []).filter(function (r) {
      if (r.finVol < minFin) return false;
      if (q && !(r.ticker.toLowerCase().indexOf(q) >= 0 ||
          (r.name || '').toLowerCase().indexOf(q) >= 0)) return false;
      return true;
    });
    var key = { altas: 'changePct', baixas: 'changePct',
                finvol: 'finVol', relvol: 'relVol' }[sort] || 'changePct';
    var dir = sort === 'baixas' ? 1 : -1;
    out.sort(function (a, b) {
      var va = a[key], vb = b[key];
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va - vb) * dir || (b.finVol - a.finVol);
    });
    return out;
  }

  var api = {
    WEIGHT_DEFS: WEIGHT_DEFS,
    defaultWeights: defaultWeights,
    scoreOf: scoreOf,
    typeLabel: typeLabel,
    fmtMoney: fmtMoney,
    fmtPrice: fmtPrice,
    filterRows: filterRows,
    groupBySector: groupBySector,
    MOVER_SORTS: MOVER_SORTS,
    parseMovers: parseMovers,
    rankMovers: rankMovers
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RadarCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
