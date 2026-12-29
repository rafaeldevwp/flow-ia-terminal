import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../prototipo-hoje-claude.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const sandbox = { module: { exports: {} }, console };
vm.runInNewContext(script, sandbox);
const api = sandbox.module.exports;

test('protótipo Hoje: nomes sem jargão e placar por extenso', () => {
  for (const s of ['Teste que vale', 'Teste ampliado', 'Rascunho',
    'não serve de prova', 'de 100 operações encerradas',
    'BDRs (câmbio embutido)', 'Último', 'Nenhum sinal'])
    assert.ok(html.includes(s), s);
  assert.ok(!html.includes('>Agora<'));
  assert.ok(!html.includes('Exploração (259)'));
});

test('cartão de decisão aceita vírgula pt-BR e calcula lote/perda', () => {
  const d = api.decision({ entry: '12,80', stop: '12,34', target: '13,72', risk: '200,00' });
  assert.equal(d.qty, 400);
  assert.ok(Math.abs(d.loss - 184) < 1e-9);
  assert.ok(Math.abs(d.rr - 2) < 1e-9);
  assert.equal(api.parseBR('1.234,56'), 1234.56);
});

test('cartão de decisão rejeita inválido, stop acima e risco zero', () => {
  assert.match(api.decision({ entry: 'abc', stop: '1', target: '2', risk: '10' }).error, /válidos/);
  assert.match(api.decision({ entry: '10', stop: '11', target: '12', risk: '10' }).error, /abaixo/);
  assert.match(api.decision({ entry: '10', stop: '9', target: '12', risk: '0' }).error, /maior que zero/);
  assert.match(api.decision({ entry: '10', stop: '9,99', target: '12', risk: '0,50' }).error, /lote de 100/);
});

test('frescor: linha única e destaque só quando velho', () => {
  const now = new Date('2026-12-29T17:12:00').getTime();
  const fresh = api.freshness(now - 5 * 60000, now);
  assert.equal(fresh.stale, false);
  assert.match(fresh.text, /Preços com 15 min de atraso, atualizados às/);
  const stale = api.freshness(now - 45 * 60000, now);
  assert.equal(stale.stale, true);
  assert.match(stale.text, /dado velho/);
});

test('backup exporta só chaves do FlowGraph e restaura validado', () => {
  const store = new Map([
    ['flowgraph:paper-macd:state', '{"a":1}'],
    ['flowia:posicoes:v1', '{"p":[]}'],
    ['grafico-pro:layouts', '{}'],
    ['outro-app:segredo', 'não exportar'],
  ]);
  const storage = {
    get length() { return store.size; },
    key: i => [...store.keys()][i],
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  const backup = api.collectBackup(storage, Date.now());
  assert.deepEqual(Object.keys(backup.data).sort(), [
    'flowgraph:paper-macd:state', 'flowia:posicoes:v1', 'grafico-pro:layouts']);
  store.set('flowia:posicoes:v1', '{"p":[1]}');
  assert.equal(api.restoreBackup(storage, backup).count, 3);
  assert.equal(store.get('flowia:posicoes:v1'), '{"p":[]}');
  assert.match(api.validateBackup({ app: 'x' }).error, /não é um backup/);
  assert.match(api.validateBackup({ app: 'FlowGraph', kind: 'backup-local',
    data: { 'outro:x': '1' } }).error, /fora do FlowGraph/);
  assert.match(api.validateBackup({ app: 'FlowGraph', kind: 'backup-local',
    data: {} }).error, /vazio/);
});

test('escondido por padrão e aviso de reprovada', () => {
  assert.ok(html.includes('Escondido por padrão'));
  assert.ok(html.includes('Estratégia reprovada nos testes'));
  assert.ok(html.includes('<details>'));
  assert.ok(html.includes('Warren e Radar continuam existindo'));
});

test('responsivo: celular, paisagem, notebook e desktop', () => {
  for (const s of ['max-width:520px', 'max-width:760px',
    'min-width:761px', 'orientation:landscape', 'prefers-color-scheme: dark'])
    assert.ok(html.includes(s), s);
});
