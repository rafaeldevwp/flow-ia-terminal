import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const css = read('css/app.css');
const index = read('index.html');
const panels = read('js/modules/09-panels.js');
const search = read('js/modules/11-search-desk.js');
const investing = read('js/modules/10-investing.js');

test('lote1: cabeçalho mobile 2 linhas + landscape compacto por altura', () => {
  assert.ok(css.includes('LOTE 1 — layout/UX'));
  assert.ok(css.includes('@media(max-height:500px) and (max-width:1024px)'));
  assert.ok(css.includes('#chartHead .row1{display:none}'), 'landscape sem linha de abas');
  assert.ok(css.includes('#chartHead .row2{flex-wrap:nowrap'), 'linha 2 única no celular');
  assert.ok(css.includes('footer#status{display:none}'), 'landscape sem rodapé');
});

test('lote1: menu Mais alcança o que a largura esconde', () => {
  assert.ok(index.includes('id="moreBtn"'));
  for (const id of ['liveRefreshBtn','warrenTopBtn','radarTopBtn','newsTopBtn',
                    'eyeBtn','compareBtn','chartTypeBtn','maxBtn'])
    assert.ok(panels.includes("['" + id + "'"), 'Mais sem ' + id);
  assert.ok(panels.includes('data-more-interval'), 'intervalo no Mais');
  assert.ok(css.includes('@media(max-width:1919px){#moreBtn{display:inline-flex}}'));
});

test('lote1: popovers exclusivos, Esc/clique fora, resultados fecham', () => {
  assert.ok(panels.includes('function closePopovers'));
  assert.ok(panels.includes('POPOVER_PAIRS'));
  assert.ok(css.includes('.popover,.menu-pop{max-height:calc(100dvh - 72px);overflow-y:auto'));
  assert.ok(search.includes("e.key==='Escape'){e.preventDefault()"), 'Esc não reabre busca');
  assert.ok(search.includes('closePopovers()'), 'buscar fecha popovers');
});

test('lote1: busca exato antes de importar', () => {
  assert.ok(search.includes('const rank=x=>x.t===q?0'));
  assert.ok(search.includes('!all.some(x=>x.t===q)'), 'importar só fora do catálogo');
});

test('lote1: bottom sheet não bloqueia abas; arrasto/toque fora fecha', () => {
  assert.ok(css.includes('bottom:calc(54px + var(--sab))!important'));
  assert.ok(panels.includes('bindSheetGestures'));
  assert.ok(panels.includes("closest('#mobileTabs')"), 'aba decide, sheet não bloqueia');
  assert.ok(search.includes("state.panel==='warren'"), 'aba Warren ativa');
});

test('lote1: legenda expansível, toolrail com pista, replay primeiro', () => {
  assert.ok(index.includes('id="legendToggle"') && index.includes('id="toolrailHint"'));
  assert.ok(panels.includes('syncLegendToggle') && panels.includes('syncToolrailHint'));
  assert.ok(investing.indexOf('id="replayBtn"') < investing.indexOf('data-range'),
    'Replay antes dos períodos');
  assert.ok(css.includes('#countdown{order:-1'), 'contador visível');
});

test('lote1: safe-area, reduced-motion, aria tabs/canvas', () => {
  for (const m of ['env(safe-area-inset-left','env(safe-area-inset-right',
                   'prefers-reduced-motion:reduce','pointer:coarse'])
    assert.ok(css.includes(m), 'css faltando ' + m);
  assert.ok(index.includes('role="tablist"') && index.includes('role="tab"'));
  assert.ok(index.includes('<canvas id="chart" tabindex="0" role="img"'));
  assert.ok(panels.includes('syncAriaTabs'));
  assert.ok(css.includes('.rp-tabs{flex-wrap:wrap}'), 'abas do painel sem corte');
});

test('validação v18: painel desktop não nasce fora da tela', () => {
  assert.ok(panels.includes('panel.style.maxHeight=Math.max(240,innerHeight-top-10)'),
    'altura máxima do sidePanel respeita o topo real');
  assert.ok(panels.includes('innerHeight-top-10'),
    'tamanho salvo do painel também é limitado pelo topo');
});
