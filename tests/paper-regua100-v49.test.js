/* v49 — régua 100 da paralela: 30 só reprova, julgamento em 100. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = f => fs.readFileSync(new URL(f, root), 'utf8');
const sandbox = { console, Intl, Map, Set };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(read('js/modules/29-paper-macd.js'), sandbox);
const C = sandbox.PaperMacdCore;
const classify = t => C.RULE.universe.includes(t) ? 'oficiais'
  : t.endsWith('34') ? 'bdrs' : 'outras';
const trade = (i, netR, ticker = 'PETR4') => ({ ticker, netR,
  grossR: netR + 0.05, entry: 100, exit: 100 + netR, riskDist: 3,
  exitTime: 1000 + i });

test('v49: régua congelada e hash oficial intacto', () => {
  assert.equal(C.RULE_HASH, 'b625b696');
  assert.equal(C.PARALELA.meta, 100);
  assert.equal(C.PARALELA.marco30, 30);
  assert.equal(C.PARALELA.marco30Min, -0.25);
  assert.equal(C.PARALELA.minC1, 0.08);
  assert.equal(C.PARALELA.signalFrom, '2026-12-29');
  assert.equal(JSON.parse(read('version.json')).version, 'v49');
  assert.match(read('sw.js'), /flow-ia-terminal-v49/);
  assert.match(read('index.html'), /appVersion">v49</);
});

test('v49: placar zerado 0/100 coletando', () => {
  const ps = C.paralelaScore([], classify);
  assert.equal(ps.n, 0);
  assert.equal(ps.status, 'coletando');
  assert.equal(ps.expC2, null);
});

test('v49: marco de 30 só reprova abaixo de -0,25R, nunca aprova', () => {
  const ok30 = C.paralelaScore(
    Array.from({ length: 30 }, (_, i) => trade(i, -0.10)), classify);
  assert.equal(ok30.status, 'passou-30-segue');
  const bad30 = C.paralelaScore(
    Array.from({ length: 30 }, (_, i) => trade(i, -0.40)), classify);
  assert.equal(bad30.status, 'reprovou-30');
  const edge = C.paralelaScore(
    Array.from({ length: 30 }, (_, i) => trade(i, -0.25)), classify);
  assert.equal(edge.status, 'passou-30-segue');
});

test('v49: julgamento em 100 por C1/C2 e grupos separados', () => {
  const tickers = ['PETR4', 'VLID3', 'AAPL34'];
  const good = C.paralelaScore(Array.from({ length: 100 },
    (_, i) => trade(i, 0.20, tickers[i % 3])), classify);
  assert.equal(good.status, 'julgamento-100-pendente-controles');
  assert.ok(good.expC2 > 0 && good.expC2 < good.expNet);
  assert.equal(good.groups.oficiais.n + good.groups.outras.n +
    good.groups.bdrs.n, 100);
  const weak = C.paralelaScore(Array.from({ length: 100 },
    (_, i) => trade(i, 0.05)), classify);
  assert.equal(weak.status, 'reprovou-100');
});

test('v49: tela mostra 0/100, marco 30 e critérios', () => {
  const js = read('js/modules/29-paper-macd.js');
  assert.match(js, /\/100<\/b><span>fechadas \(julgamento\)/);
  assert.match(js, /só reprova/);
  assert.match(js, /nunca aprova/);
  assert.match(js, /excesso sobre controles/);
  assert.match(js, /20 oficiais/);
  assert.match(js, /Outras ações/);
  assert.match(js, /pmParGroups/);
  assert.doesNotMatch(js, /\/30<\/b><span>fechadas \(meta\)/);
});
