import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const load = (p) => {
  const m = { exports: {} };
  const fakeRequire = () => globalThis.LabIndicators;
  new Function('module', 'exports', 'window', 'globalThis', 'require',
    fs.readFileSync(new URL(p, import.meta.url), 'utf8'))(
    m, m.exports, globalThis, globalThis, fakeRequire);
  return m.exports;
};
globalThis.LabIndicators = load('../js/vendor/indicators.js');
globalThis.LabStrategies = load('../js/vendor/strategies.js');
globalThis.LabEngine = load('../js/vendor/engine.js');
const bt = load('../js/modules/26-backtest.js');

const DAY = 86400;
function bars(list) {
  return list.map((x, i) => ({ t: 1700000000 + i * DAY,
    o: x[0], h: x[1], l: x[2], c: x[3], v: 100000 }));
}
function stratAt(idx, sig) {
  return { id: 'teste', signal: (ctx, i) => (i === idx ? sig : null) };
}
const base = { capital: 100000, sizingMode: 'qty', qty: 100,
  costs: { fixed: 0, pct: 0, emolPct: 0 }, slippageBps: 0 };

test('anti-lookahead: sinal em t entra na abertura de t+1', () => {
  const b = bars([[10,10,10,10],[10,11,10,11],[20,21,20,21],[21,22,21,22]]);
  const r = bt.runMoney(b, stratAt(0, { side: 1, stop: 9, targetR: 2, maxBars: 5 }),
    { ...base });
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].entryIdx, 1);
  assert.equal(r.trades[0].entry, 10); // abertura de t+1, não fechamento do sinal
});

test('gap pelo stop sai na abertura, não no nível', () => {
  const b = bars([[10,10,10,10],[10,10.5,9.8,10.2],[7,7.5,6.5,7],[7,7,7,7]]);
  const r = bt.runMoney(b, stratAt(0, { side: 1, stop: 9, targetR: 2, maxBars: 5 }),
    { ...base });
  assert.equal(r.trades[0].reason, 'stop');
  assert.equal(r.trades[0].exit, 7);
  assert.ok(r.trades[0].net < -200);
});

test('stop+alvo mesmo candle: stop primeiro e ambíguo', () => {
  const b = bars([[10,10,10,10],[10,13,8,12],[12,12,12,12]]);
  const r = bt.runMoney(b, stratAt(0, { side: 1, stop: 9, targetR: 2, maxBars: 5 }),
    { ...base });
  assert.equal(r.trades[0].reason, 'stop');
  assert.equal(r.trades[0].ambiguous, true);
  assert.equal(r.metrics.ambiguous, 1);
});

test('custos conferidos à mão', () => {
  // compra 100 @10, alvo 12: bruto 200; custos: fixa 5 + (0,03+0,03)% por ordem
  // entrada: 5 + 1000*0,0006=5,60 ; saída: 5 + 1200*0,0006=5,72 ; total 11,32
  const b = bars([[10,10,10,10],[10,10.4,9.9,10.2],[11,12.1,10.8,12],[12,12,12,12]]);
  const r = bt.runMoney(b, stratAt(0, { side: 1, stop: 9, targetR: 2, maxBars: 5 }),
    { ...base, costs: { fixed: 5, pct: 0.03, emolPct: 0.03 } });
  assert.equal(r.trades[0].reason, 'alvo');
  assert.ok(Math.abs(r.trades[0].gross - 200) < 1e-9);
  assert.ok(Math.abs(r.trades[0].costs - 11.32) < 1e-9);
  assert.ok(Math.abs(r.trades[0].net - 188.68) < 1e-9);
});

test('slippage adverso na entrada e no stop, não no alvo', () => {
  const b = bars([[10,10,10,10],[10,12.2,9.9,12],[12,12,12,12]]);
  const r = bt.runMoney(b, stratAt(0, { side: 1, stop: 9, targetR: 2, maxBars: 5 }),
    { ...base, slippageBps: 100 }); // 1%
  assert.ok(Math.abs(r.trades[0].entry - 10.1) < 1e-9);
  assert.ok(Math.abs(r.trades[0].exit - 12.1) < 1e-9); // alvo sem slippage
});

test('limite só cruza range e nunca no candle do sinal', () => {
  const b = bars([[10,10,9.4,10],[10,10.2,9.9,10.1],[10,10.2,9.4,10],[11,12,10.5,12]]);
  const r = bt.runMoney(b, stratAt(0, { side: 1, stop: 8.5, targetR: 2, maxBars: 5 }),
    { ...base, entryType: 'limite', limitOffsetPct: 5, limitValidBars: 5 });
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].entryIdx, 2); // limite 9,50 cruzado só no candle 2
  assert.equal(r.trades[0].entry, 9.5);
});

test('só comprado por padrão; vendido só com allowShort', () => {
  const b = bars([[10,10,10,10],[10,10,9,9.5],[9,9.5,8,8.5],[8,8,8,8]]);
  const s = stratAt(0, { side: -1, stop: 11, targetR: 1, maxBars: 5 });
  assert.equal(bt.runMoney(b, s, { ...base }).trades.length, 0);
  assert.equal(bt.runMoney(b, s, { ...base, allowShort: true }).trades.length, 1);
});

test('posição aberta no fim fecha forçada no último fechamento', () => {
  const b = bars([[10,10,10,10],[10,10.5,9.9,10.4],[10.4,10.8,10.2,10.6]]);
  const r = bt.runMoney(b, stratAt(0, { side: 1, stop: 9, targetR: 5, maxBars: 50 }),
    { ...base });
  assert.equal(r.trades[0].reason, 'fim');
  assert.equal(r.trades[0].forced, true);
  assert.equal(r.trades[0].exit, 10.6);
});

test('reprodutibilidade e hash estável', () => {
  const b = bars(Array.from({ length: 60 }, (_, i) => {
    const p = 10 + Math.sin(i / 5); return [p, p + 0.3, p - 0.3, p + 0.1];
  }));
  const s = globalThis.LabStrategies.STRATEGIES.find(x => x.id === 'trap');
  const cfg = { ...base, params: globalThis.LabStrategies.defaultParams(s) };
  const r1 = bt.runMoney(b, s, cfg);
  const r2 = bt.runMoney(b, s, cfg);
  assert.equal(r1.hash, r2.hash);
  assert.deepEqual(r1.trades, r2.trades);
  const r3 = bt.runMoney(b, s, { ...cfg, slippageBps: 9 });
  assert.notEqual(r1.hash, r3.hash);
});

test('treino/teste sem vazamento: teste começa depois do treino', () => {
  const b = bars(Array.from({ length: 100 }, (_, i) => {
    const p = 10 + i * 0.05; return [p, p + 0.2, p - 0.2, p + 0.1];
  }));
  const s = { id: 'x', signal: (ctx, i) => (i % 10 === 0
    ? { side: 1, stopAtr: 1, targetR: 1, maxBars: 3 } : null) };
  const split = 69;
  const train = bt.runMoney(b, s, { ...base, fromIdx: 0, toIdx: split });
  const testR = bt.runMoney(b, s, { ...base, fromIdx: split + 1, toIdx: 99 });
  assert.ok(train.trades.every(t => t.exitIdx <= split));
  assert.ok(testR.trades.every(t => t.signalIdx > split));
});

test('grade de otimização e objetivo penalizado', () => {
  const combos = bt.gridCombos([
    { key: 'a', start: 1, end: 2, step: 0.5 },
    { key: 'b', start: 10, end: 20, step: 10 }]);
  assert.equal(combos.length, 6);
  const m = { netPct: 20, maxDDPct: -10, trades: 5 };
  assert.equal(bt.objective(m, 10), 20 - 5 - 10);
});

test('promovido à oficial v37: módulo, entradas e redirect', () => {
  const redirect = fs.readFileSync(
    new URL('../prototipo-backtest.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(
    new URL('../js/modules/26-backtest.js', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(redirect, /module.*backtest/, 'redirect abre o módulo');
  assert.match(html, /26-backtest\.js/, 'oficial carrega o módulo');
  assert.match(html, /00-migracao-v35\.js/, 'oficial carrega a migração');
  assert.doesNotMatch(html, /prototipo-backtest\.(css|js)/);
  assert.equal(fs.existsSync(new URL('../css/prototipo-backtest.css',
    import.meta.url)), false, 'css do protótipo removido');
  assert.equal(fs.existsSync(new URL('../js/prototipo-backtest.js',
    import.meta.url)), false, 'js do protótipo removido');
  assert.match(js, /flowgraph:backtest:/, 'chaves oficiais');
  assert.doesNotMatch(js, /localStorage\.setItem\('(?!flowgraph:backtest:)/);
  assert.doesNotMatch(js, /class="badge"|Backtest \(protótipo\)/,
    'sem selo de protótipo');
  assert.match(js, /data-bt-entry/, 'entrada trilho/celular');
  assert.match(js, /chartTickerTf/, 'vínculo papel/TF do gráfico');
  assert.match(css, /body\.bt-open #chartcol/, 'módulo encaixado');
});
