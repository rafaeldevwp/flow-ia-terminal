import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
await import('../js/prototipo-memoria-papel.js');
const Core = globalThis.MemoriaPapelCore;

function synth(n = 600, seed = 7) {
  let s = seed; const rnd = () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const bars = []; let c = 40;
  for (let i = 0; i < n; i++) {
    const drift = Math.sin(i / 55) * 0.004;
    const o = c, cl = c * (1 + drift + (rnd() - 0.5) * 0.02);
    bars.push({ t: 1700000000000 + i * 86400000, o,
      h: Math.max(o, cl) * (1 + rnd() * 0.006),
      l: Math.min(o, cl) * (1 - rnd() * 0.006), c: cl,
      v: 1000000 * (0.5 + rnd()) });
    c = cl;
  }
  return bars;
}

test('regra congelada com hash e features declaradas', () => {
  assert.equal(Core.RULE.k, 30);
  assert.equal(Core.RULE.embargo, 20);
  assert.equal(Core.RULE.features.length, 13);
  assert.match(Core.RULE_HASH, /^[0-9a-f]{8}$/);
  assert.equal(Core.RULE.strategy.probMin, 0.65);
});

test('pt-BR: vírgula e milhar', () => {
  assert.equal(Core.parseNumBR('30,0'), 30);
  assert.equal(Core.parseNumBR('1.234,56'), 1234.56);
  assert.equal(Core.parseNumBR('50.000'), 50000);
  assert.ok(Number.isNaN(Core.parseNumBR('abc')));
});

test('candle null do Yahoo é descartado', () => {
  const bars = Core.barsFromYahoo({ chart: { result: [{
    timestamp: [1, 2, 3],
    indicators: { quote: [{ open: [10, null, 11], high: [11, null, 12],
      low: [9, null, 10], close: [10.5, null, 11.5],
      volume: [100, null, 120] }] } }] } });
  assert.equal(bars.length, 2);
});

test('vizinhos só do passado, com purga e sem sobreposição', () => {
  const bars = synth(), feat = Core.featureVectors(bars);
  const i = 500, r = Core.readingAt(bars, feat, i);
  assert.ok(r.candidates > 300);
  for (const m of r.neighbors)
    assert.ok(m.j + Core.RULE.embargo <= i, 'desfecho conhecido');
  const js = r.neighbors.map(m => m.j);
  for (let a = 0; a < js.length; a++)
    for (let b = a + 1; b < js.length; b++)
      assert.ok(Math.abs(js[a] - js[b]) >= Core.RULE.neighborGap);
});

test('anti-lookahead: adulterar o futuro não muda a leitura', () => {
  const bars = synth(), i = 480;
  const r1 = Core.readingAt(bars, Core.featureVectors(bars), i);
  const poisoned = bars.map((b, x) => x > i
    ? { ...b, o: b.o * 3, h: b.h * 3, l: b.l * 3, c: b.c * 3 } : b);
  const r2 = Core.readingAt(poisoned, Core.featureVectors(poisoned), i);
  assert.equal(r1.ok, r2.ok);
  assert.deepEqual(r1.neighbors.map(m => m.j), r2.neighbors.map(m => m.j));
  if (r1.ok) assert.equal(r1.horizons[10].probUp, r2.horizons[10].probUp);
  /* truncar no cursor = replay fiel */
  const trunc = bars.slice(0, i + 1);
  const r3 = Core.readingAt(trunc, Core.featureVectors(trunc), i);
  assert.deepEqual(r1.neighbors.map(m => m.j), r3.neighbors.map(m => m.j));
});

test('sem leitura com histórico curto', () => {
  const bars = synth(150), feat = Core.featureVectors(bars);
  const r = Core.readingAt(bars, feat, 149);
  assert.equal(r.ok, false);
  assert.match(r.reason, /amostra|histórico|insuficientes/);
});

test('distribuição: probabilidade, quartis, MFE/MAE coerentes', () => {
  const bars = synth(800), feat = Core.featureVectors(bars);
  let r = null;
  for (let i = 799; i > 400 && !r; i--) {
    const x = Core.readingAt(bars, feat, i);
    if (x.ok) r = x;
  }
  assert.ok(r, 'algum ponto com leitura');
  for (const h of [5, 10, 20]) {
    const x = r.horizons[h];
    assert.ok(x.probUp >= 0 && x.probUp <= 1);
    assert.ok(x.q25Ret <= x.medianRet && x.medianRet <= x.q75Ret);
    assert.ok(x.medianMfeAtr >= 0 && x.medianMaeAtr <= 0);
    assert.equal(x.n, r.neighbors.length);
  }
  assert.equal(r.trajectories.length, r.neighbors.length);
  assert.equal(r.trajectories[0].pts.length, 21);
});

test('estratégia: entrada na abertura seguinte, stop antes do alvo', () => {
  const bars = synth(900), feat = Core.featureVectors(bars);
  const { trades } = Core.runStrategy(bars, feat, { probMin: 0.5 });
  for (const t of trades) {
    assert.equal(t.entryIdx, t.signalIdx + 1);
    assert.equal(t.entry, bars[t.entryIdx].o);
    assert.ok(t.stop < t.entry && t.target > t.entry);
    assert.ok(t.netR < t.grossR, 'custo cobrado');
    assert.ok(t.barsHeld <= 20);
  }
  const m = Core.tradeMetrics(trades);
  if (trades.length) assert.ok(m.expNet <= m.expGross);
});

test('personalidade mede pernas e rompimentos', () => {
  const bars = synth(800);
  const p = Core.personality(bars, Core.featureVectors(bars));
  assert.ok(p.legs > 10);
  assert.ok(p.upLegAtr > 0 && p.downLegAtr > 0);
});

test('isolamento: protótipo não escreve fora de proto-memoria-papel:', () => {
  const src = fs.readFileSync(new URL(
    '../js/prototipo-memoria-papel.js', import.meta.url), 'utf8');
  const writes = [...src.matchAll(/localStorage\.setItem\(([^,]+)/g)]
    .map(m => m[1]);
  assert.ok(writes.length >= 1);
  for (const w of writes) assert.match(w, /LS \+/);
  assert.match(src, /proto-memoria-papel:/);
  const html = fs.readFileSync(new URL(
    '../prototipo-memoria-papel.html', import.meta.url), 'utf8');
  assert.match(html, /protótipo/i);
  assert.doesNotMatch(html, /manifest/);
});
