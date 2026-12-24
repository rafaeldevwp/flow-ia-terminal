import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const g = {};
new Function('window', fs.readFileSync(
  new URL('../js/modules/25-profit-p0.js', import.meta.url), 'utf8'))(g);
const pp = g.FlowP0;
const html = fs.readFileSync(
  new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(
  new URL('../css/app.css', import.meta.url), 'utf8');
const js = fs.readFileSync(
  new URL('../js/modules/25-profit-p0.js', import.meta.url), 'utf8');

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

test('v34 oficial: P0+replay integrados, sem isolamento de protótipo', () => {
  assert.ok(!/proto-profit:/.test(html), 'sem shim de protótipo');
  assert.match(html, /rel="manifest"/, 'manifest oficial presente');
  assert.match(html, /js\/modules\/24-workspace\.js/);
  assert.match(html, /js\/modules\/25-profit-p0\.js/);
  assert.match(html, /js\/modules\/00-migracao-v34\.js/);
  assert.ok(!html.includes('PROTÓTIPO'), 'sem selo de protótipo');
  const redirect = fs.readFileSync(
    new URL('../prototipo-profit.html', import.meta.url), 'utf8');
  assert.match(redirect, /location\.replace\('\.\/'\+location\.search\+location\.hash\)/);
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

/* ---------- REPLAY de swing ---------- */
const RC = pp.ReplayCore;
const bar = (t, o, h, l, c, v = 1000) => ({ t, o, h, l, c, v });

test('replay: cursor sem futuro e troca de TF pelo instante', () => {
  const daily = [0, 1, 2, 3, 4, 7, 8].map(d =>
    bar(1700000000 + d * 86400, 10, 11, 9, 10.5));
  const instant = RC.cursorInstant('1d', daily, 2);
  assert.equal(RC.indexAtInstant('1d', daily, instant), 2);
  /* intradiário: candle só entra depois de fechar */
  const intra = [0, 1, 2, 3].map(i =>
    bar(1700000000 + i * 3600, 10, 11, 9, 10));
  assert.equal(RC.indexAtInstant('60m', intra,
    RC.cursorInstant('60m', intra, 1)), 1);
  /* semanal agregado só até o instante: sem o futuro da semana */
  const wk = RC.weeklyUntil(daily, RC.cursorInstant('1d', daily, 2));
  assert.equal(wk.length, 1);
  assert.equal(wk[0].c, 10.5);
  assert.equal(RC.firstIndexAtOrAfter(daily, daily[3].t + 1), 4);
  assert.equal(RC.lastIndexAtOrBefore(daily, daily[3].t + 1), 3);
  assert.equal(RC.gapNotice('1d', daily[4], daily[5]), ''); /* fds */
  assert.match(RC.gapNotice('1d', daily[5],
    bar(daily[5].t + 9 * 86400, 10, 11, 9, 10)), /Lacuna/);
  assert.equal(RC.gapNotice('1d', daily[0], daily[1]), '');
});

test('replay paper: mercado na abertura seguinte, custo e diário', () => {
  const bars = [bar(1, 10, 11, 9, 10), bar(2, 12, 13, 11, 12.5),
    bar(3, 13, 14, 12, 13.5)];
  const s = RC.createSession({ startIdx: 1, endIdx: 2, context: 1,
    capital: 10000, costPct: 0.1 });
  RC.placeAction(s, { kind: 'order', type: 'market', side: 1,
    qty: 100, t: 1 });
  RC.revealBar(s.paper, bars[1], 1);
  assert.equal(s.paper.position.avg, 12); /* abertura, não o fecho 10 */
  assert.equal(s.paper.journal.at(-1).rule,
    'mercado: abertura do candle');
  assert.ok(Math.abs(s.paper.cash - (10000 - 1200 - 1.2)) < 1e-9);
  const sum = RC.summary(Object.assign(s, { cursor: 1 }), bars);
  assert.ok(Math.abs(sum.open - 50) < 1e-9);
});

test('replay paper: limite ao tocar e gap melhor na abertura', () => {
  const s = RC.createSession({ startIdx: 1, endIdx: 2, context: 0,
    capital: 10000, costPct: 0 });
  RC.placeAction(s, { kind: 'order', type: 'limit', side: 1, qty: 100,
    limit: 10, stop: 9, target: 12, t: 0 });
  RC.revealBar(s.paper, bar(1, 10.5, 11, 10.2, 10.8), 1);
  assert.equal(s.paper.position, null); /* não tocou */
  RC.revealBar(s.paper, bar(2, 9.5, 10, 9.4, 9.8), 2);
  assert.equal(s.paper.position.avg, 9.5); /* gap melhor: abertura */
  assert.match(s.paper.journal.at(-1).rule, /gap melhor/);
});

test('replay paper: stop e alvo no mesmo candle = stop primeiro', () => {
  const bars = [bar(0, 10, 10.5, 9.5, 10), bar(1, 10, 12.5, 8.5, 11)];
  const s = RC.createSession({ startIdx: 1, endIdx: 1, context: 1,
    capital: 10000, costPct: 0 });
  s.paper.position = { side: 1, qty: 100, avg: 10, stop: 9,
    target: 12, entryIdx: 0, entryT: 0 };
  s.paper.cash = 9000;
  const events = RC.revealBar(s.paper, bars[1], 1);
  assert.equal(s.paper.position, null);
  assert.equal(s.paper.cash, 9000 + 900); /* saiu no stop 9, não no alvo */
  assert.match(s.paper.journal.at(-1).rule, /stop primeiro/);
  assert.match(events.join(' '), /stop primeiro/);
});

test('replay: seek para trás reconstrói determinístico; ramificar ' +
  'descarta ação futura', () => {
  const bars = [10, 11, 12, 13, 14].map((p, i) =>
    bar(i, p, p + 0.5, p - 0.5, p));
  const cfg = { startIdx: 1, endIdx: 4, context: 1, capital: 100000,
    costPct: 0 };
  const s = RC.createSession(cfg);
  RC.placeAction(s, { kind: 'order', type: 'market', side: 1,
    qty: 100, t: 0 });
  s.cursor = 1; RC.revealBar(s.paper, bars[1], 1);
  s.cursor = 2; RC.revealBar(s.paper, bars[2], 2);
  const cashAt2 = s.paper.cash;
  RC.rebuild(s, bars, 1);
  assert.equal(s.cursor, 1);
  assert.equal(s.paper.position.avg, 11);
  RC.rebuild(s, bars, 2);
  assert.equal(s.paper.cash, cashAt2); /* determinístico */
  RC.rebuild(s, bars, 0);
  assert.equal(s.paper.position, null);
  assert.equal(s.paper.pending.length, 1); /* ordem volta a pendente */
  /* nova ação ramifica: a futura é descartada */
  RC.rebuild(s, bars, 2);
  RC.placeAction(s, { kind: 'cancel', t: 2 });
  assert.equal(s.actions.length, 2);
  RC.rebuild(s, bars, 0);
  RC.placeAction(s, { kind: 'order', type: 'market', side: -1,
    qty: 50, t: 0 });
  assert.equal(s.actions.length, 2); /* cancelamento futuro descartado */
  assert.equal(s.paper.pending.length, 2);
});

test('replay: reiniciar zera paper e mantém config; resumo honesto', () => {
  const bars = [bar(0, 10, 11, 9, 10), bar(1, 11, 12, 10, 11)];
  const cfg = { startIdx: 1, endIdx: 1, context: 1, capital: 5000,
    costPct: 0.05 };
  const s = RC.createSession(cfg);
  RC.placeAction(s, { kind: 'order', type: 'market', side: 1,
    qty: 100, t: 0 });
  s.cursor = 1; RC.revealBar(s.paper, bars[1], 1);
  const fresh = RC.createSession(cfg);
  assert.equal(fresh.cursor, 0);
  assert.equal(fresh.paper.cash, 5000);
  assert.equal(fresh.paper.journal.length, 0);
  assert.equal(fresh.exploratory, false);
  const sum = RC.summary(s, bars);
  assert.equal(sum.exploratory, false);
  s.exploratory = true;
  assert.equal(RC.summary(s, bars).exploratory, true);
});

test('replay presente na UI sem vazar futuro', () => {
  assert.match(js, /ppReplayBtn/);
  assert.match(js, /REPLAY · dados históricos · sem ordem/);
  assert.match(js, /alertas reais pausados/);
  assert.match(js, /exploratória/);
  assert.match(js, /stop primeiro/);
  assert.match(css, /#ppReplayBar/);
  assert.match(css, /body\.pp-replaying #rpRadar/);
  assert.match(html, /Replay de swing/);
});
