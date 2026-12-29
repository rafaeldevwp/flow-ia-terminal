/* v47 — clicar num papel do Paper abre o gráfico dele no diário. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('v47: versão, cache e shell', () => {
  assert.equal(JSON.parse(read('version.json')).version, 'v47');
  assert.match(read('sw.js'), /flow-ia-terminal-v47/);
  assert.match(read('index.html'), /appVersion">v47</);
  assert.match(read('js/modules/17-update.js'), /APP_VERSION='v47'/);
});

test('v47: linhas das três listas navegam, detalhe sem conflito', () => {
  const pm = read('js/modules/29-paper-macd.js');
  /* pendentes, abertas e universo (inclusive sem dados) */
  assert.equal((pm.match(/rowAttrs\(r\.ticker\)/g) || []).length, 4);
  assert.equal((pm.match(/tickerBtn\(r\.ticker\)/g) || []).length, 4);
  assert.match(pm, /data-pm-chart/);
  assert.match(pm, /data-pm-detail/);
  assert.match(pm, /aria-expanded/);
  /* delegação única, botão genérico não navega, Enter/Espaço na linha */
  assert.match(pm, /root\.addEventListener\('click'/);
  assert.match(pm, /closest\('button,a,input,select,textarea/);
  assert.match(pm, /e\.key !== 'Enter' && e\.key !== ' '/);
  /* abre no diário e fecha o módulo; fallback por URL */
  assert.match(pm, /state\.tf = '1d'/);
  assert.match(pm, /closePaper\(\);\s*\n\s*if \(typeof selectTicker/);
  assert.match(pm, /location\.search = '\?ticker='/);
  /* regra congelada intacta */
  assert.match(pm, /b625b696|RULE_HASH/);
});

test('v47: CSS toque, hover e foco nas linhas', () => {
  const css = read('css/app.css');
  assert.match(css, /\.pm-rowlink\{cursor:pointer\}/);
  assert.match(css, /\.pm-rowlink:hover td/);
  assert.match(css, /\.pm-rowlink:focus-visible/);
  assert.match(css, /\.pm-detailbtn\{[^}]*min-height:36px/);
});
