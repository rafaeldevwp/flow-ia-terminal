import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const modules = fs.readdirSync(path.join(root, 'js/modules')).sort();
const allJs = modules.map((m) => read('js/modules/' + m)).join('\n');
const index = read('index.html');

test('estrutura modular: 17 módulos + vendor, sem HTML gigante', () => {
  assert.equal(modules.length, 17);
  for (const f of ['indicators.js','strategies.js','engine.js','radar-core.js'])
    assert.ok(fs.existsSync(path.join(root, 'js/vendor', f)), f);
  assert.ok(index.length < 30000, 'index enxuto: ' + index.length);
  for (const m of modules) assert.ok(index.includes('js/modules/' + m), m);
});

test('paridade de funcionalidades (marcadores do protótipo)', () => {
  const markers = [
    'CandleClock','LIVE-CORE','DRAG-CORE','SEL-DELETE','PATTERN-DETECT',
    'IND-COLOR','HIT-ELEMENT','DRAW-TOOLS','STRAT-START',
    'projeção','Fibonacci','Flow.IA','Coloração','ARMADA',
    'Replay','logarítmica','comparação','snapshot','layout',
    'mãozinha','Heikin','Ichimoku','Supertrend','Williams',
  ];
  const hay = allJs + index + read('js/vendor/strategies.js');
  for (const m of markers) assert.ok(hay.toLowerCase().includes(m.toLowerCase()), 'faltando: ' + m);
});

test('dados: índice de líquidos e radar presentes', () => {
  const idx = JSON.parse(read('data-pro/index.json'));
  const tickers = idx.tickers || idx.papers || idx;
  const n = Array.isArray(tickers) ? tickers.length : Object.keys(tickers).length;
  assert.ok(n >= 240, 'papéis no índice: ' + n);
  const radar = JSON.parse(read('data-radar/radar.json'));
  assert.ok((radar.rows || []).length > 1000, 'linhas radar');
});

test('sw cache v24 lista todos os módulos', () => {
  const sw = read('sw.js');
  assert.match(sw, /flow-ia-terminal-v24/);
  for (const m of modules) assert.ok(sw.includes('js/modules/' + m), m);
});

test('mobile UX: abas inferiores, bottom sheet, toque longo', () => {
  const css = read('css/app.css');
  for (const m of ['MOBILE-FIRST UX','#mobileTabs{order:3','#sidePanel{left:0!important',
                   'env(safe-area-inset-bottom)','min-height:54px','font-size:16px'])
    assert.ok(css.includes(m), 'css mobile faltando: ' + m);
  assert.ok(allJs.includes("drag.mode='inspect'"), 'crosshair por toque longo');
  assert.ok(allJs.includes('bottom sheet fixo'), 'painel bottom sheet no celular');
  const radar = read('radar.html');
  assert.ok(radar.includes('tr.row{background:var(--panel)'), 'radar vira cards no celular');
});

test('regressão mobile: painel fora do toolrail, TFs visíveis, +Adicionar', () => {
  const css = read('css/app.css');
  for (const m of ['REGRESSÃO MOBILE v2','#addBtn{display:flex;width:44px',
                   '#chartHead .row2{flex-wrap:wrap;overflow:visible',
                   '.popover{position:fixed}','#legend{pointer-events:none}'])
    assert.ok(css.includes(m), 'css regressão faltando: ' + m);
  assert.ok(allJs.includes('document.body.appendChild(sp)'),
    'sidePanel precisa viver no body (backdrop-filter do rail prendia em 54px)');
  assert.ok(!allJs.includes('<div id="sidePanel"'),
    'sidePanel não pode nascer dentro do toolrail');
  assert.ok(allJs.includes("state.tool==='cursor'||state.tool==='hand'"),
    'legenda não seleciona indicador com ferramenta de desenho ativa');
});

test('instalável PWA: manifest, ícones PNG reais, botão instalar', () => {
  const man = JSON.parse(read('manifest.json'));
  assert.equal(man.display, 'standalone');
  assert.ok(man.name && man.short_name && man.start_url && man.scope);
  assert.notEqual(man.prefer_related_applications, true);
  const pngSize = (p) => { const b = fs.readFileSync(path.join(root, p));
    assert.equal(b.subarray(1, 4).toString(), 'PNG', p + ' assinatura');
    return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  const by = Object.fromEntries(man.icons.map(i => [i.src, i]));
  assert.deepEqual(pngSize('icons/icon-192.png'), [192, 192]);
  assert.deepEqual(pngSize('icons/icon-512.png'), [512, 512]);
  assert.deepEqual(pngSize('icons/icon-maskable-512.png'), [512, 512]);
  assert.deepEqual(pngSize('icons/apple-touch-icon.png'), [180, 180]);
  assert.equal(by['icons/icon-192.png'].sizes, '192x192');
  assert.equal(by['icons/icon-512.png'].sizes, '512x512');
  assert.equal(by['icons/icon-maskable-512.png'].purpose, 'maskable');
  assert.ok(index.includes('apple-touch-icon'), 'apple-touch-icon no head');
  assert.ok(index.includes('id="installBtn"'), 'botão instalar');
  assert.ok(allJs.includes('beforeinstallprompt'), 'prompt de instalação');
  const sw = read('sw.js');
  for (const i of ['icon-192.png','icon-512.png','icon-maskable-512.png'])
    assert.ok(sw.includes(i), 'sw shell ' + i);
});
