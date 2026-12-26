import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root), 'utf8');
function load(file, sandbox) {
  vm.runInNewContext(read(file), sandbox, { filename: file });
}
const sandbox = { console, Intl, Map, Set };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
load('js/vendor/indicators.js', sandbox);
load('js/vendor/strategies.js', sandbox);
load('js/vendor/engine.js', sandbox);
load('js/modules/19-liquidez.js', sandbox);
load('js/modules/20-estrutura.js', sandbox);
load('js/modules/21-agressao.js', sandbox);
load('js/modules/28-smart-money.js', sandbox);
load('js/modules/29-paper-macd.js', sandbox);
load('js/modules/30-replay-sinais.js', sandbox);
const g25 = {};
new Function('window', read('js/modules/25-profit-p0.js'))(g25);
const RC = g25.FlowP0.ReplayCore;
const RS = sandbox.ReplaySignalsCore;

/* série determinística com tendência, correções e volume */
function series(n = 420, step = 3600) {
  const bars = [];
  let p = 50;
  for (let i = 0; i < n; i++) {
    const drift = 0.03 + 0.25 * Math.sin(i / 9) +
      (i % 47 === 0 ? -1.2 : 0) + (i % 61 === 0 ? 1.4 : 0) +
      (i % 53 === 0 && i > 0 ? 1.6 : 0);
    const o = p, c = p + drift;
    bars.push({ t: 1700000000 + i * step, o,
      h: Math.max(o, c) + 0.35 + (i % 5) * 0.05,
      l: Math.min(o, c) - 0.35 - (i % 3) * 0.05, c,
      v: 1000000 * (i % 53 === 0 ? 4 : 1 + (i % 7) / 10) });
    p = c;
  }
  return bars;
}
function envFor(bars, extra = {}) {
  const defs = sandbox.LabStrategies || sandbox.Strategies ||
    sandbox.STRATEGIES;
  return Object.assign({
    bars, ticker: 'PETR4', tf: '60m',
    sources: Object.fromEntries(RS.SOURCES.map(s => [s[0], true])),
    strategies: [], buildContext: sandbox.LabEngine.buildContext,
    indicators: [], detectPatterns: null,
    structure: sandbox.StructureCore, structureSensitivity: 'interna',
    liquidity: sandbox.LiquidityCore,
    aggression: sandbox.AggressionCore,
    smartMoney: sandbox.SmartMoneyCore, smParams: {},
    warrenAnalyze: null, alerts: [], plan: null,
    paperMacd: sandbox.PaperMacdCore
  }, extra);
}
const strip = sigs => sigs.map(s => [s.id, s.knownIdx, s.side,
  s.price && +s.price.toFixed(4),
  s.stop && +s.stop.toFixed(4), s.target && +s.target.toFixed(4)]);

test('anti-lookahead: truncar e comparar por ferramenta', () => {
  const bars = series();
  const cursor = 300, from = 200;
  const full = RS.collectRange(envFor(bars.slice(0, cursor + 1)),
    from, cursor);
  /* futuro adulterado não pode mudar sinal já conhecido */
  const poisoned = bars.slice(0, cursor + 1).concat(
    bars.slice(cursor + 1).map(b => ({ ...b, o: 1, h: 2, l: 0.5,
      c: 1.5, v: 9e9 })));
  const trunc = RS.collectRange(
    envFor(poisoned.slice(0, cursor + 1)), from, cursor);
  assert.deepEqual(strip(trunc), strip(full));
  assert.ok(full.length > 0, 'feed não pode vir vazio');
  for (const s of full) {
    assert.ok(s.knownIdx >= from && s.knownIdx <= cursor);
    assert.ok(s.rule && s.tool, 'sinal declara ferramenta e regra');
  }
  const sources = new Set(full.map(s => s.source));
  for (const src of ['estrutura', 'liquidez', 'agressao',
      'smartmoney'])
    assert.ok(sources.has(src), 'fonte presente: ' + src);
});

test('sinal só aparece no known_time (coleta incremental)', () => {
  const bars = series();
  const seen = new Map();
  for (let cursor = 200; cursor <= 320; cursor++) {
    const sigs = RS.collectRange(envFor(bars.slice(0, cursor + 1)),
      cursor, cursor);
    for (const s of sigs) {
      assert.equal(s.knownIdx, cursor,
        s.tool + ' conhecido fora do candle');
      if (!seen.has(s.id)) seen.set(s.id, cursor);
    }
  }
  assert.ok(seen.size > 0);
});

test('estratégias: sinal direto da regra, armada marcada', () => {
  const bars = series();
  const pool = sandbox.LabStrategies?.STRATEGIES ||
    sandbox.LabStrategies?.pool || [];
  assert.ok(pool.length >= 11, 'pool de estratégias carregado');
  const inst = pool.slice(0, 6).map((def, i) => ({
    uid: 'u' + i, def, params: {}, mode: i === 0 ? 'exec' : 'cor',
    armed: i === 0 }));
  const sigs = RS.collectRange(envFor(bars.slice(0, 401),
    { strategies: inst }), 100, 400)
    .filter(s => s.source === 'estrategias');
  for (const s of sigs) {
    assert.ok(s.stop == null || s.side > 0
      ? s.stop == null || s.stop < s.price
      : s.stop > s.price);
    if (s.armed) assert.equal(s.mode, 'exec');
  }
});

test('alertas e plano: disparo simulado uma vez, sem tocar o real', () => {
  const bars = series(120);
  const price = bars[80].c;
  const sigs = RS.collectRange(envFor(bars, {
    alerts: [{ id: 'a1', ticker: 'PETR4', cond: 'acima',
      price, status: 'ativo' }],
    plan: { id: 'p1', ticker: 'PETR4', side: 'compra',
      entry: bars[90].l + 0.01, stop: bars[90].l - 1,
      target: bars[90].l + 2 }
  }), 10, 119);
  const al = sigs.filter(s => s.source === 'alertas');
  const pl = sigs.filter(s => s.source === 'plano');
  assert.equal(al.length, 1);
  assert.match(al[0].rule, /alerta real não dispara/);
  assert.equal(pl.length, 1);
  assert.equal(pl[0].stop, bars[90].l - 1);
});

test('Paper MACD: só 1D no universo; fora disso não inventa', () => {
  const bars = series(420, 86400);
  const intra = RS.collectRange(envFor(bars, { tf: '60m' }), 0, 419)
    .filter(s => s.source === 'papermacd');
  assert.equal(intra.length, 0);
  const fora = RS.collectRange(envFor(bars,
    { tf: '1d', ticker: 'XXXX3' }), 0, 419)
    .filter(s => s.source === 'papermacd');
  assert.equal(fora.length, 0);
  const dentro = RS.collectRange(envFor(bars, { tf: '1d' }), 0, 419)
    .filter(s => s.source === 'papermacd');
  for (const s of dentro) {
    assert.equal(s.side, 1);
    assert.equal(s.stopAtr, 1.5);
    assert.equal(s.targetR, 2);
    assert.match(s.rule, /Paper oficial não é tocado/);
  }
});

test('aceitar: entra na abertura seguinte, stop/alvo, log em R', () => {
  const bars = series(60);
  const cfg = { ticker: 'PETR4', tf: '60m', startIdx: 10,
    endIdx: 59, context: 10, capital: 100000, costPct: 0.05 };
  const s = RC.createSession(cfg);
  s.cursor = 20;
  const sig = { id: 'sig1', tool: 'Teste', side: 1, knownIdx: 20,
    price: bars[20].c, stop: bars[20].c - 1,
    target: bars[20].c + 2, maxBars: 30, atr: 0.7 };
  RC.placeAction(s, { kind: 'signal', decision: 'aceito',
    signal: sig, qty: 100, t: bars[20].t });
  RC.revealBar(s.paper, bars[21], 21);
  s.cursor = 21;
  assert.ok(s.paper.position, 'posição da sessão aberta');
  assert.equal(s.paper.position.avg, bars[21].o,
    'fill na abertura do candle seguinte ao sinal');
  assert.equal(s.paper.position.signalId, 'sig1');
  /* força alvo no candle 25 */
  const hit = { ...bars[25], h: sig.target + 1, o: bars[25].o };
  RC.revealBar(s.paper, hit, 25);
  s.cursor = 25;
  const exit = s.paper.journal.find(j => j.signalId === 'sig1' &&
    j.realizedR != null);
  assert.ok(exit, 'saída com realizedR');
  assert.ok(exit.realizedR > 0);
  assert.ok(RC.summary(s, bars).signalR > 0);
});

test('ignorar registra; ocupado não executa; tempo sai no fecho', () => {
  const bars = series(80);
  const cfg = { ticker: 'PETR4', tf: '60m', startIdx: 10,
    endIdx: 79, context: 10, capital: 100000, costPct: 0.05 };
  const s = RC.createSession(cfg);
  s.cursor = 20;
  RC.placeAction(s, { kind: 'signal', decision: 'ignorado',
    signal: { id: 'ig1', tool: 'X', side: 1, knownIdx: 20 },
    qty: 100, t: bars[20].t });
  assert.ok(s.paper.journal.some(j => j.kind === 'sinal-ignorado'));
  RC.placeAction(s, { kind: 'signal', decision: 'auto',
    signal: { id: 'au1', tool: 'Exec armada', side: 1,
      knownIdx: 20, stopAtr: 1.5, targetR: 2, atr: 0.5,
      maxBars: 3 }, qty: 100, t: bars[20].t });
  RC.placeAction(s, { kind: 'signal', decision: 'aceito',
    signal: { id: 'au2', tool: 'Outra', side: 1, knownIdx: 20,
      stop: 1, target: 999 }, qty: 100, t: bars[20].t });
  assert.ok(s.paper.journal.some(j =>
    j.kind === 'sinal-nao-executado' && j.signalId === 'au2'));
  for (let i = 21; i <= 30; i++) {
    RC.revealBar(s.paper, { ...bars[i], h: bars[i].o + 0.1,
      l: bars[i].o - 0.1, c: bars[i].o }, i);
    s.cursor = i;
  }
  const exit = s.paper.journal.find(j => j.signalId === 'au1' &&
    j.realizedR != null);
  assert.ok(exit && /tempo/.test(exit.rule), 'saída por tempo');
});

test('voltar/avançar reconstrói sem duplicar decisão nem posição', () => {
  const bars = series(90);
  const cfg = { ticker: 'PETR4', tf: '60m', startIdx: 10,
    endIdx: 89, context: 10, capital: 100000, costPct: 0.05 };
  const s = RC.createSession(cfg);
  s.cursor = 20;
  RC.placeAction(s, { kind: 'signal', decision: 'aceito',
    signal: { id: 'sig9', tool: 'Teste', side: 1, knownIdx: 20,
      stop: bars[20].c - 2, target: bars[20].c + 4, maxBars: 30 },
    qty: 100, t: bars[20].t });
  for (let i = 21; i <= 40; i++) {
    RC.revealBar(s.paper, bars[i], i); s.cursor = i;
  }
  const journal1 = JSON.stringify(s.paper.journal);
  RC.rebuild(s, bars, 25);
  RC.rebuild(s, bars, 40);
  assert.equal(JSON.stringify(s.paper.journal), journal1,
    'rebuild determinístico, sem duplicar');
  RC.rebuild(s, bars, 15);
  assert.equal(s.paper.position, null);
  assert.ok(!s.paper.journal.some(j => j.signalId === 'sig9' &&
    j.kind === 'fill'), 'antes da decisão, sem fill');
});

test('v40: módulo no ar, feed declarado, vazamentos fechados', () => {
  const html = read('index.html');
  const js25 = read('js/modules/25-profit-p0.js');
  const js30 = read('js/modules/30-replay-sinais.js');
  const js21 = read('js/modules/21-agressao.js');
  assert.match(html, /30-replay-sinais\.js/);
  assert.match(html, /id="appVersion">v41</);
  assert.equal(JSON.parse(read('version.json')).version, 'v41');
  assert.match(read('sw.js'), /30-replay-sinais\.js/);
  /* histórico completo até o cursor, futuro fora */
  assert.match(js25, /fullBars\.slice\(0, upto \+ 1\)/);
  /* pausa no sinal inclusive +10/play */
  assert.match(js25, /pauseAtSignal/);
  assert.match(js30, /pausar ao surgir sinal/);
  assert.match(js30, /Pausados de propósito/);
  assert.match(js30, /Aceitar e simular/);
  /* agressão importada/ponte pausadas no replay */
  assert.match(js21, /aggIsReplay\(\)\) return null/);
  assert.match(js21, /!aggIsReplay\(\) && aggB3/);
  /* nada de Loja P0 no oficial */
  assert.ok(!html.includes('prototipo-loja'));
});
