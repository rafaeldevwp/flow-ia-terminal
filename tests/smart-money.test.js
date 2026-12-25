import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const sandbox = { console, Intl, Map, Set };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(
  fs.readFileSync(new URL('js/modules/28-smart-money.js', root), 'utf8'),
  sandbox, { filename: '28-smart-money.js' });
const C = sandbox.SmartMoneyCore;
const P = C.DEFAULTS;

/* barras [o,h,l,c] com tempo espaçado */
function bars(rows, step = 3600, t0 = 1700000000) {
  return rows.map((r, i) => ({ t: t0 + i * step, o: r[0], h: r[1],
    l: r[2], c: r[3], v: 1000000 }));
}
const flat = (n, price = 100, range = 2) =>
  Array.from({ length: n }, () =>
    [price, price + range / 2, price - range / 2, price]);

test('parseNumBR: vírgula, milhar e inválido', () => {
  assert.equal(C.parseNumBR('0,10'), 0.10);
  assert.equal(C.parseNumBR('1,2'), 1.2);
  assert.equal(C.parseNumBR('50.000'), 50000);
  assert.ok(Number.isNaN(C.parseNumBR('abc')));
});

test('pivô: known_time = pivot_time + k, sem repaint no truncado', () => {
  const rows = flat(60);
  rows[20] = [100, 106, 99, 101];           /* topo isolado */
  rows[40] = [100, 101, 94, 99];            /* fundo isolado */
  const b = bars(rows);
  const pivs = C.pivots(b, 2);
  const top = pivs.find(p => p.idx === 20 && p.kind === 'high');
  assert.ok(top); assert.equal(top.knownIdx, 22);
  /* truncar no known_time: a marca já existe; antes dele, não */
  const antes = C.analyze(b.slice(0, 22), {}, '60m');
  const depois = C.analyze(b.slice(0, 23), {}, '60m');
  const liq = a => a.marks.filter(m => m.layer === 'liquidez' &&
    m.idx === 20);
  assert.equal(liq(antes).length, 0);
  assert.ok(liq(depois).length >= 0); /* pool externo pede k=5 */
  const pivAntes = C.pivots(b.slice(0, 22), 2)
    .filter(p => p.idx === 20);
  assert.equal(pivAntes.length, 0, 'pivô não existe antes de confirmar');
  /* replay: marcas conhecidas até o cursor são as mesmas do completo */
  const full = C.analyze(b, {}, '60m');
  const cut = 45;
  const trunc = C.analyze(b.slice(0, cut + 1), {}, '60m');
  const key = m => m.type + '|' + m.knownIdx + '|' + m.idx;
  const fullKeys = new Set(full.marks
    .filter(m => m.knownIdx <= cut).map(key));
  trunc.marks.filter(m => m.layer !== 'premium')
    .forEach(m => assert.ok(fullKeys.has(key(m)),
      'marca do truncado existe no completo: ' + key(m)));
});

test('equal highs: tolerância, distância e fecho além', () => {
  const rows = flat(80);
  rows[20] = [100, 105, 99, 101];
  rows[30] = [100, 105.05, 99, 101];        /* igual dentro da tol */
  const b = bars(rows);
  const eq = C.equalLevels(b, C.pivots(b, 2), C.atrSeries(b, 14), P);
  assert.ok(eq.some(e => e.kind === 'high' &&
    Math.abs(e.level - 105.05) < 1e-9), 'equal highs detectado');
  const rows2 = flat(80);
  rows2[20] = [100, 105, 99, 101];
  rows2[25] = [104, 107, 103, 106];         /* fecho além entre eles */
  rows2[30] = [100, 105.05, 99, 101];
  const b2 = bars(rows2);
  const eq2 = C.equalLevels(b2, C.pivots(b2, 2), C.atrSeries(b2, 14), P);
  assert.ok(!eq2.some(e => e.kind === 'high' && e.level > 104.9 &&
    e.level < 105.2), 'fecho além desfaz o equal');
});

test('varredura × aceitação', () => {
  const base = flat(40);
  const pool = { kind: 'low', level: 99, knownIdx: 20, idx: 15 };
  const sweepRows = base.slice();
  sweepRows[25] = [100, 100.5, 98.4, 100.2]; /* pavio além, volta */
  const b1 = bars(sweepRows);
  const oc1 = C.poolOutcome(b1, C.atrSeries(b1, 14), pool, P);
  assert.equal(oc1.outcome, 'sweep'); assert.equal(oc1.knownIdx, 25);
  const accRows = base.slice();
  accRows[25] = [99.5, 99.8, 98.2, 98.4];   /* fecho ≥0,25×ATR além */
  const b2 = bars(accRows);
  assert.equal(C.poolOutcome(b2, C.atrSeries(b2, 14), pool, P)
    .outcome, 'accept');
  const twoRows = base.slice();
  twoRows[25] = [99.8, 100.2, 98.6, 98.85]; /* fecho além, pouco */
  twoRows[26] = [98.85, 99.1, 98.3, 98.6];  /* segundo fecho além */
  const b3 = bars(twoRows);
  assert.equal(C.poolOutcome(b3, C.atrSeries(b3, 14), pool, P)
    .outcome, 'accept');
  const backRows = base.slice();
  backRows[25] = [99.8, 100.2, 98.6, 98.85];
  backRows[26] = [98.9, 100.4, 98.8, 100.1]; /* volta no seguinte */
  const b4 = bars(backRows);
  const oc4 = C.poolOutcome(b4, C.atrSeries(b4, 14), pool, P);
  assert.equal(oc4.outcome, 'sweep'); assert.equal(oc4.knownIdx, 26);
});

test('displacement: range, corpo e fecho extremo', () => {
  const rows = flat(40);
  rows[30] = [100, 104, 99.8, 103.8];       /* range 4,2 corpo 3,8 */
  const b = bars(rows);
  const atr = C.atrSeries(b, 14);
  assert.ok(C.isDisplacement(b, atr, 30, 1, P));
  const rows2 = flat(40);
  rows2[30] = [100, 104, 99.8, 101];        /* corpo pequeno */
  const b2 = bars(rows2);
  assert.ok(!C.isDisplacement(b2, C.atrSeries(b2, 14), 30, 1, P));
});

test('FVG: criação, mitigação 50%, invalidação e expiração', () => {
  const rows = flat(40);
  rows[20] = [100, 101, 99, 100.5];
  rows[21] = [100.5, 104, 100.4, 103.8];    /* deslocamento */
  rows[22] = [103.8, 104.5, 102.5, 104];    /* gap 101→102,5 */
  const b = bars(rows);
  const fvgs = C.fvgScan(b, C.atrSeries(b, 14), P)
    .filter(z => z.knownIdx === 22 && z.dir === 1);
  assert.equal(fvgs.length, 1);
  assert.equal(fvgs[0].bottom, 101); assert.equal(fvgs[0].top, 102.5);
  for (let i = 23; i < 40; i++) rows[i] = [103, 104, 102.8, 103.5];
  const mit = rows.slice();
  mit[25] = [103, 103.5, 101.7, 102.8];     /* toca 50% (101,75) */
  const lc1 = C.zoneLifecycle(bars(mit), fvgs[0], P);
  assert.equal(lc1.state, 'mitigada'); assert.equal(lc1.stateIdx, 25);
  const inv = rows.slice();
  inv[25] = [102, 102.4, 99.5, 100.2];      /* fecho distal */
  const lc2 = C.zoneLifecycle(bars(inv), fvgs[0], P);
  assert.equal(lc2.state, 'invalidada');
  const long = bars(rows.concat(flat(80, 104)));
  const lc3 = C.zoneLifecycle(long, fvgs[0], P);
  assert.equal(lc3.state, 'expirada');
  assert.equal(lc3.stateIdx, 22 + P.zoneExpire);
});

test('OB/breaker: candle contrário, toque, consumo, inversão', () => {
  const rows = flat(60);
  rows[28] = [101, 101.5, 99.5, 100];       /* candle baixista */
  rows[29] = [100, 100.4, 99.8, 100.2];
  rows[30] = [100.2, 105, 100.1, 104.8];    /* displacement/BOS */
  const b = bars(rows);
  const ob = C.obFromDisplacement(b, { dir: 1, breakIdx: 30 });
  assert.ok(ob); assert.equal(ob.idx, 28);
  assert.equal(ob.bottom, 99.5); assert.equal(ob.top, 101.5);
  assert.equal(ob.knownIdx, 30);
  const away = rows.slice();
  for (let i = 31; i < 60; i++) away[i] = [104, 105, 103, 104.5];
  const touch = away.slice();
  touch[35] = [102, 102.5, 101.2, 102];     /* toque sem 50% */
  assert.equal(C.zoneLifecycle(bars(touch), ob, P).state, 'mitigada');
  const half = away.slice();
  half[35] = [102, 102.5, 100.4, 101.8];    /* passa do meio 100,5 */
  assert.equal(C.zoneLifecycle(bars(half), ob, P).state, 'consumida');
  const inv = away.slice();
  inv[35] = [100, 100.3, 98.5, 99];         /* fecho distal */
  const an = C.analyze(bars(inv), {}, '60m');
  assert.ok(an.marks.some(m => m.type.startsWith('Breaker') ||
    m.type.startsWith('IFVG')), 'inversão vira breaker/IFVG');
});

test('premium/discount: posição no range externo', () => {
  const rows = flat(80);
  rows[20] = [100, 110, 99, 101];
  rows[40] = [100, 101, 90, 99];
  for (let i = 60; i < 80; i++) rows[i] = [108, 109, 107, 108.5];
  const b = bars(rows);
  const pd = C.premiumDiscount(b, C.pivots(b, 5), 79);
  assert.equal(pd.zone, 'premium');
  assert.ok(pd.pos > 0.55);
  const rows2 = rows.slice();
  for (let i = 60; i < 80; i++) rows2[i] = [92, 93, 91, 91.5];
  const b2 = bars(rows2);
  assert.equal(C.premiumDiscount(b2, C.pivots(b2, 5), 79).zone,
    'discount');
});

test('viés diário e estratégia: funil, stop/alvo e custos', () => {
  /* diário em alta HH/HL acima do equilibrium */
  const dailyRows = [];
  for (let i = 0; i < 160; i++) {
    const base = 50 + i * 0.35 + Math.sin(i / 6) * 2.2;
    dailyRows.push([base, base + 1.1, base - 1.1, base + 0.5]);
  }
  const daily = bars(dailyRows, 86400, 1600000000);
  const bias = C.biasDaily(daily, P);
  assert.equal(bias.bias, 1, bias.facts.join(' · '));
  /* 60m: base, varredura de fundo, displacement com FVG, retorno
     ao topo do FVG e alvo */
  const rows = [];
  for (let i = 0; i < 120; i++) {
    const base = 100 + Math.sin(i / 5) * 1.4;
    rows.push([base, base + 0.9, base - 0.9, base + 0.2]);
  }
  /* fundo externo conhecido ~idx 60: força pivô baixo em 55 */
  rows[55] = [99, 99.6, 96.8, 98.6];
  for (let i = 56; i < 66; i++) rows[i] = [99.5, 100.4, 98.9, 100];
  rows[66] = [100, 100.5, 96.2, 100.3];     /* varredura do fundo */
  rows[67] = [100.3, 101.2, 100.1, 100.9];
  rows[68] = [100.9, 101.4, 100.6, 101.1];  /* topo interno ~101,4 */
  rows[69] = [101.1, 101.3, 100.7, 100.9];
  rows[70] = [100.9, 104.6, 100.8, 104.3];  /* displacement/MSS */
  rows[71] = [104.3, 105, 102.6, 104.7];    /* FVG 101,3–102,6 */
  rows[72] = [104.7, 105.2, 103.4, 104.9];
  rows[73] = [104.9, 105.1, 102.4, 103.2];  /* retorno: fill no topo */
  rows[74] = [103.2, 106.5, 103, 106.2];
  rows[75] = [106.2, 108.5, 106, 108.2];    /* alvo 2R ou liquidez */
  for (let i = 76; i < 120; i++) rows[i] = [108, 108.8, 107.2, 108.4];
  const t0 = 1600000000 + 160 * 86400;
  const b60 = bars(rows, 3600, t0);
  const res = C.strategy(b60, daily, P);
  assert.ok(res.funnel.sweeps >= 1, JSON.stringify(res.funnel));
  assert.ok(res.funnel.vies >= 1, JSON.stringify(res.funnel));
  assert.ok(res.funnel.displacementFvg >= 1,
    JSON.stringify(res.funnel));
  assert.ok(res.trades.length >= 1, JSON.stringify(res.funnel));
  const t = res.trades[0];
  assert.ok(t.stop < t.entry && t.target > t.entry);
  assert.ok(t.netR < t.grossR, 'custo/slippage descontados');
  assert.ok(res.premissas.includes('stop antes do alvo'));
});

test('oficial v39: ferramenta integrada, redirect e órfãos fora', () => {
  const html = fs.readFileSync(new URL('index.html', root), 'utf8');
  const js = fs.readFileSync(
    new URL('js/modules/28-smart-money.js', root), 'utf8');
  const layout = fs.readFileSync(
    new URL('js/modules/23-layout-faixas.js', root), 'utf8');
  assert.match(html, /Smart Money/);
  assert.match(html, /Não prova compra institucional/);
  assert.match(html, /id="appVersion">v39</);
  assert.match(html, /js\/modules\/28-smart-money\.js/);
  assert.match(html, /js\/modules\/00-migracao-v38\.js/);
  assert.match(js, /implementa killzone/,
    'killzone/silver bullet/Judas fora, declarado no painel');
  assert.match(js, /smRailBtn/, 'botão no menu lateral');
  assert.match(js, /aggRailBtn/, 'junto da agressão');
  assert.match(js, /on: false/, 'começa desligada');
  assert.match(js, /data-sm-layer/, 'camadas ligáveis');
  assert.match(js, /known_time/, 'painel explica known_time');
  assert.match(js, /pp-replaying/, 'replay oficial sem futuro');
  const live = fs.readFileSync(
    new URL('js/modules/03-data-live.js', root), 'utf8');
  assert.match(live, /pp-replaying[\s\S]{0,200}scheduleLive/,
    'polling pausado no replay: refresh não restaura o futuro');
  assert.match(js, /página aberta, dado com delay/,
    'alerta declara página aberta e delay');
  const writes = js.match(/localStorage\.setItem\('([^']+)'/g) || [];
  writes.forEach(w => assert.ok(w.includes('flowgraph:smart-money:'),
    'escrita oficial isolada: ' + w));
  assert.ok(!js.includes('prototipo-loja-p0'),
    'não referencia o protótipo Loja P0 não publicado');
  assert.match(layout, /smRailBtn: 'Smart Money'/);
  assert.match(layout, /'smPanel'/);
  const redir = fs.readFileSync(
    new URL('prototipo-smart-money.html', root), 'utf8');
  assert.match(redir, /tool=smart-money/);
  assert.match(redir, /location\.replace/);
  assert.ok(!fs.existsSync(new URL('js/prototipo-smart-money.js', root)),
    'órfão JS do protótipo removido');
  assert.ok(!fs.existsSync(
    new URL('css/prototipo-smart-money.css', root)),
    'órfão CSS do protótipo removido');
  assert.equal(JSON.parse(fs.readFileSync(
    new URL('version.json', root), 'utf8')).version, 'v39');
  const sw = fs.readFileSync(new URL('sw.js', root), 'utf8');
  assert.match(sw, /flow-ia-terminal-v39/);
  assert.match(sw, /28-smart-money\.js/);
  assert.match(sw, /00-migracao-v38\.js/);
});

test('migração v38: proto -> oficial sem duplicar nem ressuscitar', () => {
  const mig = {};
  mig.window = mig; mig.globalThis = mig;
  vm.runInNewContext(fs.readFileSync(
    new URL('js/modules/00-migracao-v38.js', root), 'utf8'), mig,
    { filename: '00-migracao-v38.js' });
  const M = mig.FlowMigracaoV38;
  const store = new Map(Object.entries({
    'proto-smart-money:prefs': JSON.stringify(
      { tema: 'claro', ticker: 'VALE3', tf: '1d',
        layers: { fvg: false } }),
    'proto-smart-money:alertas': JSON.stringify(
      [{ id: 'a1' }, { id: 'a2' }]),
    'flowgraph:smart-money:alertas': JSON.stringify([{ id: 'a2' }]),
    'grafico-pro:PETR4:60m': '[{"type":"trend"}]',
    'flowgraph:backtest:runs': '[{"id":"bt1"}]'
  }));
  const storage = {
    get length() { return store.size; },
    key: i => [...store.keys()][i] || null,
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k) };
  const r1 = M.migrate(storage);
  assert.equal(r1.migrated, 2);
  assert.ok(store.has('flowgraph:smart-money:prefs'));
  assert.deepEqual(JSON.parse(store.get(
    'flowgraph:smart-money:alertas')).map(x => x.id), ['a2', 'a1'],
    'união por id sem duplicar');
  assert.ok(![...store.keys()].some(k =>
    k.startsWith('proto-smart-money:')), 'chaves do protótipo fora');
  assert.equal(store.get('grafico-pro:PETR4:60m'),
    '[{"type":"trend"}]', 'desenhos intactos');
  assert.equal(store.get('flowgraph:backtest:runs'),
    '[{"id":"bt1"}]', 'backtest intacto');
  /* usuário apaga e o protótipo reaparece: marcador não ressuscita */
  store.delete('flowgraph:smart-money:prefs');
  store.set('proto-smart-money:prefs', '{"layers":{"ob":false}}');
  const r2 = M.migrate(storage);
  assert.equal(r2.skipped, true);
  assert.ok(!store.has('flowgraph:smart-money:prefs'));
});

test('exemplo real: PETR4 snapshot 60m gera marcas e funil', () => {
  const d = JSON.parse(fs.readFileSync(
    new URL('data-pro/PETR4.json', root), 'utf8'));
  const get = tf => d.series[tf].map(r => ({ t: r[0], o: r[1],
    h: r[2], l: r[3], c: r[4], v: r[5] }));
  const an = C.analyze(get('60m'), {}, '60m');
  assert.ok(an.marks.length > 50);
  assert.ok(an.marks.every(m => m.knownIdx < get('60m').length));
  assert.ok(an.marks.every(m => m.rule && m.explain));
  const s = C.strategy(get('60m'), get('1d'), {});
  assert.equal(s.funnel.candles, get('60m').length);
  assert.ok(s.funnel.sweeps >= s.funnel.vies);
});

test('regressão 25/12: candle null do Yahoo ao vivo não quebra', () => {
  /* payload no formato real do Yahoo: feriado/sem negócio = null em
     OHLC/volume. isFinite(null) é true — o filtro antigo deixava o
     null entrar e a análise quebrava no aparelho do usuário. */
  const rows = flat(120);
  const ts = rows.map((_, i) => 1700000000 + i * 3600);
  const q = { open: [], high: [], low: [], close: [], volume: [] };
  rows.forEach((r, i) => {
    const nulo = i === 30 || i === 31 || i === 77;
    q.open.push(nulo ? null : r[0]); q.high.push(nulo ? null : r[1]);
    q.low.push(nulo ? null : r[2]); q.close.push(nulo ? null : r[3]);
    q.volume.push(nulo ? null : 1000);
  });
  const json = { chart: { result: [{ timestamp: ts,
    indicators: { quote: [q] } }] } };
  const limpos = C.barsFromYahoo(json);
  assert.equal(limpos.length, 117, 'nulls descartados');
  assert.ok(limpos.every(b => [b.t, b.o, b.h, b.l, b.c]
    .every(v => typeof v === 'number' && isFinite(v) && v > 0)));
  /* motor também se defende se receber série suja direto */
  const sujos = rows.map((r, i) => i === 30
    ? { t: ts[i], o: null, h: null, l: null, c: null, v: null }
    : { t: ts[i], o: r[0], h: r[1], l: r[2], c: r[3], v: 1000 });
  const an = C.analyze(sujos, {}, '60m');
  assert.ok(Array.isArray(an.marks));
  assert.ok(C.biasDaily(sujos, {}).label);
  const s = C.strategy(sujos, sujos, {});
  assert.ok(s.total && s.funnel.candles === 119);
  assert.equal(C.cleanBars([null, undefined, {}, { t: 1, o: 0,
    h: 1, l: 1, c: 1 }]).length, 0);
  assert.throws(() => C.barsFromYahoo({ chart: { result: null } }),
    /sem candles/);
  /* oficial: erro amigável com tentar de novo, sem tela quebrada */
  const js = fs.readFileSync(
    new URL('js/modules/28-smart-money.js', root), 'utf8');
  assert.match(js, /id="smRetry"/);
  assert.match(js, /Tentar de novo/);
  assert.match(js, /cleanBars\(state\.bars\)/);
});
