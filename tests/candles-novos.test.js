import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const js = fs.readFileSync(path.join(root, 'js/modules/03-data-live.js'), 'utf8');

function load(fetchStub) {
  const ctx = {
    console, setTimeout, clearTimeout, AbortController, Promise, Map, Set,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { hidden: false, querySelectorAll: () => [] },
    state: { live: { proxy: '' }, liveCache: {}, bars: [], ticker: 'PETR4', tf: '60m' },
    VolumeTooltip: { tradesOf: () => null },
    fetch: fetchStub,
  };
  vm.createContext(ctx);
  vm.runInContext(js + ';globalThis.__api={fetchYahooViaProxies,mergeBars,' +
    'abortLive:()=>{if(liveAbort)liveAbort.abort();}};', ctx);
  return ctx.__api;
}

test('cancelar a busca encerra também as rotas escalonadas (não trava o TF)', async () => {
  /* rota primária pendurada: as demais ainda esperam o escalonamento.
     Antes, o abort limpava os timers e essas promessas nunca
     resolviam — inFlight ficava travado e o TF parava de atualizar. */
  const api = load((url, opts) => new Promise((_, reject) => {
    opts.signal.addEventListener('abort', () => {
      const e = new Error('aborted'); e.name = 'AbortError'; reject(e);
    });
  }));
  const p = api.fetchYahooViaProxies('PETR4', '60m', 1, {});
  await new Promise(r => setTimeout(r, 100));
  api.abortLive();
  const outcome = await Promise.race([
    p.then(() => 'resolveu', () => 'rejeitou'),
    new Promise(r => setTimeout(() => r('pendurada'), 1500)),
  ]);
  assert.equal(outcome, 'rejeitou');
});

test('mescla traz candle novo e atualiza o parcial sem duplicar', () => {
  const api = load(() => Promise.reject(new Error('sem rede')));
  const bar = (t, c) => ({ t, o: c, h: c, l: c, c, v: 1 });
  const r = api.mergeBars([bar(1, 10), bar(2, 11)], [bar(2, 11.5), bar(3, 12)], 2);
  assert.equal(r.bars.length, 3);
  assert.equal(r.bars[1].c, 11.5);
  assert.equal(r.bars[2].c, 12);
  assert.equal(r.viewEnd, 3);
});

test('correções de atualização presentes no módulo', () => {
  assert.match(js, /pendingRejects/);            // abort encerra rotas escalonadas
  assert.match(js, /refreshOtherTfs/);           // TFs fora da tela atualizam
  assert.match(js, /watchdog/);                  // busca pendurada não mata o polling
  assert.match(js, /state\.bars\.length\)throw e/); // fallback diário só sem candles
});
