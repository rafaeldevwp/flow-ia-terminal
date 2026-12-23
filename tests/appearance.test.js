import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const src = read('js/modules/16-appearance.js');
const core = src.split('/*APPEARANCE-CORE-START*/')[1]
  .split('/*APPEARANCE-CORE-END*/')[0];
const ChartTheme = new Function(core + ';return ChartTheme;')();

test('tema padrão preserva as cores atuais do gráfico', () => {
  assert.deepEqual(ChartTheme.sanitize(null), {
    up: '#7DD3FC', down: '#2E7CD6', bg: '#0A1628',
    grid: null, text: null, preset: 'atual' });
});

test('saneamento aceita hex válido e descarta lixo/corrompido', () => {
  const t = ChartTheme.sanitize({ up: '#16c784', down: 'red', bg: '#fff',
    grid: 'x', text: '#123', preset: 42, extra: '#000000' });
  assert.equal(t.up, '#16C784');
  assert.equal(t.down, '#2E7CD6'); /* inválido volta ao padrão */
  assert.equal(t.bg, '#FFFFFF');
  assert.equal(t.grid, null);
  assert.equal(t.text, '#112233');
  assert.equal(t.preset, 'atual');
  assert.equal(ChartTheme.sanitize('lixo').bg, '#0A1628');
});

test('presets incluem clássico, preto, marinho e claro', () => {
  const ids = ChartTheme.PRESETS.map(p => p.id);
  for (const id of ['atual', 'classico', 'preto', 'marinho', 'claro'])
    assert.ok(ids.includes(id), id);
  for (const p of ChartTheme.PRESETS) {
    const t = ChartTheme.sanitize(p);
    assert.equal(t.up, p.up); assert.equal(t.down, p.down);
    assert.equal(t.bg, p.bg);
  }
});

test('contraste automático: fundo claro deriva eixos escuros e vice-versa', () => {
  const claro = ChartTheme.derive({ bg: '#FFFFFF' });
  assert.equal(claro.light, true);
  assert.ok(ChartTheme.luminance(claro.axisText) < 0.2);
  assert.ok(ChartTheme.luminance(claro.grid) > 0.5);
  assert.ok(ChartTheme.luminance(claro.legendStrong) < 0.05);
  const escuro = ChartTheme.derive({ bg: '#0A1628' });
  assert.equal(escuro.light, false);
  assert.ok(ChartTheme.luminance(escuro.axisText) > 0.2);
  assert.ok(ChartTheme.luminance(escuro.legendStrong) > 0.7);
  /* grade/texto manuais vencem o automático */
  const manual = ChartTheme.derive({ bg: '#FFFFFF', grid: '#FF0000',
    text: '#00FF00' });
  assert.equal(manual.grid, '#FF0000');
  assert.equal(manual.axisText, '#00FF00');
});

test('alpha e persistência/aplicação ligadas no cliente', () => {
  assert.equal(ChartTheme.alpha('#16C784', 0.5), '#16C78480');
  assert.match(src, /grafico-pro:aparencia/);
  assert.match(src, /safeSet\(THEME_KEY/);
  assert.match(src, /data-theme-preset/);
  assert.match(src, /type="color"/);
  const render = read('js/modules/04-drawings-render.js');
  assert.match(render, /up\?TH\.up:TH\.down/); /* candle usa o tema */
  assert.match(render, /ctx\.fillStyle=TH\.bg/); /* fundo + PNG */
  assert.match(render, /ChartTheme\.alpha\(b\.c>=b\.o\?TH\.up:TH\.down/);
  const html = read('index.html');
  assert.match(html, /id="appearanceBtn"/);
  assert.match(html, /16-appearance\.js/);
  const panels = read('js/modules/09-panels.js');
  assert.match(panels, /appearanceBtn.*Aparência/); /* menu ⋯ Mais */
  assert.match(panels, /panel==='appearance'/);
  const css = read('css/app.css');
  assert.match(css, /@media\(max-width:900px\)\{[^}]*#appearanceBtn\{display:none\}/s);
});
