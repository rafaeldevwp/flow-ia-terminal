import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const js = fs.readFileSync(path.join(root, 'js/modules/20-estrutura.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/app.css'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const core = fs.readFileSync(path.join(root, 'js/modules/01-core.js'), 'utf8');
const strat = fs.readFileSync(path.join(root, 'js/modules/08-strategies.js'), 'utf8');
const render = fs.readFileSync(path.join(root, 'js/modules/04-drawings-render.js'), 'utf8');
const proto = fs.readFileSync(path.join(root, 'prototipo-estrutura.html'), 'utf8');
const official = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const version = fs.readFileSync(path.join(root, 'version.json'), 'utf8');

function loadCore() {
  const ctx = { console, Intl };
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  return ctx.StructureCore;
}
const mk = closes => closes.map((c, i) => {
  const o = i ? closes[i - 1] : c;
  return { t: 1767225600 + i * 3600, o,
    h: Math.max(o, c) + 0.4, l: Math.min(o, c) - 0.4, c, v: 1000 };
});
/* alta em degraus: topos e fundos ascendentes, fechamentos além
   dos topos anteriores = BOS de alta repetido */
const UP = [100, 103, 106, 104, 102, 105, 108, 111, 109, 107,
  110, 113, 116, 114, 112, 115, 118, 121, 119, 117,
  120, 123, 126, 124, 122, 125, 128, 131, 129, 127, 130, 133];
/* baixa em degraus e virada no fim: BOS de baixa, depois fecha
   além do último topo menor = CHoCH de alta */
const DOWN = [131, 128, 125, 127, 129, 126, 123, 120, 122, 124,
  121, 118, 115, 117, 119, 116, 113, 110, 112, 114,
  111, 108, 105, 107, 104, 101, 98, 100, 103, 106, 109, 112, 115];

test('Estrutura : BOS a favor na alta e na baixa', () => {
  const core = loadCore();
  const up = core.compute(mk(UP), { sensitivity: 'interna' });
  assert.equal(up.trend, 1, 'tendência de alta');
  assert.ok(up.events.length >= 3, 'vários BOS na subida');
  assert.ok(up.events.every(e => e.type === 'BOS' && e.dir === 1),
    'só BOS de alta numa subida limpa');
  const down = core.compute(mk(DOWN), { sensitivity: 'interna' });
  const bosDown = down.events.filter(e => e.type === 'BOS' && e.dir === -1);
  assert.ok(bosDown.length >= 3, 'vários BOS de baixa na descida');
});

test('Estrutura : CHoCH contra vira a tendência', () => {
  const core = loadCore();
  /* alta e depois perde o fundo que sustentava: CHoCH de baixa */
  const rev = [...UP.slice(0, 18), 118, 115, 112, 109, 106, 103,
    105, 108, 105, 102, 99, 96, 94, 92];
  const r = core.compute(mk(rev), { sensitivity: 'interna' });
  const choch = r.events.find(e => e.type === 'CHoCH' && e.dir === -1);
  assert.ok(choch, 'CHoCH de baixa após a alta');
  assert.equal(r.trend, -1, 'tendência virou para baixa');
  assert.ok(r.events.some(e => e.type === 'BOS' && e.dir === -1 &&
    e.breakIdx > choch.breakIdx),
    'depois do CHoCH, rompimento a favor já é BOS de baixa');
  /* baixa e depois rompe o topo menor: CHoCH de alta */
  const d = core.compute(mk(DOWN), { sensitivity: 'interna' });
  assert.ok(d.events.some(e => e.type === 'CHoCH' && e.dir === 1),
    'CHoCH de alta após a baixa');
  assert.equal(d.trend, 1, 'tendência virou para alta');
});

test('Estrutura : sem look-ahead, só fechamento rompe', () => {
  const core = loadCore();
  for (const sens of ['interna', 'externa']) {
    const r = core.compute(mk([...UP, ...DOWN]),
      { sensitivity: sens });
    const k = core.SENS[sens];
    r.events.forEach(e => {
      assert.ok(e.breakIdx >= e.pivotIdx + k,
        sens + ': rompimento só depois do pivô confirmar');
    });
  }
  /* pavio além do topo com fechamento de volta não é BOS */
  const bars = mk(UP);
  const before = core.compute(bars, { sensitivity: 'interna' });
  const wick = [...bars,
    { t: bars.at(-1).t + 3600, o: 133, h: 142, l: 132, c: 132.5, v: 1 },
    { t: bars.at(-1).t + 7200, o: 120.5, h: 121, l: 119, c: 120, v: 1 },
    { t: bars.at(-1).t + 10800, o: 120, h: 120.5, l: 118, c: 119, v: 1 },
    { t: bars.at(-1).t + 14400, o: 119, h: 120, l: 117, c: 118, v: 1 },
    { t: bars.at(-1).t + 18000, o: 118, h: 119, l: 116, c: 117, v: 1 },
    { t: bars.at(-1).t + 21600, o: 117, h: 118, l: 115, c: 116, v: 1 },
    { t: bars.at(-1).t + 25200, o: 116, h: 117, l: 114, c: 115, v: 1 },
    { t: bars.at(-1).t + 28800, o: 115, h: 116, l: 113, c: 114, v: 1 },
    { t: bars.at(-1).t + 32400, o: 114, h: 115, l: 112, c: 113, v: 1 },
    { t: bars.at(-1).t + 36000, o: 113, h: 114, l: 111, c: 112, v: 1 },
    { t: bars.at(-1).t + 39600, o: 112, h: 113, l: 110, c: 111, v: 1 },
    { t: bars.at(-1).t + 43200, o: 111, h: 112, l: 109, c: 110, v: 1 }];
  const after = core.compute(wick, { sensitivity: 'interna' });
  assert.ok(!after.events.some(e => e.dir === 1 && e.level > 140),
    'varredura de pavio não vira BOS de alta');
  assert.ok(before.events.length >= 1, 'série base tem estrutura');
  assert.equal(core.compute(mk(UP.slice(0, 10)),
    { sensitivity: 'interna' }).events.length, 0,
    'poucos candles: nenhuma marca inventada');
});

test('Estrutura : teto de marcas e sensibilidade', () => {
  const core = loadCore();
  const long = [];
  for (let r = 0; r < 8; r++) long.push(...UP, ...DOWN);
  const r = core.compute(mk(long), { sensitivity: 'interna' });
  assert.ok(r.total > 8, 'série longa gera muitos eventos');
  assert.equal(r.events.length, 8, 'teto de 8 marcas recentes');
  assert.ok(r.events.at(-1).breakIdx > r.events[0].breakIdx,
    'ficam os mais recentes');
  assert.equal(core.SENS.interna, 2);
  assert.equal(core.SENS.externa, 5);
});

test('Estrutura: oficial v30, protótipo redireciona sem remendo', () => {
  assert.match(official, /js\/modules\/20-estrutura\.js/,
    'oficial carrega o módulo de estrutura');
  assert.doesNotMatch(official, /prototipo-estrutura/,
    'oficial sem referência ao protótipo');
  assert.equal(fs.existsSync(path.join(root, 'js/prototipo-estrutura.js')),
    false, 'arquivo do protótipo removido');
  assert.match(proto, /location\.replace\('\.\/'\+location\.search\)/,
    'página do protótipo redireciona preservando a query');
  assert.match(proto, /FlowGraph/, 'redirect com o nome FlowGraph');
  assert.match(version, /"v30"/, 'oficial v30');
  assert.match(sw, /20-estrutura\.js/, 'módulo no precache do SW');
  assert.match(sw, /flow-ia-terminal-v30/, 'cache bump v30');
  assert.match(strat, /id="structRailBtn"/, 'botão no menu lateral');
  assert.ok(strat.indexOf('liqRailBtn') < strat.indexOf('structRailBtn'),
    'estrutura abaixo da liquidez no trilho');
  assert.match(core, /structure:\{on:false,sensitivity:'interna'\}/,
    'estado padrão desligado, sensibilidade interna');
  assert.match(render, /drawStructure\(\)/, 'desenha junto do gráfico');
  assert.match(css, /#structRailBtn\.on::after/, 'estado ativo com pontinho');
  assert.match(css, /#structRailBtn\{width:40px;height:44px;min-height:44px\}/,
    'alvo de toque de 44px no celular');
  assert.match(js, /grafico-pro:estrutura/, 'preferência salva no aparelho');
  assert.match(js, /proto-estrutura/, 'migra a preferência do protótipo');
  assert.match(js, /não é garantia/, 'legenda honesta');
  assert.match(js, /CHoCH/, 'marca CHoCH');
  assert.doesNotMatch(js, /Protótipo:/, 'sem texto de protótipo na oficial');
});
