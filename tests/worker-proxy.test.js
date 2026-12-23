import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRequest, validateInnerUrl, _resetRateLimitForTests }
  from '../worker/src/index.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = 'https://rafaeldevwp.github.io';
const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/PETR4.SA' +
  '?interval=60m&range=3mo&includePrePost=false';

function req(inner, origin = PAGES, method = 'GET') {
  return new Request('https://flow-ia-proxy.example.workers.dev/?url=' +
    encodeURIComponent(inner),
    { method, headers: origin ? { Origin: origin } : {} });
}

beforeEach(() => { _resetRateLimitForTests(); delete globalThis.caches; });

test('worker: allowlist aceita Yahoo chart e calendário, rejeita o resto', () => {
  assert.equal(validateInnerUrl(YAHOO).source, 'yahoo');
  assert.equal(validateInnerUrl(YAHOO).ttl, 45);
  assert.match(validateInnerUrl(
    'https://query2.finance.yahoo.com/v8/finance/chart/%5EBVSP?interval=15m&range=1mo').url,
    /%5EBVSP/);
  assert.equal(validateInnerUrl(
    'https://query1.finance.yahoo.com/v8/finance/chart/BRL%3DX?interval=15m&range=1mo').source,
    'yahoo');
  assert.equal(validateInnerUrl(
    'https://nfs.faireconomy.media/ff_calendar_thisweek.json').ttl, 900);
  for (const bad of [
    'https://evil.example.com/v8/finance/chart/PETR4.SA?interval=60m&range=3mo',
    'https://query1.finance.yahoo.com/v10/finance/quoteSummary/PETR4.SA',
    'https://query1.finance.yahoo.com/v8/finance/chart/PETR4.SA?interval=1m&range=3mo',
    'https://query1.finance.yahoo.com/v8/finance/chart/PETR4.SA?interval=60m&range=10y',
    'https://query1.finance.yahoo.com/v8/finance/chart/PETR4.SA?interval=60m&range=3mo&crumb=x',
    'https://query1.finance.yahoo.com/v8/finance/chart/..%2F..%2Fetc?interval=60m&range=3mo',
    'http://query1.finance.yahoo.com/v8/finance/chart/PETR4.SA?interval=60m&range=3mo',
    'https://nfs.faireconomy.media/outro.json',
    'https://user:pass@query1.finance.yahoo.com/v8/finance/chart/PETR4.SA?interval=60m&range=3mo',
    '', null,
  ]) assert.equal(validateInnerUrl(bad), null, String(bad));
});

test('worker: origem fora da lista e método errado são recusados', async () => {
  globalThis.fetch = async () => { throw new Error('não devia buscar'); };
  let r = await handleRequest(req(YAHOO, 'https://evil.example.com'), {}, null);
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error.code, 'origin_not_allowed');
  r = await handleRequest(req(YAHOO, null), {}, null);
  assert.equal(r.status, 403, 'sem Origin não vira proxy aberto');
  r = await handleRequest(req(YAHOO, PAGES, 'POST'), {}, null);
  assert.equal(r.status, 405);
  r = await handleRequest(req('https://example.com/x'), {}, null);
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error.code, 'url_not_allowed');
});

test('worker: repassa JSON com CORS da origem e headers de cache', async () => {
  let seenUrl = null, seenHeaders = null;
  globalThis.fetch = async (url, opts) => {
    seenUrl = url; seenHeaders = opts.headers;
    return new Response(JSON.stringify({ chart: { result: [1] } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const r = await handleRequest(req(YAHOO), {}, null);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), PAGES);
  assert.equal(r.headers.get('X-Flow-Cache'), 'MISS');
  assert.equal(r.headers.get('X-Flow-Source'), 'yahoo');
  assert.deepEqual(await r.json(), { chart: { result: [1] } });
  assert.match(seenUrl, /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/PETR4\.SA/);
  assert.ok(!('Authorization' in seenHeaders) && !('Cookie' in seenHeaders),
    'nenhum segredo repassado');
});

test('worker: cache de borda serve HIT e STALE quando a fonte cai', async () => {
  const store = new Map();
  globalThis.caches = { default: {
    async match(k) { const v = store.get(k.url); return v ? v.clone() : undefined; },
    async put(k, v) { store.set(k.url, v.clone()); },
  } };
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ ok: calls }), { status: 200 });
  };
  let r = await handleRequest(req(YAHOO), {}, null);
  assert.equal(r.headers.get('X-Flow-Cache'), 'MISS');
  r = await handleRequest(req(YAHOO), {}, null);
  assert.equal(r.headers.get('X-Flow-Cache'), 'HIT');
  assert.equal(calls, 1, 'segunda chamada não bate na fonte');
  /* envelhece a cópia e derruba a fonte: serve STALE declarado */
  const [key, stored] = [...store.entries()][0];
  const h = new Headers(stored.headers);
  h.set('X-Flow-Cached-At', String(Date.now() - 10 * 60000));
  store.set(key, new Response(await stored.text(), { headers: h }));
  globalThis.fetch = async () => { throw new Error('rede caiu'); };
  r = await handleRequest(req(YAHOO), {}, null);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('X-Flow-Cache'), 'STALE');
});

test('worker: erro da fonte vira JSON claro; 404 não tem retry', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('x', { status: 404 }); };
  let r = await handleRequest(req(YAHOO), {}, null);
  assert.equal(r.status, 404);
  assert.equal((await r.json()).error.upstreamStatus, 404);
  assert.equal(calls, 1);
  calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('x', { status: 503 }); };
  r = await handleRequest(req(YAHOO), {}, null);
  assert.equal(r.status, 502);
  assert.equal(calls, 2, '5xx tem um retry controlado');
});

test('worker: health público e preflight só p/ origem permitida', async () => {
  let r = await handleRequest(
    new Request('https://w.example/health'), {}, null);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ok, true);
  r = await handleRequest(req(YAHOO, PAGES, 'OPTIONS'), {}, null);
  assert.equal(r.status, 204);
  r = await handleRequest(req(YAHOO, 'https://evil.example.com', 'OPTIONS'), {}, null);
  assert.equal(r.status, 403);
});

test('cliente: Worker é a rota primária e fallback público continua', () => {
  const live = fs.readFileSync(path.join(root, 'js/modules/03-data-live.js'), 'utf8');
  const m = live.match(/\/\*IMPORT-CORE-START\*\/([\s\S]*?)\/\*IMPORT-CORE-END\*\//);
  const api = new Function(m[1] + ';return {liveRoutes,liveProxyUrls};')();
  const W = 'https://flow-ia-proxy.conta.workers.dev';
  const routes = api.liveRoutes('PETR4', '60m', W, 'PETR4', false);
  assert.equal(routes[0].name, 'worker', 'worker primeiro');
  assert.ok(routes[0].url.startsWith(W + '/?url='));
  assert.ok(routes.some(r => r.name === 'corsproxy.link'), 'fallback mantido');
  assert.ok(routes.some(r => r.name === 'brapi'), 'brapi mantida');
  const news = api.liveProxyUrls(
    'https://nfs.faireconomy.media/ff_calendar_thisweek.json', W);
  assert.equal(news[0].name, 'worker', 'notícias também usam o worker primeiro');
  /* a ordenação por último sucesso não pode rebaixar o worker */
  assert.ok(live.includes("routes.sort((a,b)=>(a.name!=='worker')-(b.name!=='worker')"),
    'worker nunca sai da frente');
  const noticias = fs.readFileSync(path.join(root, 'js/modules/14-noticias.js'), 'utf8');
  assert.ok(noticias.includes("route.name==='worker'"),
    'notícias tentam o worker antes de correr os públicos');
});
