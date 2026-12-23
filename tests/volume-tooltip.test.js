import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const core = read('js/modules/01-core.js');
const m = core.match(/\/\*VOLUME-TOOLTIP-START\*\/([\s\S]*?)\/\*VOLUME-TOOLTIP-END\*\//);
assert.ok(m, 'núcleo do tooltip de volume presente');
const fmt = (v, d = 2) => v.toLocaleString('pt-BR',
  { minimumFractionDigits: d, maximumFractionDigits: d });
const VolumeTooltip = new Function('fmt', m[1] + ';return VolumeTooltip;')(fmt);

test('volume: quantidade, financeiro estimado e negócios indisponível', () => {
  const bar = { t: 1, o: 40, h: 42, l: 39, c: 41, v: 1000000 };
  const inf = VolumeTooltip.info(bar);
  assert.equal(inf.qty, 1000000);
  assert.equal(inf.typical, (42 + 39 + 41) / 3);
  assert.ok(Math.abs(inf.financial - 1000000 * (122 / 3)) < 1e-6);
  assert.equal(inf.financialEstimated, true);
  assert.equal(inf.trades, null, 'sem campo real, negócios é null (não inventa)');
  assert.equal(VolumeTooltip.fmtQty(inf.qty), '1.000.000');
  assert.match(VolumeTooltip.fmtMoney(inf.financial), /^R\$ 40,67 mi$/);
});

test('volume: campo real de negócios é usado quando a fonte traz', () => {
  assert.equal(VolumeTooltip.info({ h: 1, l: 1, c: 1, v: 10, n: 1234 }).trades, 1234);
  assert.equal(VolumeTooltip.info({ h: 1, l: 1, c: 1, v: 10, trades: 77 }).trades, 77);
  assert.equal(VolumeTooltip.info({ h: 1, l: 1, c: 1, v: 10, n: -1 }).trades, null);
});

test('volume: hit só sobre a barra, com tolerância de toque', () => {
  const bars = [
    { v: 100 }, { v: 50 }, { v: 5 },
  ];
  const g = { plotW: 300, priceH: 200, mainH: 260, volH: 60, volMax: 100,
    volBarW: 10, step: 20, start: 0, end: 3,
    X: (i) => i * 20 + 10, idxAt: (x) => Math.max(0, Math.min(2, Math.floor(x / 20))) };
  assert.equal(VolumeTooltip.hit({ x: 10, y: 230 }, g, bars, 'mouse'), 0);
  assert.equal(VolumeTooltip.hit({ x: 10, y: 205 }, g, bars, 'mouse'), 0,
    'perto do topo da barra cheia');
  assert.equal(VolumeTooltip.hit({ x: 30, y: 205 }, g, bars, 'mouse'), null,
    'acima da barra de metade não mostra');
  assert.equal(VolumeTooltip.hit({ x: 50, y: 252 }, g, bars, 'touch'), 2,
    'barra pequena com tolerância de toque');
  assert.equal(VolumeTooltip.hit({ x: 10, y: 150 }, g, bars, 'mouse'), null,
    'área de preço não mostra tooltip de volume');
  assert.equal(VolumeTooltip.hit({ x: 310, y: 250 }, g, bars, 'mouse'), null,
    'escala de preço não mostra');
  assert.equal(VolumeTooltip.hit({ x: 10, y: 250 },
    { ...g, volH: 0 }, bars, 'mouse'), null, 'sem volume visível, sem tooltip');
});

test('volume: tooltip na tela, sem capturar evento, cache novo', () => {
  const index = read('index.html');
  const css = read('css/app.css');
  const interaction = read('js/modules/05-interaction.js');
  assert.ok(index.includes('id="volumeTooltip"'), 'elemento do tooltip');
  assert.match(css, /#volumeTooltip\{[^}]*pointer-events:none/,
    'tooltip não trava crosshair/pan');
  for (const s of ['updateVolumeTooltip', 'hideVolumeTooltip',
    'Quantidade negociada', 'Volume financeiro (estimado)',
    'Quantidade de negócios', 'indisponível na fonte'])
    assert.ok(interaction.includes(s), 'interação: ' + s);
  assert.match(read('sw.js'), /flow-ia-terminal-v12/, 'cache bump');
});
