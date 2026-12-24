import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('v36: seletor formatado global, sem popup nativo cru', () => {
  const html = read('index.html'), radar = read('radar.html');
  const js = read('js/modules/27-selects.js'), css = read('css/selects.css');
  assert.match(html, /css\/selects\.css/);
  assert.match(html, /27-selects\.js/);
  assert.match(radar, /css\/selects\.css/, 'radar.html também formatado');
  assert.match(radar, /27-selects\.js/);
  assert.match(js, /MutationObserver/, 'selects futuros também');
  assert.match(js, /aria-haspopup.*listbox/);
  assert.match(js, /ArrowDown/, 'teclado');
  assert.match(js, /Escape/, 'Esc fecha');
  assert.match(js, /dispatchEvent\(new Event\('change'/, 'evento change preservado');
  assert.match(css, /\.fg-dd-opt\{[^}]*min-height:44px/, 'toque >=44px');
  assert.match(css, /body\.chart-light \.fg-dd-list/, 'tema claro');
  const sw = read('sw.js');
  assert.match(sw, /css\/selects\.css/);
  assert.match(sw, /27-selects\.js/);
});

test('v36: estratégia do pool agrupada por veredito, reprovada marcada', () => {
  const bt = read('js/modules/26-backtest.js');
  assert.match(bt, /Aprovada nos testes/);
  assert.match(bt, /Reprovada — só comparação/);
  assert.match(bt, /data-sub=/, 'status + TF no item');
  assert.match(bt, /data-tone="reprovada"/);
});

test('v36: canvas do relatório não cobre a tela (regressão tela quebrada)', () => {
  const css = read('css/app.css');
  assert.match(css, /#btView canvas\{position:relative;inset:auto/,
    'canvas do backtest no fluxo, fora da regra global absoluta');
  assert.doesNotMatch(css, /^--txt:#F2F5FA;--mut:/m,
    'fragmento CSS órfão da v35 removido');
  assert.match(css, /#btView\{--card:#101A30;--card2:/,
    'variáveis do backtest definidas');
});
