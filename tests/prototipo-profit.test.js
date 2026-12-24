import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const g = {};
new Function('window', fs.readFileSync(
  new URL('../js/prototipo-profit.js', import.meta.url), 'utf8'))(g);
const pp = g.FlowProfitProto;
const html = fs.readFileSync(
  new URL('../prototipo-profit.html', import.meta.url), 'utf8');
const css = fs.readFileSync(
  new URL('../css/prototipo-profit.css', import.meta.url), 'utf8');
const js = fs.readFileSync(
  new URL('../js/prototipo-profit.js', import.meta.url), 'utf8');

test('workspaces por contexto + layouts antigos mantidos', () => {
  assert.deepEqual(Object.keys(pp.WORKSPACES),
    ['swing-analise', 'posicoes', 'revisao', 'so-grafico',
     'grafico-radar']);
  assert.equal(pp.WORKSPACES['swing-analise'].tf, '1d');
  assert.equal(pp.WORKSPACES['swing-analise'].module, 'radar');
  assert.equal(pp.WORKSPACES.posicoes.module, 'posicoes');
  assert.equal(pp.WORKSPACES.revisao.module, 'noticias');
  assert.equal(pp.WORKSPACES['so-grafico'].module, null);
});

test('plano paper: R, risco em R$ e validação compra/venda', () => {
  const m = pp.planMetrics({ side: 'compra', entry: 30, stop: 29,
    target: 32, qty: 300 });
  assert.equal(m.r, 2);
  assert.equal(m.riskBRL, 300);
  assert.equal(m.rewardBRL, 600);
  assert.equal(m.valid, true);
  const inv = pp.planMetrics({ side: 'compra', entry: 30, stop: 31,
    target: 32, qty: 100 });
  assert.equal(inv.valid, false);
  const venda = pp.planMetrics({ side: 'venda', entry: 30, stop: 31,
    target: 28, qty: 100 });
  assert.equal(venda.valid, true);
  assert.equal(venda.r, 2);
  assert.equal(pp.planMetrics({ entry: 0, stop: 1, target: 2 }), null);
});

test('alerta: dispara só ativo e na condição certa', () => {
  const up = { status: 'ativo', cond: 'acima', price: 40 };
  assert.equal(pp.alertTriggered(up, 39.99), false);
  assert.equal(pp.alertTriggered(up, 40), true);
  const down = { status: 'ativo', cond: 'abaixo', price: 40 };
  assert.equal(pp.alertTriggered(down, 40), true);
  assert.equal(pp.alertTriggered(down, 40.01), false);
  assert.equal(pp.alertTriggered(
    { status: 'pausado', cond: 'acima', price: 1 }, 99), false);
  assert.equal(pp.alertTriggered(
    { status: 'disparado', cond: 'acima', price: 1 }, 99), false);
});

test('frescor: limiar declarado, sem inventar horário', () => {
  const t0 = Date.parse('2026-12-23T17:00:00Z') / 1000;
  /* 60m: candle fecha 18:00Z; 30 min depois ainda fresco */
  assert.equal(pp.freshness('60m', t0,
    Date.parse('2026-12-23T18:30:00Z')).stale, false);
  /* 46 min depois do fechamento: velho */
  assert.equal(pp.freshness('60m', t0,
    Date.parse('2026-12-23T18:46:00Z')).stale, true);
  /* 1D: 3 dias fresco, 5 dias velho */
  assert.equal(pp.freshness('1d', t0,
    Date.parse('2026-12-26T17:00:00Z')).stale, false);
  assert.equal(pp.freshness('1d', t0,
    Date.parse('2026-12-28T17:00:00Z')).stale, true);
  assert.equal(pp.freshness('1d', null, Date.now()).known, false);
});

test('divergência visível, nunca silenciosa', () => {
  assert.equal(pp.divergenceLabel(
    { module: 'radar', ticker: 'VALE3' }, 'PETR4'),
    'Radar VALE3 ≠ gráfico PETR4');
  assert.equal(pp.divergenceLabel(
    { module: 'radar', ticker: 'PETR4' }, 'PETR4'), '');
  assert.equal(pp.divergenceLabel(null, 'PETR4'), '');
});

test('protótipo isolado: escrita só em proto-profit:', () => {
  assert.match(html, /proto-profit:/);
  assert.match(html, /setItem:function\(k,v\)\{set\(P\+k/);
  assert.match(html, /removeItem:function\(k\)\{rem\(P\+k\)/);
  /* leitura cai para workspace e oficial */
  assert.match(html, /proto-workspace:/);
  assert.ok(!html.includes('rel="manifest"'),
    'sem manifest: não substitui o app');
  assert.match(html, /css\/prototipo-workspace\.css/);
  assert.match(html, /css\/prototipo-profit\.css/);
  assert.match(html, /js\/prototipo-workspace\.js/);
  assert.match(html, /js\/prototipo-profit\.js/);
});

test('P0 presentes: vínculo, workspaces, alerta, plano, frescor', () => {
  assert.match(js, /ppLinkChip/);
  assert.match(js, /ppWsBtn/);
  assert.match(js, /contextmenu/);
  assert.match(js, /Central de alertas/);
  assert.match(js, /nenhuma ordem real é ' \+\s*'enviada/);
  assert.match(js, /ppPlanLayer/);
  assert.match(js, /ppFresh/);
  assert.match(js, /ppRadarFresh/);
  assert.match(js, /ppAggFresh/);
  assert.match(css, /\.pp-plan-handle\{[^}]*width:44px/);
  assert.match(css, /\.pp-plan-handle\{[^}]*height:40px/);
  /* nada de book/SuperDOM/footprint */
  assert.ok(!/superDOM|footprint|times & trades/i.test(js));
});
