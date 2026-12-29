import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('../', import.meta.url);
const read = f => fs.readFileSync(new URL(f, root), 'utf8');

function loadCore() {
  const sandbox = { console, Intl };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.runInNewContext(read('js/modules/29-paper-macd.js'), sandbox);
  vm.runInNewContext(read('js/modules/34-paper-alarme.js'), sandbox);
  return sandbox;
}
const results = [
  { ticker: 'ITSA4', pending: { signalDate: '2026-12-28',
    signalClose: 12.86, atr: 0.31 }, open: null, closed: [] },
  { ticker: 'PRIO3', pending: null, closed: [],
    open: { signalDate: '2026-12-23', entryDate: '2026-12-28',
      entry: 57.91, stop: 55.03, target: 63.61 } },
  { ticker: 'VALE3', pending: null, open: null, closed: [] },
  { ticker: 'XXXX3', error: 'sem dados', closed: [] }
];

test('v46: eventos pendente/aberta, oficial em destaque, erro fora', () => {
  const s = loadCore();
  const ev = s.FGPaperAlarmeCore.eventsFromResults(results,
    s.PaperMacdCore.RULE.universe);
  assert.equal(ev.length, 2);
  assert.equal(ev[0].ticker, 'ITSA4'); /* oficial primeiro */
  assert.equal(ev[0].official, true);
  assert.equal(ev[0].kind, 'pendente');
  assert.equal(ev[1].ticker, 'PRIO3');
  assert.equal(ev[1].official, false);
  assert.equal(ev[1].kind, 'aberta');
  assert.equal(s.PaperMacdCore.RULE_HASH, 'b625b696');
});

test('v46: primeiro carregamento é base silenciosa, sem repetir depois', () => {
  const s = loadCore();
  const ev = s.FGPaperAlarmeCore.eventsFromResults(results,
    s.PaperMacdCore.RULE.universe);
  const first = s.FGPaperAlarmeCore.diffNew(ev, null);
  assert.equal(first.baseline, true);
  assert.equal(first.fresh.length, 0);
  const seen = ev.map(e => e.id);
  assert.equal(s.FGPaperAlarmeCore.diffNew(ev, seen).fresh.length, 0);
  const withNew = [...ev, { id: 'pendente:GGBR4:2026-12-29',
    kind: 'pendente', ticker: 'GGBR4', official: true }];
  const diff = s.FGPaperAlarmeCore.diffNew(withNew, seen);
  assert.equal(diff.baseline, false);
  assert.equal(diff.fresh.length, 1);
  assert.equal(diff.fresh[0].ticker, 'GGBR4');
});

test('v46: som, vibração, banner, notificação, interruptor e limites', () => {
  const src = read('js/modules/34-paper-alarme.js');
  assert.match(src, /AudioContext/);
  assert.match(src, /navigator\.vibrate/);
  assert.match(src, /requestPermission/);
  assert.match(src, /pmAlarmeOn/);
  assert.match(src, /Testar alarme/);
  assert.match(src, /Abrir gráfico/);
  assert.match(src, /Silenciar/);
  assert.match(src, /Com o app fechado não há alarme/);
  assert.match(src, /flowgraph:paper-alarme:/);
  const paper = read('js/modules/29-paper-macd.js');
  assert.match(paper, /FGPaperAlarme\.onResults\(out\)/);
  assert.match(paper, /PaperMacdCore\.refresh = refresh/);
  const idx = read('index.html');
  assert.match(idx, /34-paper-alarme\.js/);
  assert.match(idx, /appVersion">v47</);
  assert.match(read('sw.js'), /34-paper-alarme\.js/);
  assert.match(read('sw.js'), /flow-ia-terminal-v47/);
  assert.equal(JSON.parse(read('version.json')).version, 'v47');
  assert.match(read('css/app.css'), /#fgPaperAlarme/);
});
