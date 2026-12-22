import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bollinger, computeAll, ema, macd, makeInstance, rsi, sma, vwap,
} from '../js/modules/indicators.js';
import {
  createDrawing, fibPrices, hitTest, measureInfo, moveDrawing, movePoint,
} from '../js/modules/drawings.js';
import { indexToTime, timeToIndex } from '../js/modules/chart.js';

const bars = Array.from({ length: 60 }, (_, i) => ({
  t: 1700000000 + i * 3600, o: 10 + i * 0.1, h: 10.2 + i * 0.1,
  l: 9.8 + i * 0.1, c: 10.1 + i * 0.1, v: 1000 + i,
}));

test('sma/ema/bollinger', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  const e = ema([10, 10, 10, 10], 3);
  assert.equal(e[0], null); assert.equal(e[3], 10);
  const b = bollinger([10, 10, 10, 10, 10], 5, 2);
  assert.equal(b.mid[4], 10); assert.equal(b.upper[4], 10); assert.equal(b.lower[4], 10);
});

test('rsi em alta contínua tende a 100; macd e vwap têm forma certa', () => {
  const values = bars.map((b) => b.c);
  assert.equal(rsi(values, 14).at(-1), 100);
  const m = macd(values);
  assert.equal(m.line.length, values.length);
  assert.ok(m.hist.some((v) => v != null));
  const v = vwap(bars, '60m');
  assert.ok(v.every((x) => x == null || x > 0));
});

test('computeAll respeita visibilidade e instância configurável', () => {
  const a = makeInstance('ema', { period: 9, color: '#fff' });
  const b = makeInstance('rsi'); b.visible = false;
  const out = computeAll([a, b], bars, '60m');
  assert.ok(out.has(a.uid)); assert.ok(!out.has(b.uid));
  assert.equal(out.get(a.uid).lines[0].values.length, bars.length);
});

test('fibonacci: níveis entre os dois pontos', () => {
  const d = createDrawing('fib', [{ t: 0, p: 100 }, { t: 10, p: 50 }]);
  const levels = fibPrices(d);
  assert.equal(levels[0].price, 100);
  assert.equal(levels.at(-1).price, 50);
  assert.ok(Math.abs(levels.find((l) => l.level === 0.618).price - 69.1) < 1e-9);
});

test('medida, mover desenho e mover ponto', () => {
  const d = createDrawing('measure', [{ t: 0, p: 100 }, { t: 7200, p: 110 }]);
  const info = measureInfo(d, 3600);
  assert.equal(info.diff, 10); assert.equal(info.pct, 10); assert.equal(info.bars, 2);
  assert.equal(moveDrawing(d, 3600, 5).points[0].p, 105);
  assert.equal(movePoint(d, 1, { t: 9, p: 99 }).points[1].p, 99);
  assert.equal(d.points[1].p, 110); /* não muta o original */
});

test('hitTest: corpo, ponto e horizontal', () => {
  const geom = { x: (t) => t * 10, y: (p) => 200 - p, width: 500 };
  const trend = createDrawing('trend', [{ t: 0, p: 100 }, { t: 10, p: 100 }]);
  assert.equal(hitTest(trend, 50, 100, geom).part, 'body');
  assert.equal(hitTest(trend, 0, 100, geom).part, 'point');
  assert.equal(hitTest(trend, 50, 150, geom), null);
  const h = createDrawing('hline', [{ t: 3, p: 80 }]);
  assert.equal(hitTest(h, 400, 120, geom).part, 'body');
  const rect = createDrawing('rect', [{ t: 0, p: 100 }, { t: 10, p: 50 }]);
  assert.equal(hitTest(rect, 50, 100, geom).part, 'body'); /* borda superior */
  assert.equal(hitTest(rect, 50, 125, geom), null);         /* miolo não arrasta */
});

test('timeToIndex/indexToTime interpolam e extrapolam', () => {
  assert.equal(timeToIndex(bars, bars[10].t, 3600), 10);
  assert.equal(timeToIndex(bars, bars[10].t + 1800, 3600), 10.5);
  assert.equal(indexToTime(bars, 10, 3600), bars[10].t);
});
