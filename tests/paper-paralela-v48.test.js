/* v49 — validação paralela dos 259: só sinais do fecho de
   29/12/2026 em diante; oficial/hash intactos. */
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

function series(shiftDays = 0, extra = []) {
  const n = 400, end = Date.UTC(2026, 11, 23, 13) / 1000, bars = [];
  for (let i = 0; i < n; i++) {
    let p = 80 + 3 * Math.sin(i / 20 * 2 * Math.PI) - i * 0.02;
    if (i >= n - 4) p += (i - (n - 4) + 1) * 0.015 * 80;
    bars.push({ t: end - (n - 1 - i) * 86400 + shiftDays * 86400,
      o: p, h: p * 1.008, l: p * 0.992, c: p * 1.002, v: 1e6 });
  }
  extra.forEach((b, k) => bars.push({
    t: end + (k + 5 + shiftDays) * 86400, v: 1e6, ...b }));
  return bars;
}

test('v49: definição congelada e hash oficial intacto', () => {
  assert.equal(C.RULE_HASH, 'b625b696');
  assert.equal(C.PARALELA.signalFrom, '2026-12-29');
  assert.equal(C.PARALELA.entryAfter, '2026-12-29');
  assert.equal(C.PARALELA.meta, 100);
  assert.equal(JSON.parse(read('version.json')).version, 'v49');
  assert.match(read('sw.js'), /flow-ia-terminal-v49/);
  assert.match(read('index.html'), /appVersion">v49</);
});

test('v49: sinal de 23/12 (visto antes) não entra no paralelo', () => {
  const oficial = C.processTicker('TEST3', series());
  assert.ok(oficial.pending, 'oficial tem pendente de 23/12');
  const par = C.processTicker('TEST3', series(), C.PARALELA);
  assert.equal(par.pending, null);
  assert.equal(par.open, null);
  assert.equal(par.closed.length, 0);
});

test('v49: sinal do fecho de 29/12 entra como pendente do paralelo', () => {
  const par = C.processTicker('TEST3', series(6), C.PARALELA);
  assert.ok(par.pending);
  assert.equal(par.pending.signalDate, '2026-12-29');
});

test('v49: entrada após 29/12 abre e fecha no placar paralelo', () => {
  const base = C.processTicker('TEST3', series(6), C.PARALELA);
  const entryOpen = base.lastClose, atr = base.pending.atr;
  const target = entryOpen * 1.0005 + 2 * 1.5 * atr;
  const par = C.processTicker('TEST3', series(6, [
    { o: entryOpen, h: target * 1.01, l: entryOpen * 0.999,
      c: target }]), C.PARALELA);
  assert.equal(par.closed.length, 1);
  assert.ok(par.closed[0].entryDate > '2026-12-29');
  const m = C.metrics(par.closed);
  assert.equal(m.n, 1);
  assert.ok(m.netR > 1.8);
});

test('v49: aba, placar e chave própria no módulo', () => {
  const js = read('js/modules/29-paper-macd.js');
  assert.match(js, /pmTabPar/);
  assert.match(js, /Paralela \(259\)/);
  assert.match(js, /pmParScore/);
  assert.match(js, /fechadas \(julgamento\)/);
  assert.match(js, /flowgraph:paper-paralela259:/);
  assert.match(js, /não entram/);
  assert.match(js, /29\/12\/2026 em diante/);
});
