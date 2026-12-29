import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('../', import.meta.url);
const read = f => fs.readFileSync(new URL(f, root), 'utf8');

test('v46: Paper carrega 259, oficial separado, hash intacto', () => {
  const sandbox = { console, Intl };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.runInNewContext(read('js/modules/32-paper-universo.js'), sandbox);
  vm.runInNewContext(read('js/modules/29-paper-macd.js'), sandbox);
  assert.equal(sandbox.FG_PAPER_UNIVERSO.length, 259);
  assert.equal(sandbox.FG_PAPER_UNIVERSO.filter(x => x.k === 'BDR').length, 64);
  assert.equal(sandbox.PaperMacdCore.RULE.universe.length, 20);
  assert.equal(sandbox.PaperMacdCore.RULE_HASH, 'b625b696');
  const src = read('js/modules/29-paper-macd.js');
  assert.match(src, /Exploração \(259\)/);
  assert.match(src, /Oficial \(20\) — validação/);
  assert.match(src, /flowgraph:paper-exploracao:/);
  assert.match(src, /OFFICIAL\.has\(r\.ticker\)/);
  assert.match(src, /pmProgress/);
  assert.match(src, /BDR · câmbio/);
  assert.equal(JSON.parse(read('version.json')).version, 'v48');
});
