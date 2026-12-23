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
const f2 = (v) => v.toLocaleString('pt-BR',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
const flat = bars(220, (i) => 30 + 1.1 * Math.sin(i / 3 + 2.4));
const pattern = { type: 'pat_tri_asc', name: 'Triângulo ascendente',
  status: 'formando', relevance: 80, score: 75,
  pts: [{ t: up[150].t, p: 34, i: 150 }, { t: up[170].t, p: 40, i: 170 },
        { t: up[190].t, p: 37, i: 190 }, { t: up[210].t, p: 40, i: 210 }],
  projection: { dir: 1, trigger: 40, target: 46, invalidation: 36,
    horizon: 18, targetBand: 0.4, trigIdx: 224, endIdx: 237, failEnd: 33,
    confirmPath: [{ i: 219, p: up[219].c }, { i: 224, p: 40 },
                  { i: 230, p: 43 }, { i: 237, p: 46 }],
    failPath: [{ i: 219, p: up[219].c }, { i: 226, p: 36 },
               { i: 232, p: 33 }],
    missing: 'Falta fechar acima do gatilho.' } };

test('Warren desenha plano comprador coerente com o texto', () => {
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m',
    tfLabel: '60m', pattern });
  assert.equal(a.bias, 'comprador');
  const d = WarrenCore.buildDrawings(a, up,
    { density: 'completa', createdAt: 123 });
  const byRole = Object.fromEntries(d.map((x) => [x.warrenRole, x]));
  for (const role of ['support-zone', 'resistance-zone', 'trend-channel',
    'fib-retracement', 'fib-extension', 'pattern', 'pattern-projection',
    'pattern-target-zone', 'plan-risk-zone', 'plan-reward-zone',
    'plan-entry', 'plan-stop', 'plan-target1', 'plan-target2',
    'plan-marker', 'invalidation', 'alt-scenario'])
    assert.ok(byRole[role], 'desenho ' + role);
  assert.equal(byRole['plan-entry'].pts[0].p, a.plan.trigger);
  assert.equal(byRole['plan-stop'].pts[0].p, a.plan.stop);
  assert.equal(byRole['plan-target1'].pts[0].p, a.plan.target1);
  assert.equal(byRole['plan-target2'].pts[0].p, a.plan.target);
  assert.ok(Math.abs((a.plan.target1 - a.plan.trigger) - a.plan.risk) < 1e-9);
  assert.ok(Math.abs((a.plan.target - a.plan.trigger) - 2 * a.plan.risk) < 1e-9);
  const planTxt = a.sections.find((s) => s.id === 'plano').lines.join(' ');
  for (const v of [a.plan.trigger, a.plan.stop, a.plan.target1, a.plan.target])
    assert.ok(planTxt.includes('R$ ' + f2(v)), 'texto cita R$ ' + f2(v));
  for (const x of d) {
    assert.equal(x.origin, 'warren');
    assert.equal(x.warrenTicker, 'TEST3');
    assert.equal(x.warrenTf, '60m');
    assert.equal(x.warrenAt, 123);
    assert.equal(x.warrenAnalysisKey, a.contextKey);
    assert.ok(x.warrenLabel && x.color);
    assert.ok(x.pts.every((q) => isFinite(q.t) && isFinite(q.p)));
  }
  assert.equal(byRole['plan-entry'].color, WarrenCore.WARREN_COLORS.entry);
  assert.equal(byRole['plan-stop'].color, WarrenCore.WARREN_COLORS.stop);
  assert.equal(byRole['plan-target2'].color, WarrenCore.WARREN_COLORS.target);
});

test('Warren desenha plano vendedor e neutro só condicional', () => {
  const d = WarrenCore.analyze(down, { ticker: 'TEST3', tf: '1d', tfLabel: '1D' });
  assert.equal(d.bias, 'vendedor');
  const dd = WarrenCore.buildDrawings(d, down, { density: 'simples' });
  const entry = dd.find((x) => x.warrenRole === 'plan-entry');
  const stop = dd.find((x) => x.warrenRole === 'plan-stop');
  const target = dd.find((x) => x.warrenRole === 'plan-target2');
  assert.ok(stop.pts[0].p > entry.pts[0].p && target.pts[0].p < entry.pts[0].p);
  assert.ok(dd.some((x) => x.type === 'arrow_down'));
  assert.ok(!dd.some((x) => x.warrenRole === 'fib-extension'),
    'densidade simples não polui com extensão');

  const f = WarrenCore.analyze(flat, { ticker: 'TEST3', tf: '60m', tfLabel: '60m' });
  assert.equal(f.bias, 'neutro', 'fixture lateral neutra, score ' + f.score);
  assert.equal(f.plan.trigger, null, 'neutro não força entrada');
  const fd = WarrenCore.buildDrawings(f, flat, { density: 'simples' });
  assert.ok(!fd.some((x) => x.warrenRole === 'plan-entry'));
  assert.ok(fd.some((x) => x.warrenRole === 'cond-long-entry'));
  assert.ok(fd.some((x) => x.warrenRole === 'cond-short-entry'));
  assert.ok(fd.filter((x) => /cond-.*-entry/.test(x.warrenRole))
    .every((x) => x.dash), 'condicional tracejado');
});

test('grupo Warren substitui/limpa/oculta/fixa sem tocar no manual', () => {
  const manual = { type: 'trend', pts: [{ t: 1, p: 10 }, { t: 2, p: 11 }] };
  const legacy = { type: 'hline', pts: [{ t: 1, p: 9 }], warren: true };
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m', tfLabel: '60m' });
  const fresh = WarrenCore.buildDrawings(a, up, {});
  const replaced = WarrenCore.replaceWarrenGroup([manual, legacy], fresh);
  assert.equal(replaced[0], manual, 'manual preservado');
  assert.ok(!replaced.includes(legacy), 'legado Warren substituído');
  assert.equal(replaced.length, fresh.length + 1);

  const hidden = WarrenCore.toggleWarrenGroup(replaced);
  assert.ok(hidden.filter(WarrenCore.isWarrenDrawing)
    .every((x) => x.warrenHidden));
  assert.ok(!hidden[0].warrenHidden, 'manual não oculta junto');
  const shown = WarrenCore.toggleWarrenGroup(hidden);
  assert.ok(shown.filter(WarrenCore.isWarrenDrawing)
    .every((x) => !x.warrenHidden));

  const fixed = WarrenCore.fixWarrenGroup(replaced);
  assert.ok(!fixed.some(WarrenCore.isWarrenDrawing));
  assert.ok(fixed.slice(1).every((x) => x.fixedFromWarren && x.warrenLabel));
  const afterFix = WarrenCore.replaceWarrenGroup(fixed, fresh);
  assert.equal(afterFix.length, fixed.length + fresh.length,
    'fixado sobrevive à reanálise');

  assert.deepEqual(WarrenCore.clearWarrenGroup(replaced), [manual]);
  assert.deepEqual(WarrenCore.buildDrawings({ ok: false }, []), []);
});

test('Warren UI desenha ao analisar e expõe controles do grupo', () => {
  const render = read('js/modules/04-drawings-render.js');
  const inter = read('js/modules/05-interaction.js');
  const panels = read('js/modules/09-panels.js');
  const css = read('css/app.css');
  for (const m of ['warrenApplyDrawings', 'Desenhar no gráfico',
    'Ocultar desenhos do Warren', 'Limpar desenhos do Warren',
    'Fixar como meus desenhos', 'warrenDensity', 'flowia:warren:drawprefs',
    'warrenDrawChip', 'Desenhei no gráfico'])
    assert.ok(src.includes(m), 'faltando: ' + m);
  assert.ok(src.includes("intent==='analise'||intent==='plano'"),
    'pergunta de análise/plano desenha');
  assert.ok(render.includes('warrenLabels') &&
    render.includes('DragCore.placeLabels(ordered'),
    'etiquetas anti-colisão');
  assert.ok(render.includes('warrenVisible') &&
    render.includes('warrenHorizon'), 'escala/futuro incluem Warren');
  assert.ok(inter.includes('warrenHidden') &&
    inter.includes('warrenZone'), 'oculto não captura; zona só pela borda');
  assert.ok(panels.includes('d.warrenLabel'), 'lista de desenhos rotula Warren');
  assert.ok(css.includes('.warren-density'), 'css densidade');
  const sw = read('sw.js');
  assert.match(sw, /flow-ia-terminal-v20/);
});

test('simples é limpo: teto de objetos/etiquetas e fusão de níveis', () => {
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m',
    tfLabel: '60m', pattern });
  const sel = WarrenCore.drawSelection(a, up);
  const d = WarrenCore.buildDrawings(a, up, { density: 'simples' });
  assert.ok(d.length <= sel.maxObjects, d.length + ' objetos');
  assert.ok(d.filter((x) => !x.warrenNoLabel).length <= sel.maxLabels);
  assert.equal(d.length, sel.objects, 'seleção bate com o desenhado');
  const roles = d.map((x) => x.warrenRole);
  for (const r of ['plan-entry', 'plan-stop', 'plan-target2', 'pattern',
    'pattern-projection'])
    assert.ok(roles.includes(r), 'essencial ' + r);
  for (const r of ['support-zone', 'resistance-zone', 'fib-retracement',
    'fib-extension', 'plan-target1', 'trend-channel'])
    assert.ok(!roles.includes(r), 'poluição fora: ' + r);
  assert.ok(d.every((x) => x.warrenClean === 1 && x.warrenExplain),
    'grupo limpo marcado p/ migrar o antigo poluído');
  assert.match(sel.explanation, /Desenhei só o essencial/);
  assert.match(sel.explanation, /padrão Triângulo ascendente com relevância 80/);
  /* etiquetas curtas */
  assert.ok(d.filter((x) => !x.warrenNoLabel)
    .every((x) => x.warrenLabel.length <= 40),
    d.map((x) => x.warrenLabel).join(' | '));
  /* completa continua mostrando tudo */
  const full = WarrenCore.buildDrawings(a, up, { density: 'completa' });
  assert.ok(full.length > d.length + 5, 'completa é o modo tudo');
});

test('padrão fraco não desenha no simples; forte com alvo fundido', () => {
  const weak = { ...pattern, relevance: 40, score: 38 };
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m',
    tfLabel: '60m', pattern: weak });
  const d = WarrenCore.buildDrawings(a, up, { density: 'simples' });
  assert.ok(!d.some((x) => x.warrenRole.startsWith('pattern')),
    'padrão fraco fora do gráfico limpo');
  assert.ok(WarrenCore.drawSelection(a, up).skipped
    .some((s) => s.kind === 'pattern'));
  /* alvo do padrão colado no alvo 2R funde na etiqueta, sem zona extra */
  const a2 = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m',
    tfLabel: '60m' });
  const fused = { ...pattern, projection: { ...pattern.projection,
    target: a2.plan.target } };
  const a3 = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m',
    tfLabel: '60m', pattern: fused });
  const d3 = WarrenCore.buildDrawings(a3, up, { density: 'simples' });
  assert.ok(!d3.some((x) => x.warrenRole === 'pattern-target-zone'));
  assert.match(d3.find((x) => x.warrenRole === 'plan-target2').warrenLabel,
    /alvo do padrão/);
});

test('neutro simples: só gatilhos condicionais enxutos', () => {
  const f = WarrenCore.analyze(flat, { ticker: 'TEST3', tf: '60m',
    tfLabel: '60m' });
  const d = WarrenCore.buildDrawings(f, flat, { density: 'simples' });
  assert.ok(d.length <= 6, d.length + ' objetos no neutro');
  assert.ok(!d.some((x) => /risk-zone|reward-zone|target|stop|marker/
    .test(x.warrenRole)), 'sem plano forçado desenhado');
  const long = d.find((x) => x.warrenRole === 'cond-long-entry');
  const short = d.find((x) => x.warrenRole === 'cond-short-entry');
  assert.match(long.warrenLabel, /Compra se fechar >/);
  assert.match(short.warrenLabel, /Venda se fechar </);
  assert.match(WarrenCore.drawSelection(f, flat).explanation,
    /viés neutro/);
});

test('entrada que é a resistência vira uma linha só', () => {
  const a = WarrenCore.analyze(up, { ticker: 'TEST3', tf: '60m',
    tfLabel: '60m' });
  const d = WarrenCore.buildDrawings(a, up, { density: 'simples' });
  const entry = d.find((x) => x.warrenRole === 'plan-entry');
  if (a.levels.resistances[0] &&
      Math.abs(a.levels.resistances[0].price - a.plan.trigger) <
        0.35 * a.metrics.atr) {
    assert.ok(!d.some((x) => x.warrenRole === 'resistance-line'),
      'resistência não duplica a entrada');
    assert.match(entry.warrenLabel, /= resistência/);
  }
  assert.ok(!d.some((x) => x.type === 'fib'),
    'grade de Fibonacci nunca entra no simples');
});
