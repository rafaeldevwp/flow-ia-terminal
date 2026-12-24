import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const g = {};
new Function('window', fs.readFileSync(
  new URL('../js/modules/00-migracao-v35.js', import.meta.url), 'utf8'))(g);
const M = g.FlowMigracaoV35;

function fakeStorage(seed) {
  const m = new Map(Object.entries(seed));
  return {
    get length() { return m.size; },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    _m: m,
  };
}

test('migração v35: execuções do protótipo viram oficiais', () => {
  const s = fakeStorage({
    'proto-backtest:runs': JSON.stringify([
      { id: 'r1', name: 'Trap PETR4' }, { id: 'r2', name: 'Flow VALE3' }]),
    'grafico-pro:posicoes': JSON.stringify([{ id: 'p1' }]),
  });
  const r = M.migrate(s);
  assert.equal(r.migrated, 1);
  assert.deepEqual(JSON.parse(s.getItem('flowgraph:backtest:runs')),
    [{ id: 'r1', name: 'Trap PETR4' }, { id: 'r2', name: 'Flow VALE3' }]);
  assert.equal(s.getItem('proto-backtest:runs'), null, 'chave removida');
  assert.equal(s.getItem('grafico-pro:posicoes'),
    JSON.stringify([{ id: 'p1' }]), 'dado oficial intacto');
  assert.ok(s.getItem(M.MARK), 'marcador gravado');
});

test('migração v35: união por id sem duplicar nem sobrescrever', () => {
  const s = fakeStorage({
    'flowgraph:backtest:runs': JSON.stringify([{ id: 'r1', name: 'oficial' }]),
    'proto-backtest:runs': JSON.stringify([
      { id: 'r1', name: 'protótipo' }, { id: 'r2', name: 'nova' }]),
  });
  M.migrate(s);
  assert.deepEqual(JSON.parse(s.getItem('flowgraph:backtest:runs')),
    [{ id: 'r1', name: 'oficial' }, { id: 'r2', name: 'nova' }]);
});

test('migração v35: marcador impede ressuscitar excluído', () => {
  const s = fakeStorage({
    'proto-backtest:runs': JSON.stringify([{ id: 'r1' }]),
  });
  M.migrate(s);
  s.removeItem('flowgraph:backtest:runs'); /* usuário excluiu tudo */
  s.setItem('proto-backtest:runs', JSON.stringify([{ id: 'r1' }]));
  const r = M.migrate(s);
  assert.equal(r.skipped, true);
  assert.equal(s.getItem('flowgraph:backtest:runs'), null);
});
