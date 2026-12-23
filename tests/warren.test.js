import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const src = read('js/modules/13-warren.js');
const core = src.split('/*WARREN-CORE-START*/')[1].split('/*WARREN-CORE-END*/')[0];
const WarrenCore = new Function(core + ';return WarrenCore;')();

function bars(n, fn) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = fn(i);
    out.push({ t: 1700000000 + i * 3600, o: c * 0.999, h: c * 1.004,
      l: c * 0.996, c, v: 1000000 + (i % 7) * 120000 });
  }
  return out;
}
const up = bars(220, (i) => 20 * Math.pow(1.004, i) * (1 + 0.01 * Math.sin(i / 6)));
const down = bars(220, (i) => 60 * Math.pow(0.996, i) * (1 + 0.01 * Math.sin(i / 6)));
const flat = bars(220, (i) => 30 + 0.4 * Math.sin(i / 5));

test('Warren: análise estruturada em tendência de alta', () => {
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m', tfLabel: '60m',
    flowScore: 78, flowSide: 1,
    strategies: ['Flow.IA — coloração.'] });
  assert.equal(a.ok, true);
  assert.equal(a.bias, 'comprador');
  assert.ok(['alta', 'média', 'baixa'].includes(a.confidence));
  const ids = a.sections.map((s) => s.id);
  for (const id of ['resumo','tendencia','momentum','volume','niveis','padrao',
                    'estrategias','cenarios','plano','riscos'])
    assert.ok(ids.includes(id), 'seção ' + id);
  assert.ok(a.summary.includes('TEST3') && a.summary.includes('delay'));
  assert.ok(!/% de chance|probabilidade de lucro/i.test(
    a.sections.flatMap((s) => s.lines).join(' ')), 'sem probabilidade inventada');
  assert.ok(a.plan && a.plan.side.startsWith('compra'));
  assert.ok(a.plan.stop < a.plan.trigger && a.plan.target > a.plan.trigger);
  assert.ok(Math.abs(a.plan.rr - 2) < 0.01, 'alvo 2R: ' + a.plan.rr);
  assert.equal(a.scenarios.length, 3);
});

test('Warren: baixa vira viés vendedor e lateral não força direção', () => {
  const d = WarrenCore.analyze(down, { ticker: 'TEST3', tf: '1d', tfLabel: '1D' });
  assert.equal(d.bias, 'vendedor');
  assert.ok(d.plan.stop > d.plan.trigger && d.plan.target < d.plan.trigger);
  const f = WarrenCore.analyze(flat, { ticker: 'TEST3', tf: '60m', tfLabel: '60m' });
  assert.ok(['neutro', 'comprador', 'vendedor'].includes(f.bias));
  if (f.bias === 'neutro') assert.ok(f.plan.side.startsWith('aguardar'));
});

test('Warren: suporte/resistência reais com distância percentual', () => {
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m', tfLabel: '60m' });
  for (const l of a.levels.supports) {
    assert.ok(l.price < a.price && l.distPct < 0 && l.touches >= 1);
  }
  for (const l of a.levels.resistances) {
    assert.ok(l.price > a.price && l.distPct > 0);
  }
  assert.ok(a.levels.supports.length >= 1, 'suporte mapeado na alta');
});

test('Warren: sem dados não inventa análise', () => {
  const a = WarrenCore.analyze([], { ticker: 'XXXX3', tf: '60m', tfLabel: '60m' });
  assert.equal(a.ok, false);
  assert.match(a.summary, /Sem candles reais/);
  const ans = WarrenCore.answer('Analise este gráfico', a);
  assert.match(ans.lines.join(' '), /Sem candles reais/);
});

test('Warren: intenções e honestidade sobre fundamento', () => {
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m', tfLabel: '60m' });
  assert.equal(WarrenCore.intentOf('Está em tendência?'), 'tendencia');
  assert.equal(WarrenCore.intentOf('Onde estão suporte e resistência?'), 'niveis');
  assert.equal(WarrenCore.intentOf('Qual o padrão?'), 'padrao');
  assert.equal(WarrenCore.intentOf('Monte um plano paper'), 'plano');
  assert.equal(WarrenCore.intentOf('Compare os tempos gráficos'), 'multitf');
  assert.equal(WarrenCore.intentOf('Vale comprar agora?'), 'comprar');
  const fund = WarrenCore.answer('Qual o preço-alvo dos analistas e o P/L?', a);
  assert.equal(fund.intent, 'fundamento');
  assert.match(fund.lines.join(' '), /Não tenho base fundamentalista/);
  const buy = WarrenCore.answer('Vale comprar agora?', a);
  assert.match(buy.lines.join(' '), /Não dou recomendação/);
  const full = WarrenCore.answer('Analise este gráfico', a);
  assert.match(full.lines.join(' '), /Resumo executivo/);
});

test('Warren: comparação multi-TF declara TF sem dado', () => {
  const rows = WarrenCore.multiTf([
    { tf: '15m', label: '15m', ticker: 'TEST3', bars: up },
    { tf: '60m', label: '60m', ticker: 'TEST3', bars: down },
    { tf: '1wk', label: '1S', ticker: 'TEST3', bars: [] },
  ]);
  assert.equal(rows[0].bias, 'comprador');
  assert.equal(rows[1].bias, 'vendedor');
  assert.equal(rows[2].ok, false);
  assert.match(rows[2].line, /indisponível/);
});

test('Warren: padrão entra com gatilho/invalidação/alvo', () => {
  const pattern = { name: 'Triângulo ascendente', status: 'formando',
    relevance: 80, score: 75,
    projection: { dir: 1, trigger: 52, target: 58, invalidation: 48,
      horizon: 20, missing: 'Falta fechar acima do gatilho.' } };
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m',
    tfLabel: '60m', pattern });
  const txt = a.sections.find((s) => s.id === 'padrao').lines.join(' ');
  assert.match(txt, /Triângulo ascendente/);
  assert.match(txt, /invalidação R\$ 48,00/);
  assert.equal(a.plan.patternTarget, 58);
});

test('Warren UI: botão, módulo, aba mobile, chat e ações', () => {
  const index = read('index.html');
  const css = read('css/app.css');
  const boot = read('js/modules/12-radar-boot.js');
  const panels = read('js/modules/09-panels.js');
  assert.ok(index.includes('id="warrenTopBtn"'), 'botão ao lado de Estratégias');
  assert.ok(index.indexOf('warrenTopBtn') < index.indexOf('stratTopBtn'));
  assert.ok(index.includes('data-mobile-tab="warren"'), 'aba mobile');
  assert.ok(index.includes('js/modules/13-warren.js'), 'módulo carregado');
  assert.ok(boot.includes("id:'warren'"), 'módulo no +Adicionar');
  assert.ok(panels.includes("state.panel==='warren'"), 'render no sidePanel');
  for (const m of ['WARREN_QUICK','Analise este gráfico','Vale comprar agora?',
                   'Compare os tempos gráficos','warrenInput','warrenRefresh',
                   'warrenCopy','warrenInd','warrenDraw','warrenToggleDraw','warrenClearDraw',
                   'warrenFixDraw','warrenDensity','warrenClear',
                   'flowia:warren:msgs','assistente do Flow.IA Terminal',
                   'Sem base fundamentalista'])
    assert.ok(src.includes(m), 'faltando: ' + m);
  for (const m of ['#warrenTopBtn','#sidePanel.warren-panel','.warren-msgs',
                   '.warren-q{min-height:44px}','86dvh'])
    assert.ok(css.includes(m), 'css faltando: ' + m);
  const sw = read('sw.js');
  assert.match(sw, /flow-ia-terminal-v14/);
  assert.ok(sw.includes('js/modules/13-warren.js'), 'sw shell warren');
});
