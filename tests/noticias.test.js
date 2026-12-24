import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const src = read('js/modules/14-noticias.js');
const core = src.split('/*NOTICIAS-CORE-START*/')[1]
  .split('/*NOTICIAS-CORE-END*/')[0];
const C = new Function(core + ';return NoticiasCore;')();
const sp = (y, m, d, h, min) => C.epochSp(y, m, d, h || 0, min || 0);

test('Notícias: parsing ForexFactory (mundo, impacto, previsão/anterior)', () => {
  const evs = C.parseForexFactory([
    { title: 'Core PCE Price Index m/m', country: 'USD',
      date: '2026-12-23T08:30:00-05:00', impact: 'High',
      forecast: '0.2%', previous: '0.3%' },
    { title: 'Bank Holiday', country: 'EUR',
      date: '2026-12-25T02:00:00-05:00', impact: 'Holiday',
      forecast: '', previous: '' }]);
  assert.equal(evs.length, 2);
  assert.equal(evs[0].scope, 'mundo');
  assert.equal(evs[0].impact, 'alto');
  assert.equal(evs[0].forecast, '0.2%');
  assert.equal(evs[0].actual, '', 'feed não traz resultado: não inventa');
  /* 08:30 EST = 10:30 em São Paulo */
  assert.equal(C.spParts(evs[0].ts * 1000).h, 10);
  assert.equal(C.spParts(evs[0].ts * 1000).min, 30);
  assert.equal(evs[1].impact, 'feriado');
});

test('Notícias: parsing IBGE (UTC->BRT, só indicadores relevantes)', () => {
  const evs = C.parseIbge({ items: [
    { tipo_id: 1, produto_id: 9260, titulo: 'Índice Nacional de Preços ao Consumidor Amplo 15',
      data_divulgacao: '23/12/2026 12:00:00', mes_referencia_inicio: 12,
      ano_referencia_inicio: 2026, link: '' },
    { tipo_id: 6, produto_id: 0, titulo: 'Base Cartográfica',
      data_divulgacao: '23/12/2026 13:00:00' },
    { tipo_id: 1, produto_id: 9999, titulo: 'Pesquisa de Estoques',
      data_divulgacao: '23/12/2026 12:00:00' }] });
  assert.equal(evs.length, 1);
  assert.match(evs[0].title, /IPCA-15/);
  assert.equal(evs[0].impact, 'alto');
  assert.equal(C.spParts(evs[0].ts * 1000).h, 9, '12:00 UTC = 09:00 BRT');
  assert.equal(evs[0].reference, 'referência 12/2026');
});

test('Notícias: parsing ICS do BCB e dedupe do Copom (fica o 2º dia)', () => {
  const ics = ['BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'DTSTART;TZID=America/Sao_Paulo:20261221T083000',
    'SUMMARY:Relatório Focus', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const focus = C.parseBcbIcs(ics, 'Focus', 'medio');
  assert.equal(focus.length, 1);
  assert.match(focus[0].title, /Focus/);
  assert.equal(C.spParts(focus[0].ts * 1000).h, 8);
  const copomIcs = [8, 9].map(d => ['BEGIN:VEVENT',
    'DTSTART;TZID=America/Sao_Paulo:2026120' + d + 'T000000',
    'SUMMARY:Reunião do Copom', 'END:VEVENT'].join('\r\n')).join('\r\n');
  const merged = C.mergeEvents([], C.parseBcbIcs(copomIcs, 'Reuniões do Copom', 'alto'), 'bcb:');
  assert.equal(merged.length, 1, 'só o dia da decisão');
  assert.equal(C.spParts(merged[0].ts * 1000).d, 9);
  assert.equal(merged[0].allDay, true);
});

test('Notícias: filtros período/escopo/impacto/busca', () => {
  const now = sp(2026, 12, 23, 8, 0); /* quarta */
  const evs = [
    { id: 'a', ts: sp(2026, 12, 23, 9, 0), title: 'IPCA-15', country: 'BRL',
      countryLabel: 'Brasil', scope: 'brasil', impact: 'alto' },
    { id: 'b', ts: sp(2026, 12, 23, 10, 30), title: 'Core PCE', country: 'USD',
      countryLabel: 'Estados Unidos', scope: 'mundo', impact: 'alto' },
    { id: 'c', ts: sp(2026, 12, 24, 10, 30), title: 'Unemployment Claims',
      country: 'USD', countryLabel: 'Estados Unidos', scope: 'mundo', impact: 'baixo' },
    { id: 'd', ts: sp(2026, 12, 28, 8, 30), title: 'Relatório Focus',
      country: 'BRL', countryLabel: 'Brasil', scope: 'brasil', impact: 'medio' }];
  assert.deepEqual(C.filterEvents(evs, { period: 'hoje' }, now).map(e => e.id), ['a', 'b']);
  assert.deepEqual(C.filterEvents(evs, { period: 'amanha' }, now).map(e => e.id), ['c']);
  assert.deepEqual(C.filterEvents(evs, { period: 'semana' }, now).map(e => e.id), ['a', 'b', 'c']);
  assert.deepEqual(C.filterEvents(evs, { period: 'todos', scope: 'brasil' }, now).map(e => e.id), ['a', 'd']);
  assert.deepEqual(C.filterEvents(evs, { period: 'todos', impact: 'alto' }, now).map(e => e.id), ['a', 'b']);
  assert.deepEqual(C.filterEvents(evs, { period: 'todos', q: 'pce' }, now).map(e => e.id), ['b']);
});

/* pregão sintético 23/12/2026 (quarta): candles 15m das 10h às 17h */
function sessionBars(day, closes) {
  return closes.map((c, i) => {
    const t = sp(day[0], day[1], day[2], 10, 0) + i * 900;
    return [t, c, c * 1.001, c * 0.999, c];
  });
}
test('Notícias: impacto +15/+60/fechamento no pregão', () => {
  /* evento 10:30; baseline = fechamento do candle 10:15 (101) */
  const closes = [100, 101, 102, 103, 104, 105, 106, 107];
  while (closes.length < 28) closes.push(107);
  closes[27] = 110; /* fechamento */
  const bars = sessionBars([2026, 12, 23], closes);
  const ev = { ts: sp(2026, 12, 23, 10, 30), title: 'Core PCE' };
  const now = sp(2026, 12, 23, 18, 0);
  const imp = C.impactObserved(ev, bars, now);
  assert.equal(imp.status, 'divulgado');
  assert.equal(imp.baseline, 101);
  const w = Object.fromEntries(imp.windows.map(x => [x.id, x]));
  assert.ok(Math.abs(w.m15.pct - (102 / 101 - 1) * 100) < 1e-9, '+15m');
  assert.ok(Math.abs(w.m60.pct - (105 / 101 - 1) * 100) < 1e-9, '+60m');
  assert.ok(Math.abs(w.close.pct - (110 / 101 - 1) * 100) < 1e-9, 'fechamento');
});

test('Notícias: aguardando e janela em andamento não inventam número', () => {
  const bars = sessionBars([2026, 12, 23], Array(28).fill(100));
  const ev = { ts: sp(2026, 12, 23, 10, 30), title: 'X' };
  const before = C.impactObserved(ev, bars, sp(2026, 12, 23, 9, 0));
  assert.equal(before.status, 'aguardando');
  assert.equal(before.windows.length, 0);
  const during = C.impactObserved(ev, bars, sp(2026, 12, 23, 10, 40));
  assert.equal(during.windows[0].state, 'em-andamento');
  assert.equal(during.windows[0].pct, null);
});

test('Notícias: evento fora do pregão usa abertura seguinte vs fechamento anterior', () => {
  /* IPCA-15 09:00 (antes da abertura): baseline fechamento de 22/12 */
  const prev = sessionBars([2026, 12, 22], Array(28).fill(100));
  const next = sessionBars([2026, 12, 23],
    [101, 102, 103, 104, 105, ...Array(23).fill(106)]);
  next[0][1] = 100.5; /* abertura com gap +0,5% */
  const bars = prev.concat(next);
  const ev = { ts: sp(2026, 12, 23, 9, 0), title: 'IPCA-15' };
  const imp = C.impactObserved(ev, bars, sp(2026, 12, 23, 18, 0));
  assert.equal(imp.mode, 'fora');
  assert.equal(imp.baseline, 100);
  const w = Object.fromEntries(imp.windows.map(x => [x.id, x]));
  assert.ok(Math.abs(w.open.pct - 0.5) < 1e-9, 'gap de abertura');
  assert.ok(Math.abs(w.m60.pct - 4) < 1e-9, '+60m do pregão');
  assert.ok(Math.abs(w.close.pct - 6) < 1e-9, 'fechamento seguinte');
  /* fim de semana -> próximo pregão (segunda 28/12; 24/25 sem pregão) */
  const evSat = { ts: sp(2026, 12, 26, 12, 0), title: 'Sábado' };
  const impSat = C.impactObserved(evSat,
    bars.concat(sessionBars([2026, 12, 28], Array(28).fill(107))),
    sp(2026, 12, 28, 18, 0));
  assert.equal(impSat.sessionDay, '2026-12-28');
});

test('Notícias: surpresa vs consenso e explicação genérica', () => {
  assert.equal(C.surprise('0.3%', '0.2%').label, '+0,10 p.p.');
  assert.equal(C.surprise('', '0.2%'), null);
  assert.match(C.explain({ title: 'IPCA-15 (prévia da inflação)' }), /inflação/);
  assert.match(C.explain({ title: 'Copom — decisão da Selic' }), /juros/);
  assert.equal(C.countdown(sp(2026, 12, 23, 10, 30), sp(2026, 12, 23, 9, 0)), 'em 1h 30min');
});

test('Notícias UI: módulo, aba mobile, filtros, snapshot e cache v35', () => {
  const index = read('index.html');
  const css = read('css/app.css');
  const boot = read('js/modules/12-radar-boot.js');
  assert.ok(index.includes('id="rpNoticias"'), 'bloco do módulo');
  assert.ok(index.includes('id="newsTopBtn"'), 'botão Notícias');
  assert.ok(index.includes('data-mobile-tab="noticias"'), 'aba mobile');
  assert.ok(index.includes('js/modules/14-noticias.js'), 'módulo carregado');
  for (const m of ['data-news-view="dia"', 'data-news-view="semana"',
                   'data-news-view="todos"', 'data-news-scope="brasil"',
                   'id="newsImpact"', 'id="newsSearch"', 'id="newsRefresh"',
                   'id="newsAlertBtn"', 'id="newsSoundBtn"', 'id="newsFull"',
                   'id="newsDaystrip"', 'id="newsCalBtn"', 'id="newsCalGrid"',
                   'id="newsTodayBtn"', 'id="newsPrevWeek"', 'id="newsNextWeek"',
                   'Impacto esperado', 'movimento observado'])
    assert.ok(index.includes(m), 'index faltando: ' + m);
  assert.ok(boot.includes("id:'noticias'"), 'módulo no +Adicionar');
  assert.ok(boot.includes("setRightModule(t==='boleta'?'ordens':t)"), 'aba mobile alterna módulo');
  for (const m of ['ensureNoticiasData', 'refreshNoticias', 'newsCheckAlerts',
                   'data-noticias/noticias.json', 'servicodados.ibge.gov.br',
                   'agendaics?lista=', 'ff_calendar_thisweek.json',
                   '%5EBVSP', 'BRL%3DX', 'aguardando divulgação',
                   'janela em andamento', 'não é prova causal'])
    assert.ok(src.includes(m), 'src faltando: ' + m);
  for (const m of ['#rpNoticias[hidden]', '.news-row', '.news-chip.up',
                   'body[data-mobile="noticias"] #rightPanel',
                   '.news-filters button{min-height:48px;', 'body.news-full',
                   '.news-daystrip{', '.news-cal-sheet{', '.news-timeline::before',
                   '.news-detail-box{', '.news-impact-dots.alto i{'])
    assert.ok(css.includes(m), 'css faltando: ' + m);
  const snap = JSON.parse(read('data-noticias/noticias.json'));
  assert.ok(snap.events.length >= 50, 'snapshot com eventos reais');
  assert.ok(snap.events.some(e => e.scope === 'brasil'), 'Brasil no snapshot');
  assert.ok(snap.events.some(e => e.scope === 'mundo'), 'mundo no snapshot');
  assert.ok(snap.market.ibov.bars15m.length > 100, 'candles Ibovespa');
  assert.ok(snap.sources.join(' ').includes('IBGE'), 'fontes declaradas');
  /* bandeiras SVG nos filtros e nos eventos, sem emoji */
  assert.ok(index.includes('data-news-scope="todos" class="on"><span class="news-scope-icons"><svg class="flag-icon"'), 'filtro Brasil+Mundo com bandeira');
  assert.ok(index.includes('data-news-scope="brasil"><span class="news-scope-icons"><svg class="flag-icon"'), 'filtro Brasil com bandeira');
  assert.ok(index.includes('data-news-scope="mundo"><span class="news-scope-icons"><svg class="globe-icon"'), 'filtro Mundo com globo');
  assert.ok(index.includes('id="flagClip"'), 'clip das bandeiras');
  for (const m of ['newsFlagSvg','newsFlagFor','NEWS_FLAG_BY_CURRENCY',
                   "BRL:'BR'","USD:'US'","EUR:'EU'","GBP:'GB'","JPY:'JP'",
                   "CNY:'CN'","CAD:'CA'","AUD:'AU'","NZD:'NZ'","CHF:'CH'",
                   'news-detail-country'])
    assert.ok(src.includes(m), 'bandeira faltando: ' + m);
  for (const m of ['.flag-icon{','.globe-icon{','.news-ev-flag .flag-icon{'])
    assert.ok(css.includes(m), 'css bandeira faltando: ' + m);
  const sw = read('sw.js');
  assert.match(sw, /flow-ia-terminal-v35/);
  assert.ok(sw.includes('js/modules/14-noticias.js'), 'sw shell módulo');
  assert.ok(!sw.includes('data-noticias/noticias.json'), 'snapshot pesado fora do precache essencial (runtime cache)');
});


test('Notícias v25: protótipo aprovado vira módulo (datepicker + acordeão)', () => {
  const index = read('index.html');
  const css = read('css/app.css');
  /* datepicker: faixa de dias, calendário do mês, hoje, semanas */
  for (const m of ['newsDaystrip', 'newsCalBtn', 'newsCalGrid', 'newsCalTitle',
                   'newsTodayBtn', 'newsPrevWeek', 'newsNextWeek',
                   'newsCalPrev', 'newsCalNext', 'newsCalToday', 'newsCalClose'])
    assert.ok(index.includes('id="' + m + '"'), 'datepicker faltando: ' + m);
  for (const m of ['renderNewsStrip', 'renderNewsCal', 'newsSelectDay',
                   'newsOpenCal', 'newsCloseCal', 'newsDayDots',
                   'newsImpactDots', 'newsEventHtml', 'newsDaySummary',
                   'openIds', 'aria-expanded'])
    assert.ok(src.includes(m), 'ui nova faltando: ' + m);
  /* detalhe expandido: descrição, país/moeda, valores, surpresa, fonte */
  for (const m of ['news-detail-box', 'news-detail-country', 'news-detail-desc',
                   'Surpresa', 'abrir fonte', 'Impacto observado na bolsa',
                   'sem consenso/resultado na fonte'])
    assert.ok(src.includes(m), 'detalhe faltando: ' + m);
  /* preservado: fontes, atualização, alertas, busca, escopo/impacto */
  for (const m of ['refreshNoticias', 'newsCheckAlerts', 'newsBeep',
                   'servicodados.ibge.gov.br', 'agendaics?lista=',
                   'ff_calendar_thisweek.json', 'syncNewsFull'])
    assert.ok(src.includes(m), 'preservado faltando: ' + m);
  /* bloco estreito + celular: timeline compacta e bottom sheet */
  assert.match(css, /\.news-timeline::before\{content:"";position:absolute;left:57px/);
  assert.match(css, /@media\(max-width:900px\)\{[^}]*\.news-cal-sheet\{left:0;right:0;top:auto;bottom:0/s);
  assert.match(css, /body\.news-full #rpNoticias\{max-width:880px/);
});

test('Notícias v25: migração dos filtros salvos da UI antiga', () => {
  const ui = src.slice(src.indexOf('const NEWS_DOW'),
                       src.indexOf('const newsFmtPct'));
  const run = saved => new Function('localStorage', 'NoticiasCore',
    'const NEWS_FILTER_KEY="k"; const state={};' + ui +
    ';return newsLoadFilters();')(
    { getItem: () => JSON.stringify(saved) }, C);
  const today = (() => { const p = C.spParts(Date.now());
    return { y: p.y, m: p.m, d: p.d }; })();
  const key = dt => dt.y + '-' + String(dt.m).padStart(2, '0') + '-' +
    String(dt.d).padStart(2, '0');
  /* hoje → dia de hoje; escopo/impacto/busca continuam */
  let f = run({ period: 'hoje', scope: 'brasil', impact: 'alto', q: 'ipca' });
  assert.equal(f.view, 'dia'); assert.equal(key(f.day), key(today));
  assert.equal(f.scope, 'brasil'); assert.equal(f.impact, 'alto');
  assert.equal(f.q, 'ipca');
  /* amanhã → dia de amanhã */
  f = run({ period: 'amanha' });
  assert.equal(f.view, 'dia');
  assert.equal(key(f.day), key((() => {
    const t = new Date(Date.UTC(today.y, today.m - 1, today.d + 1));
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  })()));
  /* semana/todos → visão correspondente, sem perda */
  assert.equal(run({ period: 'semana' }).view, 'semana');
  assert.equal(run({ period: 'todos' }).view, 'todos');
  /* dia escolhido restaurado só no mesmo dia em que foi escolhido */
  f = run({ view: 'dia', day: '2026-12-28', daySavedOn: key(today) });
  assert.equal(key(f.day), '2026-12-28');
  f = run({ view: 'dia', day: '2026-12-28', daySavedOn: '2020-01-01' });
  assert.equal(key(f.day), key(today), 'não abre preso num dia velho');
});
