import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const g = {};
new Function('window', fs.readFileSync(
  new URL('../prototipo-ux.js', import.meta.url), 'utf8'))(g);
const ProtoUX = g.ProtoUX;
const html = fs.readFileSync(new URL('../prototipo-ux.html', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('../prototipo-ux.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../prototipo-ux.css', import.meta.url), 'utf8');
const official = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('status único sem AO VIVO contraditório', () => {
  assert.equal(
    ProtoUX.statusText({ sessionOpen: false, remainSec: 4 * 86400 + 45 * 60 }),
    'Fechado · delay 15 min · abre em 4d 00:45');
  assert.equal(
    ProtoUX.statusText({ sessionOpen: true, mode: 'live', remainSec: 754 }),
    'Pregão aberto · delay 15 min · candle 12:34');
  assert.equal(
    ProtoUX.statusText({ sessionOpen: true, mode: 'snapshot', remainSec: 754 }),
    'Snapshot · delay 15 min · candle 12:34');
  assert.ok(!/AO VIVO/.test(ProtoUX.statusText({ sessionOpen: true, mode: 'live', remainSec: 1 })));
});

test('decimais pt-BR consistentes nos cards da Movimentação', () => {
  assert.equal(ProtoUX.pctBR(18.68), '+18,68%');
  assert.equal(ProtoUX.pctBR(-2.5), '-2,50%');
  assert.equal(ProtoUX.moneyBR(94.2e6), 'R$ 94,2 mi');
  assert.equal(ProtoUX.numBR(2.9, 1), '2,9');
});

test('nota do Radar é específica por aba', () => {
  assert.ok(!/score/.test(ProtoUX.radarNote('mov')));
  assert.match(ProtoUX.radarNote('radar'), /score/);
  assert.match(ProtoUX.radarNote('sub'), /preço nominal/);
});

test('chips de filtro: liquidez média vs volume hoje', () => {
  const mov = ProtoUX.radarChips({ tab: 'mov', q: '', liq: 500000, movMin: 5000000 });
  assert.deepEqual(mov.map(c => c.id), ['movMin']);
  assert.match(mov[0].label, /Volume hoje ≥ R\$ 5,0 mi/);
  const radar = ProtoUX.radarChips({ tab: 'radar', q: 'petr', liq: 500000, movMin: 5000000 });
  assert.deepEqual(radar.map(c => c.id), ['q', 'liq']);
  assert.match(radar[1].label, /Liquidez média ≥ R\$ 500 mil\/dia/);
  assert.deepEqual(ProtoUX.radarChips({ tab: 'all', liq: 500000 }), []);
});

test('ferramentas agrupadas em Desenho/Análise/Gestão', () => {
  assert.equal(ProtoUX.toolGroup('lines'), 'Desenho');
  assert.equal(ProtoUX.toolGroup('aggRailBtn'), 'Análise');
  assert.equal(ProtoUX.toolGroup('gearBtn'), 'Gestão');
});

test('protótipo separado: estado isolado, sem SW, oficial sem referência', () => {
  assert.match(html, /proto-ux:/);
  assert.match(html, /protótipo UX sem service worker/);
  assert.match(html, /prototipo-ux\.css/);
  assert.match(html, /prototipo-ux\.js/);
  assert.ok(!/prototipo-ux/.test(official), 'index.html oficial não referencia o protótipo');
  assert.match(html, /Liquidez média\/dia/);
  assert.match(html, /Volume financeiro hoje/);
  assert.match(html, /id="radarChips"/);
  assert.match(html, /Como funciona/);
});

test('Warren só desenha a pedido e secundárias atrás do Mais', () => {
  assert.match(js, /explicitDraw/);
  assert.match(js, /Mostrar no gráfico/);
  assert.match(js, /Ocultar análise/);
  assert.match(js, /⋯ Mais/);
  assert.match(js, /proto-ux:warren-shown/);
  assert.match(css, /proto-quick-hint/);
  assert.match(css, /min-height:52px/);
});
