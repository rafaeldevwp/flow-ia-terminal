import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const coreOf = (file, tag) => read(file)
  .split('/*' + tag + '-START*/')[1].split('/*' + tag + '-END*/')[0];
const Pos = new Function(coreOf('js/modules/15-posicoes.js', 'POSICOES-CORE') +
  ';return PositionsCore;')();
const News = new Function(coreOf('js/modules/14-noticias.js', 'NOTICIAS-CORE') +
  ';return NoticiasCore;')();
const Warren = new Function(coreOf('js/modules/13-warren.js', 'WARREN-CORE') +
  ';return WarrenCore;')();
const core01 = read('js/modules/01-core.js');
const friendly = new Function(
  core01.match(/function friendlyError\(e\)\{[\s\S]*?\n\}/)[0] +
  ';return friendlyError;')();
const t = (d, h) => Date.parse('2026-12-' + d + 'T' + h + ':00-03:00') / 1000;

test('lote3 posições: snapshot velho não vira variação 0,00% de hoje', () => {
  const daily = [
    { t: t('21', '10:00'), o: 39, h: 40, l: 38.5, c: 39.50 },
    { t: t('22', '10:00'), o: 39.6, h: 40.8, l: 39.4, c: 40.66 }];
  const q = Pos.quoteFromBars([], daily, Date.parse('2026-12-23T11:00:00-03:00'));
  assert.equal(q.staleDay, true);
  assert.equal(q.candleDay, '2026-12-22');
  assert.ok(Math.abs(q.dayChangePct - (40.66 / 39.50 - 1) * 100) < 1e-9,
    'variação é a do último pregão, não zero');
  const p = Pos.sanitizePosition({ ticker: 'PETR4', side: 'long', qty: 100, avgPrice: 38 });
  const m = Pos.metrics(p, q, Date.parse('2026-12-23T11:00:00-03:00'));
  assert.equal(m.dayChangePct, null, 'não chama de variação de hoje');
  assert.equal(m.dayResult, null, 'sem resultado do dia inventado');
  assert.ok(m.lastSessionChangePct > 0);
  assert.equal(m.quoteDay, '2026-12-22');
  /* um único diário velho: sem base, sem zero enganoso */
  const q1 = Pos.quoteFromBars([], [daily[1]],
    Date.parse('2026-12-23T11:00:00-03:00'));
  assert.equal(q1.dayChangePct, null);
  /* intradiário de hoje com diário de ontem: base é o fech. anterior */
  const q2 = Pos.quoteFromBars(
    [{ t: t('23', '10:15'), o: 41, h: 41.2, l: 40.9, c: 41.10 }],
    daily, Date.parse('2026-12-23T10:40:00-03:00'));
  assert.equal(q2.staleDay, false);
  assert.equal(q2.prevClose, 40.66);
});

test('lote3 posições: stop móvel permitido com aviso, duplicada detectada', () => {
  assert.deepEqual(Pos.validatePosition(
    { ticker: 'PETR4', side: 'long', qty: 100, avgPrice: 40, stop: 41 }), []);
  assert.match(Pos.validateWarnings(
    { ticker: 'PETR4', side: 'long', qty: 100, avgPrice: 40, stop: 41 })[0],
    /stop móvel/);
  assert.match(Pos.validateWarnings(
    { ticker: 'PETR4', side: 'short', qty: 100, avgPrice: 40, stop: 39 })[0],
    /stop móvel/);
  assert.deepEqual(Pos.validateWarnings(
    { ticker: 'PETR4', side: 'long', qty: 100, avgPrice: 40, stop: 38, target: 44 }),
    []);
  const items = [Pos.sanitizePosition(
    { id: 'a', ticker: 'PETR4', side: 'long', qty: 100, avgPrice: 40 })];
  assert.equal(Pos.duplicateOpen(items,
    { ticker: 'PETR4', side: 'long' }, '').length, 1);
  assert.equal(Pos.duplicateOpen(items,
    { ticker: 'PETR4', side: 'long' }, 'a').length, 0, 'editar não é duplicada');
  assert.equal(Pos.duplicateOpen(items,
    { ticker: 'PETR4', side: 'short' }, '').length, 0);
});

test('lote3 posições: data/hora sempre em São Paulo', () => {
  /* 23/12 14:30 em SP = 17:30 UTC, qualquer que seja o fuso do aparelho */
  assert.equal(Pos.spLocalInput(Date.parse('2026-12-23T17:30:00Z')),
    '2026-12-23T14:30');
  assert.equal(Pos.parseSpLocal('2026-12-23T14:30'),
    Date.parse('2026-12-23T17:30:00Z'));
  assert.equal(Pos.parseSpLocal('lixo'), null);
});

test('lote3 posições UI: etiqueta escala fora do clip, fora da escala, excluir limpa', () => {
  const src = read('js/modules/15-posicoes.js');
  const draw = src.slice(src.indexOf('function drawPositionLines'));
  assert.ok(draw.indexOf('ctx.restore()') < draw.indexOf('axisTags.sort'),
    'etiquetas da escala desenhadas fora do clip do plot');
  assert.ok(draw.includes('fora da escala') && draw.includes('yClamped'),
    'alvo fora da escala ganha etiqueta na borda com seta');
  assert.ok(src.includes("k.startsWith(b.dataset.posDeleteConfirm+':')"),
    'excluir limpa labelOffsets');
  assert.ok(src.includes('delete positionsState.quotes[gone.ticker]'),
    'excluir limpa quote órfã');
  assert.ok(src.includes('old.candleT>q.candleT'),
    'preço do gráfico mais novo não regride para snapshot velho');
  assert.ok(src.includes('Toque em salvar de novo para confirmar'),
    'aviso de stop móvel/duplicada exige confirmação');
  assert.ok(src.includes('snapshot, não é hoje'), 'variação datada na tela');
});

test('lote3 notícias: tela cheia sincronizada, dado datado, BCB parcial, filtros', () => {
  const src = read('js/modules/14-noticias.js');
  const boot = read('js/modules/12-radar-boot.js');
  assert.ok(src.includes('function syncNewsFull(on)'), 'fonte única tela cheia');
  assert.ok(boot.includes('syncNewsFull(isNews&&newsState().full)'),
    'sair via +Adicionar reseta estado/rótulo');
  assert.ok(src.includes('dado de ') && src.includes('N.dataAt'),
    'atualizado = data do dado');
  assert.ok(src.includes('if(gotData)N.dataAt=Date.now()'),
    'refresh falho não finge dado novo');
  assert.ok(src.includes('mostrando o dado anterior'), 'falha declarada');
  assert.ok(src.includes('Promise.allSettled') && src.includes('BCB parcial'),
    'BCB parcial não derruba as outras listas');
  assert.ok(src.includes("NEWS_FILTER_KEY='flowia:noticias:filtros'") &&
    src.includes('newsSaveFilters()'), 'filtros persistem no reload');
  assert.ok(src.includes('Nenhum evento com “'), 'busca sem resultado correta');
  assert.ok(src.includes("showToast(msg)"), 'alerta fora do módulo (toast global)');
  assert.ok(src.includes('newsCheckAlerts();\n    if(state.rpModule'),
    'timer de alerta roda fora do módulo');
});

test('lote3 radar: liquidez preservada, KPI líder, links e filtros', () => {
  const boot = read('js/modules/12-radar-boot.js');
  const full = read('radar.html');
  assert.ok(!boot.includes("state.radar.liq=0"), 'Universo não zera liquidez');
  assert.ok(!full.includes("$('liq').value='0'"), 'radar.html idem');
  assert.ok(boot.includes('liqSel.disabled=R.tab===\'all\''));
  assert.ok(full.includes('líder por score nos filtros'),
    'KPI líder independe do sort da tabela');
  assert.ok(full.includes('reduce((a,r)=>!a||r._score>a._score?r:a,null)'));
  assert.equal((full.match(/href="index\.html/g) || []).length, 1,
    'sem link duplicado para o gráfico');
  assert.ok(full.includes('index.html?module=radar&ticker='),
    'clique preserva module=radar');
  assert.ok(full.includes('flowia:radar-full:filtros'),
    'filtros do radar.html persistem');
  assert.ok(boot.includes('radarQ:state.radar.q'), 'busca do módulo persiste');
});

test('lote3 warren: desconhecida, fixar sem duplicar, cleared/draft/busy', () => {
  assert.equal(Warren.intentOf('qual a cor do céu hoje?'), 'desconhecida');
  assert.equal(Warren.intentOf('Analise este gráfico'), 'analise');
  const bars = Array.from({ length: 120 }, (_, i) => {
    const c = 10 + i * 0.05 + Math.sin(i / 5) * 0.2;
    return { t: 1700000000 + i * 3600, o: c, h: c + 0.1, l: c - 0.1, c, v: 1000 };
  });
  const a = Warren.analyze(bars, { ticker: 'PETR4', tf: '60m', tfLabel: '60m' });
  const ans = Warren.answer('me conta uma piada', a);
  assert.match(ans.title, /Não entendi/);
  assert.match(ans.lines[0], /suporte\/resistência/);
  const src = read('js/modules/13-warren.js');
  assert.ok(src.includes('fixedRoles') && src.includes('nada duplicado'),
    'fixar + redesenhar não duplica');
  assert.ok(src.includes('clearedKeys') && src.includes('warrenClearedFor'),
    'clearedKey por papel/TF');
  assert.ok(src.includes('warrenState.drafts[state.ticker]'),
    'rascunho por papel');
  assert.ok(src.includes('Analisando…') && src.includes('warrenSyncBusy'),
    'busy com feedback');
});

test('lote3 geral: Esc fecha +Adicionar, papel mobile foca busca, erros pt-BR', () => {
  const panels = read('js/modules/09-panels.js');
  const search = read('js/modules/11-search-desk.js');
  const boot = read('js/modules/12-radar-boot.js');
  assert.ok(panels.includes("closeAddMenu()"), 'Esc fecha +Adicionar');
  assert.ok(search.includes('closeAddMenu()'),
    'Esc com foco na busca também fecha');
  assert.ok(boot.includes('function focusTickerSearch()') &&
    boot.includes("document.body.dataset.mobile='grafico'") &&
    boot.includes('inp.focus();inp.select();search(inp.value)'),
    '+Adicionar papel no mobile volta ao gráfico e abre resultados');
  assert.equal(friendly(new Error('Failed to fetch')), 'sem rede');
  assert.equal(friendly(new Error('HTTP 404')), 'erro HTTP 404 da fonte');
  const abort = new Error('The operation was aborted'); abort.name = 'AbortError';
  assert.equal(friendly(abort), 'tempo esgotado na fonte');
  for (const f of ['js/modules/12-radar-boot.js', 'js/modules/14-noticias.js',
                   'js/modules/15-posicoes.js'])
    assert.ok(read(f).includes('friendlyError('), f + ' usa friendlyError');
  assert.ok(search.includes('search._radarTried'),
    'busca nao entra em loop se o snapshot do Radar falhar');
  assert.match(read('sw.js'), /flow-ia-terminal-v33/);
});

test('lote3: sintaxe de todos os módulos e sw', async () => {
  const { execFileSync } = await import('node:child_process');
  for (let i = 1; i <= 15; i++) {
    const f = fs.readdirSync(path.join(root, 'js/modules'))
      .find(x => x.startsWith(String(i).padStart(2, '0') + '-'));
    execFileSync(process.execPath, ['--check', path.join(root, 'js/modules', f)]);
  }
  execFileSync(process.execPath, ['--check', path.join(root, 'sw.js')]);
});
