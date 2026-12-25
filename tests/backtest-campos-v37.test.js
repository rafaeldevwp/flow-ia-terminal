import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const load = (p) => {
  const m = { exports: {} };
  new Function('module', 'exports', 'window', 'globalThis', 'require',
    read(p))(m, m.exports, globalThis, globalThis,
    () => globalThis.LabIndicators);
  return m.exports;
};
globalThis.LabIndicators = load('../js/vendor/indicators.js');
globalThis.LabStrategies = load('../js/vendor/strategies.js');
globalThis.LabEngine = load('../js/vendor/engine.js');
const bt = load('../js/modules/26-backtest.js');
const src = read('../js/modules/26-backtest.js');

test('v37: vírgula decimal pt-BR não vira outro número', () => {
  assert.equal(bt.parseNumBR('0,10'), 0.1);   // antes: 010 = 10
  assert.equal(bt.parseNumBR('0,03'), 0.03);
  assert.equal(bt.parseNumBR('2,5'), 2.5);
  assert.equal(bt.parseNumBR('0.10'), 0.1);
  assert.equal(bt.parseNumBR('50.000'), 50000);
  assert.equal(bt.parseNumBR('1.234,56'), 1234.56);
  assert.equal(bt.parseNumBR('-3,5'), -3.5);
  assert.ok(Number.isNaN(bt.parseNumBR('')));
  assert.ok(Number.isNaN(bt.parseNumBR('abc')));
});

test('v37: campos numéricos aceitam vírgula (sem type=number cru)', () => {
  assert.ok(!/type="number" id="bt/.test(src));
  assert.match(src, /inputmode="decimal" data-bt-num="1" id="btCapital"/);
  assert.match(src, /data-param.*data-ptype="number"/s);
  assert.ok(!/parseFloat\(\$\(id\)\.value\)/.test(src));
  assert.ok(!/parseFloat\(el\.value\)/.test(src));
});

test('v37: inválido mostra erro no campo e Rodar sempre responde', () => {
  assert.match(src, /bt-field-error/);
  assert.match(src, /btFormError/);
  assert.match(src, /Não executou — confira/);
  assert.match(src, /Já está rodando/);
  assert.match(src, /ensureData\(\)\.then/);
  assert.match(src, /btState\.running = false;\s*\n\s*\$\('btProgressWrap'\)\.hidden = true;/);
});

test('v37: valores digitados sobrevivem à troca de estratégia/período', () => {
  assert.match(src, /saveParamCache\(\)/);
  assert.match(src, /paramCache\[s\.id\]/);
  assert.ok(!/\$\('btStart'\)\.value = ''/.test(src));
  assert.ok(!/\$\('btEnd'\)\.value = ''/.test(src));
});

test('v37: boot/workspace não fecha o Backtest aberto', () => {
  const p0 = read('../js/modules/25-profit-p0.js');
  assert.match(p0, /bt-open'\)\) return;/);
  const css = read('../css/app.css');
  assert.match(css, /#btToast\{pointer-events:none\}/);
  assert.match(css, /\.bt-field-error/);
});

test('v37: versão publicada coerente', () => {
  assert.equal(JSON.parse(read('../version.json')).version, 'v39');
  assert.match(read('../sw.js'), /APP_VERSION = 'v39'/);
  assert.match(read('../js/modules/17-update.js'), /APP_VERSION='v39'/);
});
