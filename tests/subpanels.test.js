import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

/* Extrai o núcleo puro (DragCore) do módulo 01 e avalia sem DOM. */
const core = read('js/modules/01-core.js');
const dragSrc = core.slice(core.indexOf('const DragCore='),
  core.indexOf('/*DRAG-CORE-END*/') > 0
    ? core.indexOf('/*DRAG-CORE-END*/') : core.indexOf('const fmt='));
const DragCore = new Function(dragSrc + ';return DragCore;')();

test('painéis inferiores: altura mínima legível, sem compressão proporcional', () => {
  /* 4 painéis num espaço de 240px: antes cada um caía para ~44-60px e os
     níveis sumiam; agora cada um mantém o mínimo e a pilha rola. */
  const panes = ['a', 'b', 'c', 'd'].map(uid => ({ uid, h: 56 }));
  const layout = DragCore.subLayout(panes, 240, 126);
  for (const row of layout)
    assert.ok(row.h >= DragCore.SUB_MIN_H, 'altura legível: ' + row.h);
  assert.ok(layout.total > 240, 'total excede o espaço (rola por dentro)');
  assert.equal(layout.overflow, layout.total - 240);
  assert.equal(layout[1].top, layout[0].h);
});

test('painéis inferiores: altura salva antiga/comprimida volta ao legível', () => {
  const layout = DragCore.subLayout([{ uid: 'rsi', h: 44 }], 300, 148);
  assert.ok(layout[0].h >= DragCore.SUB_MIN_H);
  const big = DragCore.subLayout([{ uid: 'rsi', h: 9999 }], 900, 148);
  assert.equal(big[0].h, DragCore.SUB_MAX_H);
  const min = DragCore.subLayout([{ uid: 'rsi', h: 200, min: true }], 300, 148);
  assert.equal(min[0].h, DragCore.SUB_HEAD_H);
});

test('painéis inferiores: expandir conjunto e maximizar um painel', () => {
  const panes = [{ uid: 'rsi', h: 126 }, { uid: 'macd', h: 126 }];
  const normal = DragCore.subLayout(panes, 420, 126);
  const expanded = DragCore.subLayout(panes, 420, 126, { expanded: true });
  assert.ok(expanded[0].h >= DragCore.SUB_EXPANDED_H);
  assert.ok(expanded.total > normal.total);
  const max = DragCore.subLayout(panes, 420, 126, { maxUid: 'macd' });
  assert.equal(max[0].h, DragCore.SUB_HEAD_H, 'outro vira cabeçalho temporário');
  assert.ok(max[1].h >= 380, 'maximizado usa a área: ' + max[1].h);
  assert.equal(max[1].maximized, true);
  /* restaurar: sem maxUid, alturas pedidas voltam intactas */
  const back = DragCore.subLayout(panes, 420, 126);
  assert.deepEqual(back.map(r => r.h), [126, 126]);
});

test('divisória: arrastar para cima expande, para baixo reduz', () => {
  assert.equal(DragCore.subDragHeight(140, -60), 200, 'cima expande');
  assert.equal(DragCore.subDragHeight(140, 40), DragCore.SUB_MIN_H,
    'baixo reduz até o mínimo legível');
  assert.equal(DragCore.subDragHeight(140, -9999), DragCore.SUB_MAX_H);
});

test('rolagem interna da pilha fica dentro do excedente', () => {
  assert.equal(DragCore.subScrollClamp(-50, 500, 240), 0);
  assert.equal(DragCore.subScrollClamp(999, 500, 240), 260);
  assert.equal(DragCore.subScrollClamp(120, 200, 240), 0, 'sem excedente, sem rolagem');
});

test('rótulos de nível sem sobreposição dentro do painel', () => {
  const items = [
    { txt: '100', y: 62 }, { txt: '70', y: 80 }, { txt: '50', y: 88 },
    { txt: '30', y: 96 }, { txt: '0', y: 150 }];
  const out = DragCore.levelLabelYs(items, 60, 152, 15);
  const ys = out.map(r => r.y);
  for (let i = 1; i < ys.length; i++)
    assert.ok(ys[i] - ys[i - 1] >= 15, 'gap entre rótulos: ' + ys.join(','));
  assert.ok(Math.min(...ys) >= 60 && Math.max(...ys) <= 152);
  assert.deepEqual(out.map(r => r.txt), ['100', '70', '50', '30', '0'],
    'ordem preservada');
});

test('níveis dos osciladores incluem meio e zero', () => {
  const ind = read('js/modules/02-indicators.js');
  for (const m of ['levels:[30,50,70]', 'levels:[20,50,80]', 'levels:[0]',
                   'levels:[-100,0,100]', 'levels:[-80,-50,-20]'])
    assert.ok(ind.includes(m), 'nível faltando: ' + m);
});

test('UI: divisória grande, barra da área, botões e rolagem', () => {
  const render = read('js/modules/04-drawings-render.js');
  const interaction = read('js/modules/05-interaction.js');
  const css = read('css/app.css');
  for (const m of ['sub-grip', 'data-sub-more', 'data-sub-less', 'data-sub-max',
                   'data-subarea-toggle', 'data-subarea-reset', 'subScrollbar',
                   'toggleSubPaneExpanded', 'resetSubArea', 'loadSubArea',
                   'ensureSubPaneVisible'])
    assert.ok(render.includes(m), 'render faltando: ' + m);
  assert.ok(render.includes('DragCore.subDragHeight(startH,dy)'),
    'arrasto usa a direção corrigida');
  assert.ok(!render.includes('startH+(ev.clientY-startY),56,460'),
    'sinal invertido antigo não pode voltar');
  assert.ok(interaction.includes("zone==='sub'&&geom.subOverflow>0"),
    'roda/arrasto sobre indicadores rola a pilha');
  for (const m of ['.sub-divider{top:-4px;height:28px;z-index:5}',
                   '.sub-divider{height:32px;top:-4px}',
                   '#subAreaBar{', '#subScrollbar{', '.sub-grip{',
                   'cursor:ns-resize'])
    assert.ok(css.includes(m), 'css faltando: ' + m);
  assert.ok(!css.includes('.sub-divider{top:-15px'),
    'divisória não cobre a faixa de datas (arrastar o eixo do tempo)');
  const sw = read('sw.js');
  assert.match(sw, /flow-ia-terminal-v28/);
});
