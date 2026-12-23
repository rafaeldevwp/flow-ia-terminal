import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const js = fs.readFileSync(path.join(root, 'js/prototipo-liquidez.js'), 'utf8');
const proto = fs.readFileSync(path.join(root, 'prototipo-liquidez.html'), 'utf8');
const official = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function loadCore() {
  const ctx = { console, Intl };
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  return ctx.LiquidityCore;
}
function loadZoom() {
  const ctx = { console, Intl };
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  return ctx.ZoomCore;
}
const bar = (t, o, h, l, c) => ({ t, o, h, l, c, v: 1000 });

/* série sintética: dois topos iguais em 110, dois fundos iguais em 90,
   preço atual no meio — liquidez de compra acima, de venda abaixo */
function synthetic() {
  const bars = [];
  const closes = [100, 102, 105, 108, 110, 107, 104, 101, 98, 95,
    92, 90, 93, 96, 99, 102, 105, 108, 110, 107,
    104, 101, 98, 95, 92, 90, 93, 96, 99, 100, 100, 100];
  closes.forEach((c, i) => {
    const o = i ? closes[i - 1] : c;
    bars.push(bar(1767225600 + i * 3600, o,
      Math.max(o, c) + 0.4, Math.min(o, c) - 0.4, c));
  });
  /* topos/fundos exatos nos pivôs */
  bars[4].h = 110; bars[18].h = 110;
  bars[11].l = 90; bars[25].l = 90;
  return bars;
}

test('Liquidez (protótipo): compra acima dos topos, venda abaixo dos fundos', () => {
  const core = loadCore();
  const { levels } = core.compute(synthetic(), { tf: '60m' });
  const buy = levels.find(l => l.side === 'compra' && Math.abs(l.price - 110) < 1);
  const sell = levels.find(l => l.side === 'venda' && Math.abs(l.price - 90) < 1);
  assert.ok(buy, 'topos iguais viram liquidez de compra');
  assert.ok(sell, 'fundos iguais viram liquidez de venda');
  assert.ok(buy.touches >= 2 && sell.touches >= 2, 'força por nº de toques');
  assert.equal(buy.state, 'intacta');
  assert.ok(buy.distPct > 0 && sell.distPct < 0, 'distância % do preço atual');
  /* nada do lado errado do preço */
  levels.forEach(l => {
    if (l.side === 'compra') assert.ok(l.price >= 99, 'compra acima');
    else assert.ok(l.price <= 101, 'venda abaixo');
  });
});

test('Liquidez (protótipo): varrida quando o pavio passa e volta; rompida sai', () => {
  const core = loadCore();
  const bars = synthetic();
  /* pavio acima de 110 e fechamento de volta abaixo = varredura */
  bars.push(bar(bars.at(-1).t + 3600, 100, 111.5, 99.5, 100.5));
  bars.push(bar(bars.at(-1).t + 3600, 100.5, 101, 99.8, 100.2));
  bars.push(bar(bars.at(-1).t + 3600, 100.2, 100.8, 99.9, 100.4));
  bars.push(bar(bars.at(-1).t + 3600, 100.4, 100.9, 100, 100.6));
  const { levels } = core.compute(bars, { tf: '60m' });
  const buy = levels.find(l => l.side === 'compra' && Math.abs(l.price - 110) < 1);
  assert.ok(buy, 'nível varrido continua visível');
  assert.equal(buy.state, 'varrida');
  /* fechou além: liquidez tomada, não marca mais */
  const bars2 = synthetic();
  for (let i = 0; i < 6; i++)
    bars2.push(bar(bars2.at(-1).t + 3600, 108 + i, 112 + i, 107 + i, 111 + i));
  const levels2 = core.compute(bars2, { tf: '60m' }).levels;
  assert.ok(!levels2.some(l => l.side === 'compra' &&
    Math.abs(l.price - 110) < 1), 'rompida sai da tela');
});

test('Liquidez (protótipo): sem look-ahead e teto por densidade', () => {
  const core = loadCore();
  const bars = synthetic();
  const piv = core.pivots(bars, 3, 0);
  assert.ok(piv.every(p => p.idx < bars.length - 3),
    'pivô só confirmado, nunca o último candle');
  for (const [density, cap] of [['enxuta', 2], ['normal', 3], ['completa', 4]]) {
    const { levels } = core.compute(bars, { tf: '60m', density });
    for (const side of ['compra', 'venda'])
      assert.ok(levels.filter(l => l.side === side).length <= cap,
        density + ' respeita o teto por lado');
  }
  assert.equal(core.compute(bars.slice(0, 10), { tf: '60m' }).levels.length, 0,
    'poucos candles: nenhuma marca inventada');
});

test('Liquidez (protótipo): página separada, oficial v25 intocada', () => {
  assert.match(proto, /js\/prototipo-liquidez\.js/);
  assert.match(proto, /Protótipo Liquidez/);
  /* reaproveita a casca/gráfico reais */
  for (const mod of ['18-app-shell', '01-core', '03-data-live', '12-radar-boot'])
    assert.match(proto, new RegExp('js/modules/' + mod + '\\.js'), mod);
  assert.doesNotMatch(official, /prototipo-liquidez/,
    'oficial não carrega o protótipo');
  assert.match(js, /'Compra ' : 'Venda '/, 'etiqueta curta Compra/Venda');
  assert.match(js, /não é garantia/, 'legenda honesta no painel');
  assert.match(js, /aria-pressed/, 'botão liga/desliga acessível');
  /* ferramenta no menu lateral, sem chip flutuante nem barra do topo */
  assert.match(js, /getElementById\('toolrail'\)/, 'botão no trilho lateral');
  assert.match(js, /liqRailBtn/, 'botão da ferramenta lateral');
  assert.doesNotMatch(js, /chip flutuante|chartHead/, 'nada solto no topo');
  /* padrão enxuto e painel recolhido: menos poluição */
  assert.match(js, /density: 'enxuta'/, 'padrão enxuto');
  assert.match(js, /panelOpen: false/, 'painel começa recolhido');
  /* bloco de liquidez maior */
  assert.match(js, /blockH = Math\.max\(26, Math\.min\(42/,
    'bloco alto ao redor do nível');
});

test('Zoom (protótipo): teto de espaçamento impede candle esticado', () => {
  const z = loadZoom();
  /* desktop ~860px de gráfico: mínimo de candles p/ passo <= 24px */
  const minD = z.minCount(860, 0);
  assert.ok(860 / minD <= z.MAX_STEP, 'passo dentro do teto no desktop');
  assert.ok(minD >= 30, 'nunca mais 8 candles boiando na tela');
  /* celular ~296px */
  const minM = z.minCount(296, 0);
  assert.ok(296 / minM <= z.MAX_STEP && minM >= 12, 'teto também no celular');
  /* aproximar sem parar para no teto, não em 8 */
  let count = 120;
  for (let i = 0; i < 60; i++) count = z.gestureCount(count, 0.87, 860, 0, 2000);
  assert.equal(count, minD, 'zoom máximo para no mínimo de candles');
  /* afastar com gesto para no piso de espaçamento */
  count = 120;
  for (let i = 0; i < 80; i++) count = z.gestureCount(count, 1.15, 860, 0, 5000);
  assert.equal(count, z.maxCount(860), 'zoom mínimo do gesto tem piso');
  assert.ok(860 / count >= z.MIN_STEP, 'candles não espremem no gesto');
  /* já além do limite (período Máx): retorno gradual, sem salto */
  assert.ok(z.gestureCount(1500, 0.87, 860, 0, 5000) > 1000,
    'sair do Máx aproximando é gradual');
  assert.equal(z.gestureCount(8, 0.87, 860, 0, 2000), 8,
    'já esticado não estica mais (normalização corrige a vista)');
});

test('Zoom (protótipo): preço limitado e roda suave proporcional', () => {
  const z = loadZoom();
  let r = { zoom: 1, center: 100 };
  for (let i = 0; i < 40; i++) r = z.priceZoom(r.zoom, r.center, 100, 1.12);
  assert.equal(r.zoom, z.PRICE_MAX, 'zoom de preço para em 3,5x (era 12x)');
  for (let i = 0; i < 40; i++) r = z.priceZoom(r.zoom, r.center, 100, 0.9);
  assert.equal(r.zoom, z.PRICE_MIN, 'afastar preço para em 0,4x');
  /* âncora fica na mesma altura: centro compensa */
  const a = z.priceZoom(1, 100, 110, 2);
  assert.equal(a.center, 105, 'âncora preservada no zoom vertical');
  /* roda: clique ~12%, trackpad fino bem menos, sinal certo */
  assert.ok(z.wheelFactor(100, 0, false) > 1.1 &&
    z.wheelFactor(100, 0, false) < 1.13, 'clique de roda afasta ~12%');
  assert.ok(z.wheelFactor(-4, 0, false) < 1 &&
    z.wheelFactor(-4, 0, false) > 0.99, 'trackpad fino é suave');
  assert.ok(z.wheelFactor(-10, 0, true) < 0.93, 'pinça do trackpad responde');
  /* guarda só no protótipo, oficial intocada */
  assert.match(js, /installZoomGuard/, 'guarda instalada no protótipo');
  assert.doesNotMatch(official, /ZoomCore|prototipo-liquidez/,
    'oficial não carrega a guarda nem o protótipo');
});
