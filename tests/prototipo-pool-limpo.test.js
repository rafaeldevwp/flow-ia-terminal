import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const load = (p, g) => {
  const m = { exports: {} };
  new Function('module', 'exports', 'window', 'globalThis', 'require',
    read(p))(m, m.exports, g, g, () => g.LabIndicators);
  return m.exports;
};
const g = { console, Intl, Map, Set, WeakMap };
g.window = g; g.globalThis = g;
g.LabIndicators = load('js/vendor/indicators.js', g);
g.LabStrategies = load('js/vendor/strategies.js', g);
g.LabEngine = load('js/vendor/engine.js', g);
const sandbox = { console, Intl, Map, Set };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(read('js/modules/29-paper-macd.js'), sandbox,
  { filename: '29-paper-macd.js' });
g.PaperMacdCore = sandbox.PaperMacdCore;
const bt = load('js/modules/26-backtest.js', g);
g.FlowBacktest = bt;
const P = load('js/prototipo-pool-limpo.js', g);

const IDS_ESPERADOS = ['macd_varredura_sm', 'estocastico', 'duasSemanas'];
const IDS_REMOVIDOS = ['padroes60', 'trap', 'ifr2', 'pullback', 'mme9',
  'pfr', 'compressao', 'difusor', 'crisp123', 'flowia',
  'classic_ema_cross', 'classic_ifr2', 'classic_macd',
  'classic_bollinger', 'classic_donchian', 'classic_stoch',
  'classic_rsi'];

test('pool limpo: exatamente 3, na ordem, com selo e números', () => {
  assert.deepEqual(P.POOL_LIMPO.map((e) => e.id), IDS_ESPERADOS);
  for (const e of P.POOL_LIMPO) {
    assert.ok(e.selo.length > 3, e.id);
    assert.match(e.numeros, /R\/trade|R líquido|n=|walk-forward/i, e.id);
  }
  assert.equal(P.POOL_LIMPO[0].selo, 'MANTER · PAPER');
  assert.equal(P.POOL_LIMPO[1].selo, 'PROMISSORA PRINCIPAL');
  assert.equal(P.POOL_LIMPO[2].selo, 'PROMISSORA');
});

test('resolverDefs: 3 defs, removidas ausentes, selo na descrição', () => {
  const defs = P.resolverDefs(g.LabStrategies.STRATEGIES,
    bt.MACD_SWEEP_STRATEGY);
  assert.deepEqual(defs.map((d) => d.id), IDS_ESPERADOS);
  for (const id of IDS_REMOVIDOS)
    assert.ok(!defs.some((d) => d.id === id), id);
  for (const d of defs) {
    assert.ok(d.selo, d.id);
    assert.match(d.description, /Auditorias 26\/12\/2026/, d.id);
    assert.match(d.description, /Backtest não é prova/, d.id);
    assert.equal(typeof d.signal, 'function', d.id);
  }
  /* idempotente: resolver de novo sobre defs já resolvidas */
  const deNovo = P.resolverDefs(defs, bt.MACD_SWEEP_STRATEGY);
  assert.equal(deNovo[1].description, defs[1].description);
});

test('filtrarVendor: seletor do Backtest fica com estocástico + Duas Semanas', () => {
  const filtrado = P.filtrarVendor(g.LabStrategies.STRATEGIES);
  assert.deepEqual(filtrado.map((d) => d.id),
    ['estocastico', 'duasSemanas']);
  /* vendor original não é mutado */
  const original = g.LabStrategies.STRATEGIES
    .find((s) => s.id === 'estocastico');
  assert.equal(original.params.find((p) => p.key === 'sobrevenda').def, 30);
  assert.equal(original.selo, undefined);
});

test('estocástico: padrão novo 20 rotulado, TF só diário', () => {
  const def = P.resolverDefs(g.LabStrategies.STRATEGIES,
    bt.MACD_SWEEP_STRATEGY).find((d) => d.id === 'estocastico');
  assert.equal(def.params.find((p) => p.key === 'sobrevenda').def, 20);
  assert.match(def.name, /sobrevenda 20/);
  assert.deepEqual(def.timeframes, ['1d']);
  assert.match(def.description, /padrão antigo 30/);
});

test('MACD espelho: nome/TF/params idênticos aos da oficial', () => {
  const oficial = bt.MACD_SWEEP_STRATEGY;
  assert.equal(P.MACD_DEF.name, oficial.name);
  assert.deepEqual(P.MACD_DEF.timeframes, oficial.timeframes);
  assert.deepEqual(
    P.MACD_DEF.params.map((p) => [p.key, p.def]),
    oficial.params.map((p) => [p.key, p.def]));
  assert.deepEqual(bt.MACD_SWEEP_DEFAULTS, {
    macdRapida: 12, macdLenta: 26, macdSinal: 9,
    janelaVarredura: 12, stopAtr: 1.5, targetR: 2, maxBars: 30 });
});

test('migração: removida ignorada, mantida fica, legado 30 detectado', () => {
  const salvo = [
    { uid: 's1', stratId: 'trap', params: {}, mode: 'exec', armed: true },
    { uid: 's2', stratId: 'classic_rsi', params: {} },
    { uid: 's3', stratId: 'estocastico', params: { sobrevenda: 30 } },
    { uid: 's4', stratId: 'macd_varredura_sm', params: {} },
    { uid: 's5', stratId: 'duasSemanas', params: {} },
    null, { semId: true }
  ];
  const m = P.analisarMigracao(salvo);
  assert.deepEqual(m.mantidas.map((x) => x.uid), ['s3', 's4', 's5']);
  assert.deepEqual(m.removidas.map((x) => x.stratId),
    ['trap', 'classic_rsi']);
  assert.match(m.removidas[0].nome, /Trap/);
  assert.equal(m.estocasticoLegado, true);
  assert.deepEqual(P.analisarMigracao(null),
    { mantidas: [], removidas: [], estocasticoLegado: false });
  assert.deepEqual(P.analisarMigracao('lixo').removidas, []);
});

test('candidata Fase 1: exige selo/números/signal e entra nos dois pools', () => {
  assert.throws(() => P.registrarCandidata({ id: 'x1' }), /selo/);
  assert.throws(() => P.registrarCandidata(
    { id: 'x1', selo: 'CANDIDATA — FASE 1' }), /números/);
  assert.throws(() => P.registrarCandidata(
    { id: 'x1', selo: 'CANDIDATA — FASE 1', numeros: 'fora +0,1R/trade' }),
    /signal/);
  const entrada = {
    id: 'candidata_teste', selo: 'CANDIDATA — FASE 1',
    numeros: 'treino +0,100R/trade · fora +0,120R/trade (teste)',
    def: {
      id: 'candidata_teste', name: 'Candidata de teste (diário)',
      author: 'Fase 1', status: 'experimental', mode: 'swing',
      timeframes: ['1d'], description: 'Regra de teste.',
      params: [{ key: 'stopAtr', label: 'Stop (× ATR)',
        type: 'number', def: 1.5, step: 0.1 }],
      signal: () => null
    }
  };
  P.registrarCandidata(entrada);
  const defs = P.resolverDefs(g.LabStrategies.STRATEGIES,
    bt.MACD_SWEEP_STRATEGY);
  assert.equal(defs.length, 4);
  assert.equal(defs[3].selo, 'CANDIDATA — FASE 1');
  assert.ok(g.LabStrategies.STRATEGIES
    .some((s) => s.id === 'candidata_teste'),
    'entra também no seletor do Backtest');
  assert.throws(() => P.registrarCandidata(entrada), /já registrada/);
  /* desfaz para não poluir os demais testes do arquivo */
  P.POOL_LIMPO.pop();
  g.LabStrategies.STRATEGIES = g.LabStrategies.STRATEGIES
    .filter((s) => s.id !== 'candidata_teste');
});

test('HTML do protótipo: 3 estágios, sem manifest, oficial referenciada', () => {
  const html = read('prototipo-pool-limpo.html');
  for (const stage of ['pre', 'pool', 'ui'])
    assert.match(html,
      new RegExp(`prototipo-pool-limpo\\.js" data-stage="${stage}"`));
  assert.ok(!html.includes('rel="manifest"'));
  assert.match(html, /css\/prototipo-pool-limpo\.css/);
  assert.match(html, /noindex/);
  /* mesmos módulos da oficial, na mesma ordem relativa */
  const oficial = read('index.html');
  const scripts = (h) => [...h.matchAll(/<script src="([^"]+)"/g)]
    .map((m) => m[1]).filter((s) => !s.includes('pool-limpo') &&
      !s.includes('migracao-v42') && !s.includes('31-warren-chat') &&
      !s.includes('34-paper-alarme'));
  assert.deepEqual(scripts(html), scripts(oficial));
});
