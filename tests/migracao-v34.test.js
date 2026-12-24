import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const g = {};
new Function('window', fs.readFileSync(
  new URL('../js/modules/00-migracao-v34.js', import.meta.url), 'utf8'))(g);
const M = g.FlowMigracaoV34;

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

test('migração v34: copia o que só existe no protótipo', () => {
  const s = fakeStorage({
    'proto-profit:pp:alertas': JSON.stringify([{ id: 'a1', ticker: 'PETR4' }]),
    'proto-profit:pp:planos': JSON.stringify([{ id: 'p1', ticker: 'VALE3' }]),
    'proto-workspace:ws:layout': 'swing',
  });
  const r = M.migrate(s);
  assert.equal(r.migrated, 3);
  assert.deepEqual(JSON.parse(s.getItem('pp:alertas')),
    [{ id: 'a1', ticker: 'PETR4' }]);
  assert.deepEqual(JSON.parse(s.getItem('pp:planos')),
    [{ id: 'p1', ticker: 'VALE3' }]);
  assert.equal(s.getItem('ws:layout'), 'swing');
  assert.equal(s.getItem('proto-profit:pp:alertas'), null, 'chave do protótipo removida');
  assert.ok(s.getItem(M.MARK), 'marcador gravado');
});

test('migração v34: oficial vence, coleções fazem união sem duplicar', () => {
  const s = fakeStorage({
    /* desenho oficial + desenho novo do protótipo, mesmo id divergente */
    'grafico-pro:PETR4:1d': JSON.stringify([{ id: 'd1', preco: 30 }]),
    'proto-profit:grafico-pro:PETR4:1d':
      JSON.stringify([{ id: 'd1', preco: 99 }, { id: 'd2', preco: 31 }]),
    /* posição real oficial + posição criada no protótipo */
    'flowia:posicoes:v1': JSON.stringify({ version: 1, posicoes: [{ id: 'pos1' }] }),
    'proto-profit:flowia:posicoes:v1':
      JSON.stringify({ version: 1, posicoes: [{ id: 'pos2' }] }),
    /* alerta mesmo id: oficial vence; alerta novo entra */
    'pp:alertas': JSON.stringify([{ id: 'a1', price: 40 }]),
    'proto-profit:pp:alertas':
      JSON.stringify([{ id: 'a1', price: 99 }, { id: 'a2', price: 41 }]),
    /* preferência escalar: oficial vence */
    'grafico-pro:modulo-oculto': '1',
    'proto-workspace:grafico-pro:modulo-oculto': '0',
    /* layout oficial vence por nome, layout novo entra */
    'grafico-pro:layouts': JSON.stringify({ meu: { tf: '1d' } }),
    'proto-profit:grafico-pro:layouts':
      JSON.stringify({ meu: { tf: '60m' }, outro: { tf: '15m' } }),
  });
  M.migrate(s);
  assert.deepEqual(JSON.parse(s.getItem('grafico-pro:PETR4:1d')),
    [{ id: 'd1', preco: 30 }, { id: 'd2', preco: 31 }]);
  assert.deepEqual(JSON.parse(s.getItem('pp:alertas')),
    [{ id: 'a1', price: 40 }, { id: 'a2', price: 41 }]);
  assert.equal(s.getItem('grafico-pro:modulo-oculto'), '1');
  assert.deepEqual(JSON.parse(s.getItem('grafico-pro:layouts')),
    { meu: { tf: '1d' }, outro: { tf: '15m' } });
  /* posições: objeto oficial preservado (nunca sobrescrito) */
  const pos = JSON.parse(s.getItem('flowia:posicoes:v1'));
  assert.equal(pos.version, 1);
  assert.ok(pos.posicoes.some(p => p.id === 'pos1'));
});

test('migração v34: roda uma vez só, não ressuscita excluído', () => {
  const s = fakeStorage({
    'proto-profit:pp:alertas': JSON.stringify([{ id: 'a1' }]),
  });
  M.migrate(s);
  s.removeItem('pp:alertas'); /* usuário excluiu na oficial */
  s.setItem('proto-profit:pp:alertas', JSON.stringify([{ id: 'a1' }]));
  const r = M.migrate(s);
  assert.equal(r.skipped, true);
  assert.equal(s.getItem('pp:alertas'), null);
});

test('migração v34: sem dados de protótipo, oficial intacta', () => {
  const s = fakeStorage({ 'grafico-pro:aparencia': '{"tema":"escuro"}' });
  M.migrate(s);
  assert.equal(s.getItem('grafico-pro:aparencia'), '{"tema":"escuro"}');
});
