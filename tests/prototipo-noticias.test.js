import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'prototipo-noticias.html'), 'utf8');

test('Protótipo Notícias: aprovado e promovido a módulo oficial (redirect)', () => {
  /* não existem duas versões divergentes: a página do protótipo
     redireciona para o módulo oficial Notícias do terminal */
  assert.match(html, /módulo oficial/);
  assert.match(html, /url=\.\/\?module=noticias/);
  assert.match(html, /location\.replace\('\.\/\?module=noticias'\)/);
  assert.match(html, /href="\.\/\?module=noticias"/, 'link manual se o redirect falhar');
  assert.doesNotMatch(html, /id="daystrip"/, 'sem UI duplicada do protótipo');
});
