import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const live = read('js/modules/03-data-live.js');
const m = live.match(/\/\*IMPORT-CORE-START\*\/([\s\S]*?)\/\*IMPORT-CORE-END\*\//);
assert.ok(m, 'núcleo de importação presente');
const api = new Function(m[1] +
  ';return {yahooCandidates,yahooChartUrl,liveRoutes,normalizeTicker,RENAMED_ALIASES};')();

test('importação: mapeamento B3->Yahoo ação/BDR/FII/ETF/unit', () => {
  for (const t of ['CYRE3','M2ST34','ABCP11','FNAM11','IGTI11','03BK11','A1AP34'])
    assert.deepEqual(api.yahooCandidates(t,'60m'),[t],t);
  assert.match(api.yahooChartUrl('CYRE3','60m',true),/CYRE3\.SA\?interval=60m&range=1y/);
  assert.match(api.yahooChartUrl('ABCP11','15m',true),/ABCP11\.SA\?interval=15m&range=1mo/);
  assert.match(api.yahooChartUrl('FNAM11','1d',true),/FNAM11\.SA\?interval=1d&range=5y/);
});

test('importação: fracionário intradiário próprio, diário pelo papel-base', () => {
  assert.deepEqual(api.yahooCandidates('PETR4F','60m'),['PETR4F','PETR4']);
  assert.deepEqual(api.yahooCandidates('PETR4F','1d'),['PETR4','PETR4F']);
  assert.deepEqual(api.yahooCandidates('PETR4F','1wk'),['PETR4','PETR4F']);
});

test('importação: renomeados resolvem para o código novo', () => {
  assert.equal(api.yahooCandidates('ELET3','1d')[0],'AXIA3');
  assert.equal(api.yahooCandidates('ELET6','1d')[0],'AXIA3');
  assert.equal(api.yahooCandidates('EMBR3','60m')[0],'EMBJ3');
  assert.equal(api.yahooCandidates('CCRO3','60m')[0],'MOTV3');
  assert.deepEqual(api.yahooCandidates('AURO3','60m'),['AURO3'],
    'sem sucessor confirmado não inventa alias');
});

test('importação: rotas só com proxies vivos, símbolo do candidato', () => {
  const routes = api.liveRoutes('ELET3','60m','','AXIA3',true);
  assert.ok(routes.length>=3);
  assert.ok(routes.every(r=>decodeURIComponent(r.url).includes('AXIA3.SA')));
  assert.ok(!routes.some(r=>/codetabs|corsproxy\.io/.test(r.url)),'rotas mortas fora');
  assert.equal(routes[0].name,'corsproxy.link');
});

test('regressão Radar: overlay some, fallback diário, retry e cache local', () => {
  for (const s of ['function importAllTfs','function acceptLiveBars',
    'if(state.bars.length)hideMsg()','showImportError','importRetryBtn',
    'Tentar novamente',"result.fallback='1d'",'fallback diário',
    'saveImportedCache','loadImportedCache','flowia:import:',
    'syncDataNotice','importar sob demanda'])
    assert.ok((live+read('js/modules/11-search-desk.js')).includes(s),'faltando: '+s);
  assert.ok(!live.includes('sem dados neste protótipo'),
    'papel renomeado/sem snapshot não pode mais cair em tela morta');
  assert.ok(read('index.html').includes('id="dataNotice"'),'aviso de fallback/alias na tela');
  assert.match(read('sw.js'),/flow-ia-terminal-v26/,'cache bump');
});
