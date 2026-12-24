import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const g = {};
new Function('window', fs.readFileSync(
  new URL('../js/modules/24-workspace.js', import.meta.url), 'utf8'))(g);
const ws = g.FlowWorkspace;
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('../js/modules/24-workspace.js', import.meta.url), 'utf8');

test('layouts salvos: Só gráfico, Gráfico + Radar, Swing 1D', () => {
  assert.deepEqual(Object.keys(ws.LAYOUTS),
    ['so-grafico', 'grafico-radar', 'swing']);
  assert.equal(ws.layoutPlan('so-grafico', 1366).module, null);
  assert.equal(ws.layoutPlan('grafico-radar', 1366).module, 'radar');
  assert.equal(ws.layoutPlan('grafico-radar', 1366).column, true);
  assert.equal(ws.layoutPlan('swing', 1920).tf, '1d');
  assert.equal(ws.layoutPlan('swing', 390).column, false);
  assert.equal(ws.layoutPlan('swing', 390).mobileTab, 'radar');
  assert.equal(ws.layoutPlan('inexistente', 1366).name, 'so-grafico');
});

test('coluna: 300 notebook, 340 desktop, 0 celular', () => {
  assert.equal(ws.columnWidth(1024), 300);
  assert.equal(ws.columnWidth(1366), 300);
  assert.equal(ws.columnWidth(1440), 300);
  assert.equal(ws.columnWidth(1441), 340);
  assert.equal(ws.columnWidth(1920), 340);
  assert.equal(ws.columnWidth(390), 0);
});

test('v34 oficial: workspace integrado, sem isolamento de protótipo', () => {
  assert.ok(!/proto-workspace:/.test(html), 'sem shim de protótipo');
  assert.match(html, /rel="manifest"/, 'manifest oficial presente');
  assert.match(html, /js\/modules\/24-workspace\.js/);
  assert.match(html, /js\/modules\/00-migracao-v34\.js/);
  assert.ok(!html.includes('PROTÓTIPO'), 'sem selo de protótipo');
  const redirect = fs.readFileSync(
    new URL('../prototipo-workspace.html', import.meta.url), 'utf8');
  assert.match(redirect, /location\.replace\('\.\/'\+location\.search\+location\.hash\)/);
});

test('workspace: trilho direito, coluna com abas, gaveta, preço dominante', () => {
  assert.match(js, /wsRail/);
  assert.match(js, /data-ws-module/);
  assert.match(js, /wsColHead/);
  assert.match(js, /ws-news-open/);
  assert.match(css, /#quote \.qp\{[^}]*26px/);
  assert.match(css, /#wsColHead\{[^}]*height:32px/);
  assert.match(css, /--ws-rail:56px/);
  /* Radar/Notícias/Warren fora da barra superior */
  assert.match(js, /'radarTopBtn', 'newsTopBtn', 'warrenTopBtn'/);
  /* estado vazio com ação */
  assert.match(js, /Tentar de novo/);
  assert.match(js, /Trocar papel/);
});
