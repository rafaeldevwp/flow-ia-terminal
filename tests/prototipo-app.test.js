import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'prototipo-app.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/prototipo-app.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'js/prototipo-app.js'), 'utf8');
const official = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('Protótipo app: casca nova sobre o terminal oficial, sem substituí-lo', () => {
  assert.match(html, /class="app-proto"/);
  assert.match(html, /css\/prototipo-app\.css/);
  assert.match(html, /js\/prototipo-app\.js/);
  /* reaproveita gráfico/módulos/dados reais da v24 */
  for (const mod of ['01-core', '03-data-live', '13-warren', '14-noticias',
                     '15-posicoes', '16-appearance', '12-radar-boot'])
    assert.match(html, new RegExp('js/modules/' + mod + '\\.js'), mod);
  assert.doesNotMatch(official, /prototipo-app/, 'v24 oficial intocada');
});

test('Protótipo app: corrige os cortes da captura do usuário', () => {
  /* módulo com largura mínima confortável, título em uma linha */
  assert.match(css, /#rightPanel\{[^}]*min-width:320px/);
  assert.match(css, /\.radar-head \.ttl\{[^}]*white-space:nowrap/);
  assert.match(js, /'📰 Notícias'/, 'título curto, sem quebrar em 3 linhas');
  /* topo em duas faixas: faixa duplicada some, preço sobe */
  assert.match(css, /#chartHead \.row1\{display:none\}/);
  assert.match(js, /insertBefore\(quote/, 'preço vai para o topo');
  /* datepicker e busca inteiros dentro do módulo */
  assert.match(css, /\.news-datebar\{[^}]*border-radius:15px/);
  assert.match(css, /#newsSearch,[\s\S]*?width:100%/);
  /* mostrar/esconder a área continua */
  assert.match(css, /module-hidden #rightPanel\{display:none\}/);
  /* celular: abas de app e alvos grandes */
  assert.match(css, /#mobileTabs button\{\s*min-height:48px/);
});

test('Protótipo app: Radar de Notícias com fontes menores e discretas', () => {
  /* escala reduzida só no módulo de Notícias do protótipo */
  assert.match(css, /#rpNoticias \.radar-head \.ttl\{[^}]*font-size:14\.5px/);
  assert.match(css, /#rpNoticias \.news-scope-filters button\{[^}]*font-size:11\.5px/);
  assert.match(css, /#rpNoticias \.news-day-num\{font-size:14px/);
  assert.match(css, /#rpNoticias \.news-day-head\{[^}]*font-size:14\.5px/);
  assert.match(css, /#rpNoticias \.news-title\{[^}]*font-size:12\.5px/);
  assert.match(css, /#rpNoticias \.news-detail-desc\{[^}]*font-size:12\.5px/);
  assert.match(css, /#rpNoticias \.news-chip\{[^}]*font-size:10px/);
  /* toque continua folgado: controles e linhas com pelo menos 44px */
  assert.match(css, /#rpNoticias #newsCalBtn,[\s\S]*?width:44px;min-height:44px/);
  assert.match(css, /#rpNoticias \.news-week-arrow\{[^}]*flex-basis:44px;min-height:56px/);
  assert.match(css, /#rpNoticias \.news-row\{min-height:56px/);
  assert.match(css, /#rpNoticias \.news-row\{min-height:60px/);
  /* busca do celular mantém 16px para não disparar zoom do navegador */
  assert.match(css, /#rpNoticias #newsSearch\{height:50px;font-size:16px\}/);
});

test('Protótipo app: linha esmaecida dividindo os dias nas Notícias', () => {
  /* rótulo curto + linha sutil derivada de --mut (claro/escuro) */
  assert.match(css, /#rpNoticias \.news-group-label\{[^}]*display:flex/);
  assert.match(css, /#rpNoticias \.news-group-label::after\{[^}]*height:1px/);
  assert.match(css, /color-mix\(in srgb,var\(--mut\) 26%,transparent\)/);
  assert.match(js, /function shortDay/);
  assert.match(js, /decorateNewsDays/);
  /* mesma linha esmaecida na virada de dia do gráfico intradiário */
  assert.match(js, /function drawDayLines/);
  assert.match(js, /\['15m', '30m', '60m', '1d', '1wk'\]/);
  assert.match(js, /globalAlpha = intraday \? 0\.34 : 0\.18/);
  assert.match(js, /origDraw\(\);\s*\n\s*try \{ drawDayLines/);
  /* só no protótipo: a oficial não carrega a casca */
  assert.doesNotMatch(official, /prototipo-app/);
});
