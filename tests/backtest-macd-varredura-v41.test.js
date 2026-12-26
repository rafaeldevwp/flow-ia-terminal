import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const load = (p) => {
  const m = { exports: {} };
  new Function('module', 'exports', 'window', 'globalThis', 'require',
    fs.readFileSync(new URL(p, root), 'utf8'))(
    m, m.exports, globalThis, globalThis, () => globalThis.LabIndicators);
  return m.exports;
};
globalThis.LabIndicators = load('js/vendor/indicators.js');
globalThis.LabStrategies = load('js/vendor/strategies.js');
globalThis.LabEngine = load('js/vendor/engine.js');
const sandbox = { console, Intl, Map, Set };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(
  fs.readFileSync(new URL('js/modules/29-paper-macd.js', root), 'utf8'),
  sandbox, { filename: '29-paper-macd.js' });
globalThis.PaperMacdCore = sandbox.PaperMacdCore;
const bt = load('js/modules/26-backtest.js');
const S = bt.MACD_SWEEP_STRATEGY;

/* payload real PETR4 diário (auditoria v40) */
const payload = JSON.parse(fs.readFileSync(
  new URL('../../auditoria-prototipo-ux/v40/yahoo-PETR4-1d.json',
    import.meta.url), 'utf8'));
const bars = sandbox.PaperMacdCore.barsFromYahoo(payload);

test('v41: estratégia no pool com selo e padrão = paper congelado', () => {
  assert.equal(S.id, 'macd_varredura_sm');
  assert.equal(S.name, 'MACD × Varredura SM');
  assert.deepEqual(S.timeframes, ['1d']);
  assert.match(S.description, /treino \+0,170R/);
  assert.match(S.description, /fora da amostra \+0,361R/);
  assert.match(S.description, /paper em validação/);
  const defs = Object.fromEntries(S.params.map(p => [p.key, p.def]));
  assert.deepEqual(defs, { macdRapida: 12, macdLenta: 26, macdSinal: 9,
    janelaVarredura: 12, stopAtr: 1.5, targetR: 2, maxBars: 30 });
  assert.deepEqual(bt.MACD_SWEEP_DEFAULTS, defs);
  assert.equal(sandbox.PaperMacdCore.RULE_HASH, 'b625b696');
  const idx = fs.readFileSync(new URL('index.html', root), 'utf8');
  assert.match(idx, /20 estratégias do pool/);
  assert.match(idx, /appVersion">v41</);
  assert.equal(JSON.parse(fs.readFileSync(
    new URL('version.json', root), 'utf8')).version, 'v41');
});

test('sinal só com varredura conhecida na janela, só compras', () => {
  const ctx = globalThis.LabEngine.buildContext(bars);
  const sweeps = sandbox.PaperMacdCore._sweepsBuy(bars);
  const m = ctx.macd(12, 26, 9);
  let signals = 0, crosses = 0;
  for (let i = 1; i < bars.length; i++) {
    const cross = m.line[i] != null && m.signal[i] != null &&
      m.line[i - 1] != null && m.signal[i - 1] != null &&
      m.line[i] > m.signal[i] && m.line[i - 1] <= m.signal[i - 1];
    if (cross) crosses++;
    const sig = S.signal(ctx, i, { ...bt.MACD_SWEEP_DEFAULTS });
    if (!sig) continue;
    signals++;
    assert.equal(sig.side, 1);
    assert.equal(sig.stopAtr, 1.5);
    assert.equal(sig.targetR, 2);
    assert.equal(sig.maxBars, 30);
    assert.ok(cross, 'sinal sem cruzamento MACD em ' + i);
    assert.ok(sweeps.some(s => s.knownIdx <= i && s.knownIdx > i - 12),
      'sinal sem varredura conhecida na janela em ' + i);
  }
  assert.ok(crosses > signals, 'filtro da varredura precisa barrar algum cruzamento');
  assert.ok(signals > 0, 'PETR4 real deveria gerar sinais');
});

test('sem lookahead: adulterar o futuro não muda sinais conhecidos', () => {
  const cut = bars.length - 120;
  const ctxFull = globalThis.LabEngine.buildContext(bars);
  const altered = bars.map((b, i) => i > cut
    ? { ...b, o: b.o * 3, h: b.h * 3, l: b.l * 3, c: b.c * 3 } : b);
  const ctxAlt = globalThis.LabEngine.buildContext(altered);
  for (let i = 1; i <= cut; i++) {
    const a = S.signal(ctxFull, i, { ...bt.MACD_SWEEP_DEFAULTS });
    const b = S.signal(ctxAlt, i, { ...bt.MACD_SWEEP_DEFAULTS });
    assert.equal(!!a, !!b, 'sinal mudou em ' + i + ' com futuro adulterado');
  }
});

test('rodar no motor reproduz trades do cruzamento com custos do módulo', () => {
  const r = bt.runMoney(bars, S, {
    capital: 100000, sizingMode: 'qty', qty: 100,
    costs: { fixed: 0, pct: 0.03, emolPct: 0.03 }, slippageBps: 5,
    params: { ...bt.MACD_SWEEP_DEFAULTS } });
  assert.ok(r.trades.length > 0);
  r.trades.forEach(t => {
    assert.equal(t.side, 1);
    assert.equal(t.entryIdx, t.signalIdx + 1);
  });
  assert.ok(isFinite(r.metrics.netR ?? r.metrics.net));
});
