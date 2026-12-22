import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  candleCountdown, fetchLive, liveProxyUrls, liveRoutes, mergeBars,
  parseBrapi, parseYahooChart, toWeekly, yahooChartUrl,
} from '../js/modules/data.js';

const yahoo = {
  chart: { result: [{
    meta: { symbol: 'PETR4.SA', regularMarketPrice: 41.2 },
    timestamp: [1000, 2000, 2000, 3000],
    indicators: { quote: [{ open: [10, 11, 11, null], high: [12, 11.5, 11.5, 13],
      low: [9, 10.5, 10.5, 12], close: [11, 11.2, 11.2, 12.5], volume: [100, 200, 200, 300] }] },
  }] },
};

test('parseYahooChart limpa nulos/duplicados e ordena', () => {
  const parsed = parseYahooChart(yahoo);
  assert.equal(parsed.symbol, 'PETR4.SA');
  assert.deepEqual(parsed.bars.map((b) => b.t), [1000, 2000]);
  assert.equal(parsed.bars[0].h, 12);
});

test('parseYahooChart aceita embrulho allorigins /get', () => {
  assert.equal(parseYahooChart({ contents: JSON.stringify(yahoo) }).bars.length, 2);
  assert.equal(parseYahooChart({ chart: { result: null } }), null);
});

test('parseBrapi', () => {
  const parsed = parseBrapi({ results: [{ symbol: 'PETR4', historicalDataPrice: [
    { date: 2, open: 11, high: 12, low: 10, close: 11.5, volume: 5 },
    { date: 1, open: 10, high: 11, low: 9, close: 10.5, volume: 4 }] }] });
  assert.deepEqual(parsed.bars.map((b) => b.t), [1, 2]);
});

test('cascata de proxies: worker primeiro, corsproxy.link, allorigins', () => {
  const inner = yahooChartUrl('PETR4', '60m');
  assert.match(inner, /PETR4\.SA\?interval=60m&range=3mo/);
  const names = liveProxyUrls(inner, 'https://worker.example/').map((r) => r.name);
  assert.deepEqual(names, ['worker', 'corsproxy.link', 'allorigins', 'allorigins-get']);
  assert.ok(liveRoutes('PETR4', '60m').some((r) => r.name === 'brapi'));
  assert.ok(liveRoutes('VALE3', '60m').some((r) => r.name === 'brapi'));
  assert.ok(!liveRoutes('ASAI3', '60m').some((r) => r.name === 'brapi'));
});

test('fetchLive: primeira rota válida vence, erro agregado se todas falham', async () => {
  const okFetch = async (url) => {
    if (url.includes('corsproxy.link')) throw new Error('down');
    return { ok: true, json: async () => yahoo };
  };
  const winner = await fetchLive('PETR4', '60m', { fetchFn: okFetch, retryDelayMs: 1 });
  assert.equal(winner.parsed.bars.length, 2);
  await assert.rejects(
    fetchLive('PETR4', '60m', { fetchFn: async () => ({ ok: false, status: 522 }), retryDelayMs: 1 }),
    /HTTP 522/);
});

test('mergeBars atualiza parcial, insere novo e acompanha o fim', () => {
  const old = [{ t: 1, o: 1, h: 1, l: 1, c: 1, v: 1 }, { t: 2, o: 2, h: 2, l: 2, c: 2, v: 2 }];
  const merged = mergeBars(old, [{ t: 2, o: 2, h: 3, l: 2, c: 2.5, v: 9 },
                                 { t: 3, o: 3, h: 3, l: 3, c: 3, v: 3 }], 2);
  assert.equal(merged.bars.length, 3);
  assert.equal(merged.added, 1); assert.equal(merged.updated, 1);
  assert.equal(merged.viewEnd, 3);
  assert.equal(merged.bars[1].c, 2.5);
});

test('toWeekly agrupa OHLCV', () => {
  const week = 7 * 86400;
  const rows = [[week * 10, 10, 12, 9, 11, 100], [week * 10 + 86400, 11, 13, 10, 12, 50],
                [week * 11, 12, 12, 11, 11.5, 70]];
  const out = toWeekly(rows);
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].o, out[0].h, out[0].l, out[0].c, out[0].v], [10, 13, 9, 12, 150]);
});

test('candleCountdown intraday e diário', () => {
  const base = new Date('2026-12-22T10:07:30').getTime();
  assert.equal(candleCountdown('15m', base).seconds, 450);
  assert.equal(candleCountdown('15m', base).label, '07:30');
  assert.ok(candleCountdown('1d', base).seconds > 0);
  assert.ok(candleCountdown('1wk', base).seconds >= candleCountdown('1d', base).seconds);
});
