import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('index.html');
const css = read('css/app.css');
const boot = read('js/modules/12-radar-boot.js');
const panels = read('js/modules/09-panels.js');

test('botões de mostrar/esconder a área do módulo existem', () => {
  assert.match(html, /id="moduleToggleBtn"/);
  assert.match(html, /id="moduleShowTab" hidden/);
  assert.match(html, /id="rpToggle" title="Esconder a área do módulo/);
  assert.match(boot, /\$\('rpToggle'\)\.onclick=\(\)=>setModuleHidden\(true\)/);
  assert.match(boot, /mtb\.onclick=\(\)=>toggleModuleArea\(\)/);
  assert.match(boot, /mst\.onclick=\(\)=>toggleModuleArea\(\)/);
});

test('esconder libera a largura toda e o estado persiste', () => {
  assert.match(css, /body\.module-hidden #rightPanel\{display:none\}/);
  assert.match(boot, /MODULE_HIDDEN_KEY='grafico-pro:modulo-oculto'/);
  assert.match(boot, /localStorage\.setItem\(MODULE_HIDDEN_KEY,hidden\?'1':'0'\)/);
  assert.match(boot, /function restoreModuleHidden\(\)/);
  assert.match(boot, /restoreModuleHidden\(\);/);
  /* largura do módulo é reaplicada ao exibir de novo */
  assert.match(boot, /applyRpWidth\(\);\n  \}\n  syncModuleToggle\(\);resize\(\);/);
});

test('abrir módulo pelo +Adicionar/abas/topbar exibe a área de novo', () => {
  assert.match(boot, /if\(opts\.show!==false\)\{\n    if\(moduleHidden\(\)\)setModuleHidden\(false\);/);
  /* boot com módulo salvo não força exibição (respeita escondido) */
  assert.match(boot, /setRightModule\(savedMod,\{show:false\}\)/);
  /* ?module= explícito mostra */
  assert.match(boot, /if\(_qm==='noticias'\|\|_qm==='radar'\|\|_qm==='posicoes'\)setRightModule\(_qm\);/);
});

test('celular: esconder volta ao Gráfico e as abas seguem acessíveis', () => {
  assert.match(boot, /document\.body\.dataset\.mobile='grafico';syncMobileTabs\(\);/);
  assert.match(css, /@media\(max-width:900px\)\{\n  #moduleToggleBtn\{display:none\}/);
  /* rpToggle visível no celular dentro do módulo, alvo de 44px */
  assert.match(css, /#rpToggle\{display:block;width:44px;height:44px/);
  /* menu Mais oferece mostrar/esconder no celular */
  assert.match(panels, /\['moduleToggleBtn',\(\)=>typeof moduleHidden/);
});

test('atalho Ctrl+\\ alterna a área, sem disparar digitando', () => {
  assert.match(panels, /\(e\.ctrlKey\|\|e\.metaKey\)&&e\.key==='\\\\'/);
  assert.match(panels, /!\/INPUT\|TEXTAREA\|SELECT\/\.test\(document\.activeElement\.tagName\)/);
  assert.match(html, /Ctrl\+\\<\/b> mostra\/esconde a área do módulo/);
});

test('visual minimalista: listas sem cartão, abas sublinhadas', () => {
  assert.match(css, /\.radar-row,\.news-row,\.pos-card,\.rp-card\{background:transparent;border:0;/);
  assert.match(css, /border-bottom:1px solid var\(--line\);border-radius:0/);
  assert.match(css, /\.radar-tabs button\.on,\.news-filters button\.on\{background:transparent;/);
  assert.match(css, /\.warren-msg\{border:0;border-radius:0;background:transparent/);
  assert.match(css, /\.pos-summary>div\{border:0;border-bottom:1px solid var\(--line\);/);
});

test('controles secundários atrás de ⋯, com indicador de filtro ativo', () => {
  assert.match(html, /id="radarCtlToggle" aria-expanded="false"/);
  assert.match(html, /id="newsCtlToggle" aria-expanded="false"/);
  assert.match(css, /\.rp-secondary\{display:none\}/);
  assert.match(css, /\.rp-secondary\.ctl-open\{display:flex\}/);
  assert.match(css, /#rpNoticias\.ctl-open \.news-secondary\{display:flex\}/);
  assert.match(boot, /function syncCtlIndicators\(\)/);
  assert.match(css, /\.rp-more\.has-filter::after/);
});

test('celular mantém alvos de toque apesar do visual enxuto', () => {
  const mobile = css.split('celular: visual enxuto')[1];
  assert.match(mobile, /\.radar-tabs button,\.news-filters button\{min-height:44px\}/);
  assert.match(mobile, /\.rp-more\{min-height:44px/);
  assert.match(mobile, /\.pos-actions button,\.pos-card-actions button,\.pos-open-btn\{min-height:48px\}/);
  assert.match(mobile, /\.warren-q\{min-height:44px\}/);
});

test('cache bump v41', () => {
  assert.match(read('sw.js'), /flow-ia-terminal-v41/);
});
