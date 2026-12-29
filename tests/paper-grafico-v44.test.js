/* v46 — linhas do paper no gráfico oficial + universo expandido.
   Núcleo puro via vm (sem DOM), universo, busca e versão/shell. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

function loadCore() {
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read('js/modules/29-paper-macd.js'), sandbox);
  vm.runInNewContext(read('js/modules/32-paper-universo.js'), sandbox);
  vm.runInNewContext(read('js/modules/33-paper-grafico.js'), sandbox);
  return sandbox;
}

const open = { open: { entry: 12.79, stop: 12.20, target: 13.97,
  riskDist: 0.59, entryDate: '2026-12-28', signalDate: '2026-12-23' },
  pending: null };
const pending = { open: null, pending: { signalClose: 40.10,
  signalDate: '2026-12-28', atr: 0.80 } };

test('v46: versão, shell e scripts do paper no gráfico', () => {
  const idx = read('index.html'), sw = read('sw.js');
  assert.match(idx, /appVersion">v48</);
  assert.equal(JSON.parse(read('version.json')).version, 'v48');
  assert.match(sw, /flow-ia-terminal-v48/);
  for (const f of ['css/paper-grafico.css',
    'js/modules/32-paper-universo.js', 'js/modules/33-paper-grafico.js']) {
    assert.ok(idx.includes(f), f + ' no index');
    assert.ok(sw.includes(f), f + ' no SW');
  }
  assert.ok(idx.indexOf('29-paper-macd') <
    idx.indexOf('33-paper-grafico'), 'motor antes das linhas');
});

test('universo expandido: 259 papéis, 64 BDRs, oficiais dentro', () => {
  const s = loadCore();
  const u = s.FG_PAPER_UNIVERSO;
  assert.equal(u.length, 259);
  assert.equal(u.filter(x => x.k === 'BDR').length, 64);
  assert.equal(new Set(u.map(x => x.t)).size, 259, 'sem duplicar');
  assert.ok(u.every(x => x.v >= 1), 'vol. médio >= R$ 1 mi/dia');
  for (const t of ['VLID3', 'EXXO34', 'SANB3'])
    assert.ok(u.some(x => x.t === t), t + ' novo no universo');
  for (const t of s.PaperMacdCore.RULE.universe)
    assert.ok(u.some(x => x.t === t), t + ' oficial no universo');
  assert.equal(s.PaperMacdCore.RULE_HASH, 'b625b696',
    'regra congelada intacta');
  assert.equal(s.PaperMacdCore.RULE.universe.length, 20);
});

test('escopo: oficial x exploração x fora', () => {
  const s = loadCore();
  const PG = s.PaperGraficoCore;
  const off = s.PaperMacdCore.RULE.universe, u = s.FG_PAPER_UNIVERSO;
  assert.equal(PG.scopeOf('ITSA4', off, u), 'oficial');
  assert.equal(PG.scopeOf('NVDC34', off, u), 'exploracao');
  assert.equal(PG.scopeOf('CYRE3', off, u), 'exploracao');
  assert.equal(PG.scopeOf('VLID3', off, u), 'exploracao');
  assert.equal(PG.scopeOf('EXXO34', off, u), 'exploracao');
  assert.equal(PG.scopeOf('XXXX9', off, u), 'fora');
});

test('linhas: aberta tem Agora/entrada/stop/alvo; pendente só sinal', () => {
  const { PaperGraficoCore: PG } = loadCore();
  const lines = PG.linesFor(open, 13.00);
  assert.equal(lines.map(l => l.role).join(','),
    'agora,alvo,entrada,stop');
  assert.match(lines[0].label, /Agora 13,00 · \+0,36R · \+1,6%/);
  assert.equal(lines[0].color, '#22c55e');
  assert.match(lines[2].label, /Paper entrada 12,79/);
  assert.equal(lines[3].dash.join(','), '6,4');
  const neg = PG.linesFor(open, 12.50);
  assert.equal(neg[0].color, '#f87171');
  assert.match(neg[0].label, /−0,49R/);
  const pend = PG.linesFor(pending, 41);
  assert.equal(pend.length, 1);
  assert.equal(pend[0].role, 'pendente');
  assert.equal(pend[0].price, 40.10);
  assert.equal(PG.linesFor({ open: null, pending: null }, 10).length, 0);
  assert.equal(PG.linesFor(null, 10).length, 0);
  assert.equal(PG.levelsFor(open).join(','), '13.97,12.79,12.2',
    'escala sem a linha Agora');
});

test('parcial: R, %, por ação e por R$ 10 mil paper', () => {
  const { PaperGraficoCore: PG } = loadCore();
  const pt = PG.partial(open, 13.00);
  assert.ok(Math.abs(pt.r - 0.21 / 0.59) < 1e-9);
  assert.ok(Math.abs(pt.pct - 0.21 / 12.79 * 100) < 1e-9);
  assert.ok(Math.abs(pt.per10k - 164.19) < 0.1);
  assert.equal(PG.partial(open, null), null);
  assert.equal(PG.partial(pending, 41), null);
});

test('busca: 259 na seleção com rótulo exploração/BDR', () => {
  const src = read('js/modules/11-search-desk.js');
  assert.match(src, /FG_PAPER_UNIVERSO/);
  assert.match(src, /paper exploração/);
  assert.match(src, /BDR \(câmbio embutido\)/);
  assert.match(src, /paper oficial \(20\)/);
});

test('módulo: sem gravar no paper oficial, replay esconde', () => {
  const src = read('js/modules/33-paper-grafico.js');
  assert.ok(!src.includes('localStorage'),
    'não grava nada (validação intacta)');
  assert.match(src, /replayOn\(\)/);
  assert.match(src, /modo exploração|Modo exploração/);
  assert.match(src, /delay ~15 min/i);
  assert.match(src, /Tentar de novo/);
});
