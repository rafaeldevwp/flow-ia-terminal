import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const sandbox = { console, Intl, Map, Set };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(
  fs.readFileSync(new URL('js/prototipo-paper-macd.js', root), 'utf8'),
  sandbox, { filename: 'prototipo-paper-macd.js' });
const C = sandbox.PaperMacdCore;

/* série sintética determinística: oscilação + alta final gera
   cruzamento MACD no último fecho (23/12/2026) com varredura
   sell-side conhecida dentro da janela de 12 candles */
function series(extra = []) {
  const n = 400, end = Date.UTC(2026, 11, 23, 13) / 1000, bars = [];
  for (let i = 0; i < n; i++) {
    let p = 80 + 3 * Math.sin(i / 20 * 2 * Math.PI) - i * 0.02;
    if (i >= n - 4) p += (i - (n - 4) + 1) * 0.015 * 80;
    bars.push({ t: end - (n - 1 - i) * 86400, o: p, h: p * 1.008,
      l: p * 0.992, c: p * 1.002, v: 1e6 });
  }
  extra.forEach((b, k) => bars.push({
    t: end + (k + 5) * 86400, v: 1e6, ...b }));
  return bars;
}

test('regra congelada: parâmetros e hash estáveis', () => {
  assert.deepEqual([...C.RULE.macd], [12, 26, 9]);
  assert.equal(C.RULE.stopAtr, 1.5);
  assert.equal(C.RULE.targetR, 2);
  assert.equal(C.RULE.maxBars, 30);
  assert.equal(C.RULE.sweepWindow, 12);
  assert.equal(C.RULE.universe.length, 20);
  assert.match(C.RULE_HASH, /^[0-9a-f]{8}$/);
});

test('parseNumBR: vírgula, milhar e inválido', () => {
  assert.equal(C.parseNumBR('500,00'), 500);
  assert.equal(C.parseNumBR('1.234,56'), 1234.56);
  assert.equal(C.parseNumBR('50.000'), 50000);
  assert.ok(Number.isNaN(C.parseNumBR('abc')));
});

test('candle null do Yahoo é descartado, não quebra', () => {
  const bars = C.barsFromYahoo({ chart: { result: [{
    timestamp: [1, 2, 3],
    indicators: { quote: [{ open: [10, null, 11], high: [11, null, 12],
      low: [9, null, 10], close: [10.5, null, 11.5],
      volume: [100, null, 100] }] } }] } });
  assert.equal(bars.length, 2);
});

test('só candle diário fechado: candle de hoje em formação fora', () => {
  const now = Date.UTC(2026, 11, 28, 15); /* 12h SP */
  const bars = [
    { t: Date.UTC(2026, 11, 23, 13) / 1000, o: 10, h: 11, l: 9, c: 10 },
    { t: Date.UTC(2026, 11, 28, 13) / 1000, o: 10, h: 11, l: 9, c: 10 }];
  assert.equal(C.closedBars(bars, now).length, 1);
  const after = Date.UTC(2026, 11, 28, 22); /* 19h SP */
  assert.equal(C.closedBars(bars, after).length, 2);
});

test('sinal no último fecho vira pendente, nunca fill retroativo', () => {
  const r = C.processTicker('TEST3', series());
  assert.equal(r.crossToday, true);
  assert.equal(r.sweepRecent, true);
  assert.ok(r.pending);
  assert.equal(r.pending.signalDate, '2026-12-23');
  assert.equal(r.open, null);
  assert.equal(r.closed.length, 0);
});

test('fill na abertura seguinte; alvo paga ~2R líquido de custos', () => {
  const base = C.processTicker('TEST3', series());
  const entryOpen = base.lastClose;
  const atr = base.pending.atr;
  const target = entryOpen * 1.0005 + 2 * 1.5 * atr;
  const r = C.processTicker('TEST3', series([
    { o: entryOpen, h: target * 1.01, l: entryOpen * 0.999,
      c: target }]));
  assert.equal(r.closed.length, 1);
  assert.equal(r.closed[0].reason, 'alvo');
  assert.equal(r.closed[0].entryDate, '2026-12-28');
  assert.ok(r.closed[0].netR > 1.8 && r.closed[0].netR < 2.05,
    'netR ' + r.closed[0].netR);
  assert.ok(r.closed[0].grossR > r.closed[0].netR);
});

test('gap atravessando stop sai na abertura, pior que -1R', () => {
  const base = C.processTicker('TEST3', series());
  const entryOpen = base.lastClose, atr = base.pending.atr;
  const gapOpen = entryOpen - 3 * atr;
  const r = C.processTicker('TEST3', series([
    { o: entryOpen, h: entryOpen * 1.001, l: entryOpen * 0.999,
      c: entryOpen },
    { o: gapOpen, h: gapOpen * 1.001, l: gapOpen * 0.999,
      c: gapOpen }]));
  assert.equal(r.closed.length, 1);
  assert.equal(r.closed[0].reason, 'stop');
  assert.equal(r.closed[0].rawExit, gapOpen);
  assert.ok(r.closed[0].netR < -1.5);
});

test('stop e alvo no mesmo candle: stop primeiro, ambíguo', () => {
  const base = C.processTicker('TEST3', series());
  const entryOpen = base.lastClose, atr = base.pending.atr;
  const r = C.processTicker('TEST3', series([
    { o: entryOpen, h: entryOpen + 4 * atr, l: entryOpen - 4 * atr,
      c: entryOpen }]));
  assert.equal(r.closed.length, 1);
  assert.equal(r.closed[0].reason, 'stop');
  assert.equal(r.closed[0].ambiguous, true);
});

test('sinal antes do início do paper não entra no resultado', () => {
  const bars = series();
  bars.forEach(b => { b.t -= 60 * 86400; });
  const r = C.processTicker('TEST3', bars);
  assert.equal(r.pending, null);
  assert.equal(r.closed.length, 0);
  assert.equal(r.funnel.macdSignals, 0);
});

test('CSV pt-BR com hash da regra e isolamento de escrita', () => {
  const r = C.processTicker('TEST3', series());
  const csv = C.toCsv([r]);
  assert.ok(csv.includes('pendente'));
  assert.ok(csv.includes(C.RULE_HASH));
  const js = fs.readFileSync(
    new URL('js/prototipo-paper-macd.js', root), 'utf8');
  assert.ok(js.includes("const LS = 'proto-paper-macd:'"));
  assert.ok(!js.includes("localStorage.setItem('flowgraph:"));
  const html = fs.readFileSync(
    new URL('prototipo-paper-macd.html', root), 'utf8');
  assert.ok(html.includes('sem ordem real'));
});
