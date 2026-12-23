import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'prototipo-noticias.html'), 'utf8');

test('Protótipo Notícias: página separada, não substitui o módulo atual', () => {
  assert.match(html, /Protótipo/);
  assert.match(html, /href="\.\/"/, 'volta ao terminal');
  /* reusa o núcleo real do módulo (impacto, explicações, bandeiras) */
  assert.match(html, /js\/modules\/14-noticias\.js/);
  assert.match(html, /NoticiasCore/);
  assert.match(html, /newsFlagFor/);
});

test('Protótipo Notícias: datepicker faixa de dias + calendário do mês', () => {
  assert.match(html, /id="daystrip"/);
  assert.match(html, /id="calBtn"/);
  assert.match(html, /id="calGrid"/);
  assert.match(html, /id="todayBtn"/);
  assert.match(html, /prevWeek/);
  assert.match(html, /nextWeek/);
  /* pontinhos de impacto nos dias */
  assert.match(html, /dayDots/);
});

test('Protótipo Notícias: expandir evento com descrição, bandeira e impacto', () => {
  assert.match(html, /aria-expanded/);
  assert.match(html, /detail-country/);
  assert.match(html, /C\.explain\(ev\)/);
  assert.match(html, /impactObserved/);
  assert.match(html, /Surpresa/);
  assert.match(html, /abrir fonte/);
  assert.match(html, /countdown/);
});

test('Protótipo Notícias: dados reais do snapshot, sem inventar evento', () => {
  assert.match(html, /data-noticias\/noticias\.json/);
  assert.match(html, /sem resultado na fonte/);
  assert.match(html, /delay ~15 min/);
  assert.match(html, /não é prova/);
  /* estados: carregando, erro com retry, dia sem eventos */
  assert.match(html, /skel/);
  assert.match(html, /Tentar novamente/);
  assert.match(html, /Nenhum evento neste dia/);
});

test('Protótipo Notícias: filtros escopo/impacto/busca e alvos de toque', () => {
  assert.match(html, /data-scope="todos"/);
  assert.match(html, /data-scope="brasil"/);
  assert.match(html, /data-scope="mundo"/);
  assert.match(html, /id="impactRow"/);
  assert.match(html, /id="search"/);
  assert.match(html, /min-height:44px/);
  assert.match(html, /prefers-reduced-motion/);
});
