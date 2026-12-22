import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterRows, groupBySector, scoreOf } from '../js/modules/radar.js';
import { applyTrade, createPaper, equity, positionSummary } from '../js/modules/boleta.js';
import { detectPatterns } from '../js/modules/patterns.js';
import { evaluateStrategy } from '../js/modules/strategies.js';

const row = (ticker, score, extra = {}) => ({
  ticker, name: ticker + ' SA', sector: extra.sector || 'Bancos',
  type: 'stock', subType: extra.subType,
  metrics: { price: extra.price ?? 10, changePct: 1, finVol20: extra.finVol20 ?? 5e6,
    anomaly: !!extra.anomaly,
    components: { trend: score, momentum: score, volume: score,
                  breakout: score, flow: score, liquidity: score } },
});

test('radar: score ponderado, filtro e ordenação', () => {
  assert.equal(scoreOf(row('AAA3', 80)), 80);
  const data = { rows: [row('BBB3', 50), row('AAA3', 90),
    row('CCC3', 99, { anomaly: true }), row('DDD3', 95, { finVol20: 10 })] };
  assert.deepEqual(filterRows(data, { liq: 1e6 }).map((r) => r.ticker), ['AAA3', 'BBB3']);
  assert.deepEqual(filterRows(data, { q: 'bbb' }).map((r) => r.ticker), ['BBB3']);
  assert.equal(groupBySector(filterRows(data, {}))[0].sector, 'Bancos');
});

test('boleta paper: compra, média, venda com realizado e erros honestos', () => {
  let paper = createPaper();
  let res = applyTrade(paper, { ticker: 'PETR4', side: 'buy', qty: 100, price: 40 });
  assert.ok(res.paper); paper = res.paper;
  res = applyTrade(paper, { ticker: 'PETR4', side: 'buy', qty: 100, price: 42 });
  paper = res.paper;
  assert.equal(paper.positions.PETR4.avg, 41);
  assert.equal(positionSummary(paper, 'PETR4', 43).pnl, 400);
  res = applyTrade(paper, { ticker: 'PETR4', side: 'sell', qty: 200, price: 43 });
  paper = res.paper;
  assert.equal(paper.realized, 400);
  assert.equal(paper.cash, 100400);
  assert.equal(equity(paper, {}), 100400);
  assert.match(applyTrade(paper, { ticker: 'PETR4', side: 'sell', qty: 1, price: 43 }).error,
               /sem short/);
  assert.match(applyTrade(paper, { ticker: 'PETR4', side: 'buy', qty: 999999, price: 43 }).error,
               /insuficiente/);
  assert.match(applyTrade(paper, { ticker: 'PETR4', side: 'buy', qty: 100, price: null }).error,
               /sem preço/);
});

test('stubs honestos: padrões e estratégias não inventam sinal', () => {
  assert.deepEqual(detectPatterns([], '60m'), []);
  assert.deepEqual(evaluateStrategy(null, [], '60m').signals, []);
});
