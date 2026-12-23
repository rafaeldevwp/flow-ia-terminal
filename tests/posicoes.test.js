import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const src = read('js/modules/15-posicoes.js');
const core = src.split('/*POSICOES-CORE-START*/')[1]
  .split('/*POSICOES-CORE-END*/')[0];
const C = new Function(core + ';return PositionsCore;')();
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9,
  (msg || '') + ' ' + a + ' != ' + b);

test('Posições: exemplo da captura comprado 300 a 32,03, atual 32,28', () => {
  const p = C.sanitizePosition({ id: 'exemplo', ticker: 'UGPA3',
    side: 'long', qty: 300, avgPrice: 32.03, stop: 31.40 });
  const m = C.metrics(p, { price: 32.28, prevClose: 31.90,
    dayChangePct: (32.28 / 31.90 - 1) * 100 },
    Date.parse('2026-12-23T12:00:00-03:00'));
  close(m.invested, 9609, 'investido');
  close(m.currentValue, 9684, 'valor atual');
  close(m.openResult, 75, 'resultado aberto');
  close(m.openPct, 75 / 9609 * 100, 'percentual');
  assert.equal(m.openPct.toFixed(2), '0.78');
  close(m.dayResult, 114, 'resultado do dia vs fechamento anterior');
  close(m.stop.distance, -0.88, 'distância até stop');
  close(m.stop.result, -189, 'resultado se bater stop');
});

test('Posições: vendido, custos, alvo e parse com vírgula', () => {
  assert.equal(C.parseNumber('32,03'), 32.03);
  assert.equal(C.parseNumber('1.234,56'), 1234.56);
  const p = C.sanitizePosition({ ticker: 'petr4.sa', side: 'short',
    qty: '200', avgPrice: '40,00', target: '36,00', stop: '42,00',
    costs: '10,00' });
  assert.equal(p.ticker, 'PETR4');
  const m = C.metrics(p, { price: 38, prevClose: 39 });
  close(m.invested, 8010);
  close(m.currentValue, 7600);
  close(m.openResult, 390, 'venda ganha na queda, menos custos');
  close(m.dayResult, 200);
  close(m.target.result, 790);
  close(m.stop.result, -410);
  /* lote3: stop acima do médio = stop móvel permitido, com aviso */
  assert.deepEqual(C.validatePosition({ ticker: 'PETR4', side: 'long',
    qty: 100, avgPrice: 40, stop: 41 }), []);
  assert.match(C.validateWarnings({ ticker: 'PETR4', side: 'long',
    qty: 100, avgPrice: 40, stop: 41 })[0], /stop móvel/);
});

test('Posições: resumo, encerrar, reabrir e persistência sanitizada', () => {
  const open = C.sanitizePosition({ id: 'a', ticker: 'UGPA3',
    side: 'long', qty: 300, avgPrice: 32.03 });
  const closed0 = C.sanitizePosition({ id: 'b', ticker: 'VALE3',
    side: 'long', qty: 100, avgPrice: 60, costs: 5 });
  const closed = C.closePosition(closed0, 63, '2026-12-23T15:00:00-03:00');
  assert.equal(closed.status, 'closed');
  close(C.metrics(closed, null).realized, 295);
  const reopened = C.reopenPosition(closed);
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.exitPrice, null);

  const s = C.summary([open, closed],
    { UGPA3: { price: 32.28 } });
  close(s.invested, 9609);
  close(s.currentValue, 9684);
  close(s.openResult, 75);
  close(s.realized, 295);

  const raw = C.serializeStore({ showLines: false,
    labelOffsets: { 'a:avg': { x: 12, y: -4 }, bad: { x: 'x', y: 1 } },
    items: [open, { ticker: '!!', qty: -1, avgPrice: 0 }] });
  const parsed = C.parseStore(raw);
  assert.equal(parsed.showLines, false);
  assert.deepEqual(parsed.labelOffsets, { 'a:avg': { x: 12, y: -4 } });
  assert.equal(parsed.items.length, 1, 'item inválido descartado');
  assert.equal(parsed.items[0].ticker, 'UGPA3');
});

test('Posições: cotação de candles intradiário + fechamento anterior', () => {
  const t = (d, h) => Date.parse('2026-12-' + d + 'T' + h + ':00-03:00') / 1000;
  const daily = [
    { t: t('22', '10:00'), o: 31, h: 32, l: 30.8, c: 31.90 },
    { t: t('23', '10:00'), o: 32, h: 32.5, l: 31.8, c: 32.20 }];
  const intra = [
    { t: t('23', '11:00'), o: 32.1, h: 32.3, l: 32, c: 32.20 },
    { t: t('23', '11:15'), o: 32.2, h: 32.4, l: 32.1, c: 32.28 }];
  const q = C.quoteFromBars(intra, daily,
    Date.parse('2026-12-23T11:40:00-03:00'));
  assert.equal(q.price, 32.28);
  assert.equal(q.prevClose, 31.90);
  close(q.dayChangePct, (32.28 / 31.90 - 1) * 100);
  assert.match(q.source, /delay ~15 min/);
  assert.equal(C.quoteFromBars([], [], Date.now()), null,
    'sem candle não inventa preço');
});

test('Posições UI: módulo, mobile, formulário, gráfico e cache v14', () => {
  const index = read('index.html');
  const css = read('css/app.css');
  const boot = read('js/modules/12-radar-boot.js');
  const render = read('js/modules/04-drawings-render.js');
  const inter = read('js/modules/05-interaction.js');
  const data = read('js/modules/03-data-live.js');
  for (const m of ['id="rpPosicoes"', 'id="posOpenFromBoleta"',
    'data-mobile-tab="posicoes"', 'id="posForm"', 'id="posTicker"',
    'list="posTickerList"', 'data-pos-side="long"',
    'data-pos-side="short"', 'id="posQty"', 'id="posAvg"',
    'id="posOpenedAt"', 'id="posStop"', 'id="posTarget"',
    'id="posCosts"', 'id="posRefresh"', 'id="posToggleLines"',
    'inputmode="decimal"', 'inputmode="numeric"',
    'só neste aparelho', 'delay ~15 min',
    'js/modules/15-posicoes.js'])
    assert.ok(index.includes(m), 'index faltando: ' + m);
  assert.ok(!index.includes('id="posTopBtn"'),
    'sem botão Posições no cabeçalho superior');
  assert.ok(!src.includes('posTopBtn') && !boot.includes('posTopBtn'),
    'sem código morto do botão do cabeçalho');
  for (const m of ["id:'posicoes'", "setRightModule('posicoes')",
    "t==='posicoes'", 'bindPositionsModule()',
    "savedMod==='posicoes'", "_qm==='posicoes'"])
    assert.ok(boot.includes(m), 'boot faltando: ' + m);
  for (const m of ['flowia:posicoes:v1', 'localStorage',
    'fetchYahooViaProxies(ticker,\'1d\'', 'refreshPositionQuotes',
    'setInterval', '300000', 'drawPositionLines',
    'Comprado ', 'Vendido ', 'Stop R$ ', 'Alvo R$ ',
    'data-pos-close-form', 'data-pos-reopen', 'data-pos-delete-confirm',
    'renderPositionBoletaSummary'])
    assert.ok(src.includes(m), 'src faltando: ' + m);
  assert.ok(!src.includes('UGPA3'), 'posição pessoal não entra no código');
  assert.ok(render.includes('positionPriceLevels()'), 'escala inclui níveis');
  assert.ok(render.includes('drawPositionLines()'), 'overlay no gráfico');
  assert.ok(inter.includes('positionLabelHits'), 'etiqueta arrastável');
  assert.ok(inter.includes("dragLabel.kind==='position'"), 'arrasto salva offset');
  assert.ok(data.includes('positionsOnLiveBars'), 'preço do gráfico atualiza posição');
  for (const m of ['#rpPosicoes[hidden]', '.pos-card', '.pos-form',
    'body[data-mobile="posicoes"] #rightPanel',
    '.pos-field input,.pos-close-form input{height:52px;font-size:16px}'])
    assert.ok(css.includes(m), 'css faltando: ' + m);
  const sw = read('sw.js');
  assert.match(sw, /flow-ia-terminal-v24/);
  assert.ok(sw.includes('js/modules/15-posicoes.js'), 'sw shell módulo');
});
