import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const js = fs.readFileSync(path.join(root, 'js/prototipo-agressao.js'), 'utf8');
const proto = fs.readFileSync(path.join(root, 'prototipo-agressao.html'), 'utf8');
const official = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const version = fs.readFileSync(path.join(root, 'version.json'), 'utf8');

function loadCore() {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  return ctx.AggressionCore;
}
const flat = (n, price = 100, vol = 1000) =>
  Array.from({ length: n }, (_, i) => ({
    t: 1767225600 + i * 3600, o: price, h: price + 0.3,
    l: price - 0.3, c: price, v: vol }));
const withEvent = ev => {
  const bars = flat(60);
  bars.push({ t: bars.at(-1).t + 3600, ...ev });
  bars.push(...flat(10).map((b, i) => ({
    ...b, t: bars.at(-1).t + (i + 1) * 3600 })));
  return bars;
};

test('Agressão: compra e venda por volume + deslocamento', () => {
  const core = loadCore();
  const buy = core.detect(withEvent(
    { o: 100, h: 103.2, l: 99.9, c: 103, v: 4000 }));
  assert.ok(buy.some(e => e.kind === 'agressao' && e.side === 'compra' &&
    e.relVol >= 3.9 && e.breakout), 'agressão compradora com rompimento');
  const sell = core.detect(withEvent(
    { o: 100, h: 100.1, l: 96.8, c: 97, v: 4000 }));
  assert.ok(sell.some(e => e.kind === 'agressao' && e.side === 'venda' &&
    e.relVol >= 3.9 && e.breakout), 'agressão vendedora com rompimento');
  /* deslocamento sem volume não é marca de grande player */
  const quiet = core.detect(withEvent(
    { o: 100, h: 103.2, l: 99.9, c: 103, v: 1100 }));
  assert.equal(quiet.length, 0, 'sem volume relativo, sem marca');
  /* sem volume na fonte, nada é inventado */
  const noVol = withEvent({ o: 100, h: 103.2, l: 99.9, c: 103, v: 0 })
    .map(b => ({ ...b, v: 0 }));
  assert.equal(core.detect(noVol).length, 0, 'sem volume, sem marca');
});

test('Agressão: absorção é o lado que absorve', () => {
  const core = loadCore();
  const buyAbs = core.detect(withEvent(
    { o: 100, h: 100.4, l: 97, c: 100.2, v: 4000 }));
  assert.ok(buyAbs.some(e => e.kind === 'absorcao' &&
    e.side === 'compra'), 'pavio inferior rejeitado = absorção compra');
  const sellAbs = core.detect(withEvent(
    { o: 100, h: 103, l: 99.6, c: 99.8, v: 4000 }));
  assert.ok(sellAbs.some(e => e.kind === 'absorcao' &&
    e.side === 'venda'), 'pavio superior rejeitado = absorção venda');
});

test('Agressão: teto por lado e sem look-ahead', () => {
  const core = loadCore();
  const bars = flat(40);
  let price = 100;
  for (let r = 0; r < 8; r++) {
    bars.push({ t: bars.at(-1).t + 3600, o: price, h: price + 3.2,
      l: price - 0.1, c: price + 3, v: 4000 });
    price += 3;
    bars.push(...flat(9, price).map((b, i) => ({
      ...b, t: bars.at(-1).t + (i + 1) * 3600 })));
  }
  const enxuta = core.compute(bars, { density: 'enxuta' });
  assert.ok(enxuta.events.filter(e => e.side === 'compra').length <= 2,
    'teto enxuto de 2 por lado');
  const completa = core.compute(bars, { density: 'completa' });
  assert.ok(completa.events.filter(e => e.side === 'compra').length <= 4,
    'teto completo de 4 por lado');
  /* detecção até um corte não muda com candles futuros */
  const cut = 90;
  const full = core.detect(bars).filter(e => e.idx < cut)
    .map(e => [e.kind, e.side, e.idx, e.price]);
  const trunc = core.detect(bars.slice(0, cut))
    .map(e => [e.kind, e.side, e.idx, e.price]);
  assert.deepEqual(trunc, full, 'sem look-ahead na detecção');
  assert.equal(core.compute(flat(20), {}).events.length, 0,
    'poucos candles: nenhuma marca inventada');
});

test('Agressão: protótipo isolado, oficial v29 intocada', () => {
  assert.match(proto, /js\/prototipo-agressao\.js/,
    'protótipo carrega a ferramenta');
  assert.match(proto, /Protótipo Agressão/, 'título do protótipo');
  assert.doesNotMatch(official, /prototipo-agressao/,
    'oficial sem referência ao protótipo');
  assert.doesNotMatch(sw, /prototipo-agressao/,
    'SW oficial sem o protótipo');
  assert.match(version, /"v29"/, 'oficial continua v29');
  assert.match(js, /#22D3EE/, 'compra em ciano elétrico');
  assert.match(js, /#FB923C/, 'venda em laranja');
  assert.doesNotMatch(js, /#22C55E|#FB7185/,
    'sem o verde/rosa da liquidez');
  assert.match(js, /aggRailBtn/, 'ferramenta no menu lateral');
  assert.match(js, /min-height:44px/, 'alvo de toque de 44px');
  assert.match(js, /Não é leitura real de agressão/,
    'legenda honesta sobre a inferência');
  assert.match(js, /tick a tick/, 'ressalva do feed negócio a negócio');
  assert.match(js, /proto-agressao/, 'preferência própria do protótipo');
});

test('Ponte Profit: protótipo consome localhost e rotula real vs inferência', () => {
  assert.match(js, /127\.0\.0\.1:8766\/agressao\.json/);
  assert.match(js, /Agressão real · Profit/);
  assert.match(js, /Importar JSON/);
  assert.match(js, /aggBridgeEntry/);
  const coletor = fs.readFileSync(
    path.join(root, 'ponte-profit/coletor.py'), 'utf8');
  assert.match(coletor, /RTDTrading\.RTDServer/);
  assert.match(coletor, /127\.0\.0\.1/);
  assert.doesNotMatch(coletor, /0\.0\.0\.0/);
});
