import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const g = {};
new Function('window', read('js/vendor/radar-core.js'))(g);
const RC = g.RadarCore;

const stocks = [
  { stock: 'PETR4', name: 'PETROBRAS', close: 41.04, change: 0.59, volume: 60525800, type: 'stock' },
  { stock: 'AZEV3', name: 'AZEVEDO', close: 17.22, change: 18.68, volume: 5470000, type: 'stock' },
  { stock: 'PICE11', name: 'FIP', close: 58.15, change: 102.75, volume: 245507, type: 'fund', subType: 'fip' },
  { stock: 'IBOV11', name: 'INDICE', close: 166675, change: 0.7, volume: 48254, type: 'etf' },
  { stock: 'XXXX3', name: 'SEM DADO', close: 0, change: 1, volume: 10, type: 'stock' },
  { stock: 'VALE3', name: 'VALE', close: 55.10, change: -2.10, volume: 20000000, type: 'stock' },
];

test('movimentação: parse exclui anomalia, índice e sem dados, contando', () => {
  const p = RC.parseMovers(stocks, { PETR4: 2e9, AZEV3: 1e7 });
  assert.equal(p.total, 6);
  assert.equal(p.anomalies, 2);
  assert.equal(p.semDados, 1);
  assert.deepEqual(p.rows.map(r => r.ticker).sort(), ['AZEV3', 'PETR4', 'VALE3']);
  const petr = p.rows.find(r => r.ticker === 'PETR4');
  assert.ok(Math.abs(petr.finVol - 41.04 * 60525800) < 1);
  assert.ok(Math.abs(petr.relVol - petr.finVol / 2e9) < 1e-9);
  assert.equal(p.rows.find(r => r.ticker === 'VALE3').relVol, null);
});

test('movimentação: ordenações altas/baixas/financeiro/relativo + filtro', () => {
  const p = RC.parseMovers(stocks, { PETR4: 2e9, AZEV3: 1e7, VALE3: 1e9 });
  assert.equal(RC.rankMovers(p.rows, { sort: 'altas' })[0].ticker, 'AZEV3');
  assert.equal(RC.rankMovers(p.rows, { sort: 'baixas' })[0].ticker, 'VALE3');
  assert.equal(RC.rankMovers(p.rows, { sort: 'finvol' })[0].ticker, 'PETR4');
  assert.equal(RC.rankMovers(p.rows, { sort: 'relvol' })[0].ticker, 'AZEV3');
  const filtrado = RC.rankMovers(p.rows, { sort: 'altas', minFin: 1e9 });
  assert.deepEqual(filtrado.map(r => r.ticker), ['PETR4', 'VALE3']);
  assert.equal(RC.rankMovers(p.rows, { q: 'vale' })[0].ticker, 'VALE3');
});

test('movimentação: aba no módulo e na tela cheia, auto 15 min, delay declarado', () => {
  const index = read('index.html'), boot = read('js/modules/12-radar-boot.js'),
        full = read('radar.html');
  assert.match(index, /data-radar-tab="mov">Movimentação</);
  assert.match(index, /id="radarMovSort"/);
  assert.match(boot, /MOV_REFRESH_MS=15\*60\*1000/);
  assert.match(boot, /brapi\.dev\/api\/quote\/list\?limit=2000&page=/);
  assert.match(boot, /delay ~15 min \(não é tempo real\)/);
  assert.match(full, /id="tabMov">Movimentação do dia</);
  assert.match(full, /15\*60\*1000/);
  /* abas antigas continuam */
  assert.match(index, /data-radar-tab="radar"[^>]*>Radar do dia</);
  assert.match(index, /data-radar-tab="sub">Segmentadas baratas</);
  assert.match(index, /data-radar-tab="all">Universo</);
  assert.match(full, /id="tabRadar"/);
});

test('movimentação: versão v37', () => {
  assert.match(read('version.json'), /"version":"v37"/);
  assert.match(read('sw.js'), /APP_VERSION = 'v37'/);
});
