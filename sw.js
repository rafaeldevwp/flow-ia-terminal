/* Service worker do Flow.IA Terminal (lote 2).
   - Precache essencial item a item (sem addAll frágil), com teto.
   - HTML: rede primeiro; offline cai no shell em cache (query ignorada).
   - Assets: cache primeiro + revalida; HTTP 500/erro nunca entra no cache
     e, se houver cópia boa, ela é servida.
   - Dados snapshot/Radar: stale-while-revalidate.
   - SKIP_WAITING por mensagem; update periódico é do cliente. */
var CACHE = 'flow-ia-terminal-v21';
var SHELL = [".", "index.html", "radar.html", "css/app.css", "manifest.json",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png",
  "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
  "js/vendor/indicators.js", "js/vendor/strategies.js", "js/vendor/engine.js",
  "js/vendor/radar-core.js",
  "js/modules/01-core.js", "js/modules/02-indicators.js",
  "js/modules/03-data-live.js", "js/modules/04-drawings-render.js",
  "js/modules/05-interaction.js", "js/modules/06-controls-patterns.js",
  "js/modules/07-patterns-panel.js", "js/modules/08-strategies.js",
  "js/modules/09-panels.js", "js/modules/10-investing.js",
  "js/modules/11-search-desk.js", "js/modules/12-radar-boot.js",
  "js/modules/13-warren.js", "js/modules/14-noticias.js",
  "js/modules/15-posicoes.js", "js/modules/16-appearance.js", "data-pro/index.json"];
var RUNTIME_MAX = 220; /* teto de entradas do cache */

self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    /* item a item: um 404 não derruba o precache inteiro */
    return Promise.all(SHELL.map(function (u) {
      return fetch(u, { cache: 'reload' }).then(function (r) {
        if (r.ok) return c.put(u, r);
      }).catch(function () {});
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function trimCache(cache) {
  return cache.keys().then(function (keys) {
    if (keys.length <= RUNTIME_MAX) return;
    var shellSet = {};
    SHELL.forEach(function (u) {
      shellSet[new URL(u, self.registration.scope).href] = 1; });
    var extra = keys.filter(function (r) { return !shellSet[r.url]; });
    return Promise.all(extra.slice(0, keys.length - RUNTIME_MAX)
      .map(function (r) { return cache.delete(r); }));
  }).catch(function () {});
}

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; /* proxies/Yahoo: rede */
  var isHtml = e.request.mode === 'navigate' ||
    url.pathname.endsWith('.html') || url.pathname.endsWith('/');
  e.respondWith(caches.open(CACHE).then(function (cache) {
    /* query (?ticker=, ?module=) não quebra o offline: casa sem query */
    return cache.match(e.request, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(e.request).then(function (resp) {
        if (resp.ok) {
          var copy = resp.clone();
          cache.put(e.request, copy).then(function () { trimCache(cache); })
            .catch(function () {});
          return resp;
        }
        /* HTTP 500/404: serve a cópia boa se existir, sem cachear o erro */
        return cached || resp;
      }).catch(function () {
        if (cached) return cached;
        if (isHtml) return cache.match('index.html', { ignoreSearch: true });
        return new Response('offline', { status: 504,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      });
      return isHtml ? network : (cached || network);
    });
  }));
});
