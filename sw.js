/* Service worker do Flow.IA Terminal.
   HTML: rede primeiro (versão nova entra na hora), cache só offline.
   Shell/módulos: cache primeiro, atualizando em segundo plano.
   Dados (snapshot/Radar): stale-while-revalidate — abre instantâneo e
   offline com o último dado; a tela declara snapshot/delay/erro. */
var CACHE = 'flow-ia-terminal-v13';
var SHELL = [".", "index.html", "radar.html", "css/app.css", "manifest.json", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png", "js/vendor/indicators.js", "js/vendor/strategies.js", "js/vendor/engine.js", "js/vendor/radar-core.js", "js/modules/01-core.js", "js/modules/02-indicators.js", "js/modules/03-data-live.js", "js/modules/04-drawings-render.js", "js/modules/05-interaction.js", "js/modules/06-controls-patterns.js", "js/modules/07-patterns-panel.js", "js/modules/08-strategies.js", "js/modules/09-panels.js", "js/modules/10-investing.js", "js/modules/11-search-desk.js", "js/modules/12-radar-boot.js", "js/modules/13-warren.js", "js/modules/14-noticias.js", "js/modules/15-posicoes.js", "data-pro/index.json", "data-radar/radar.json", "data-noticias/noticias.json"];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); })
    .then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; /* proxies/Yahoo: rede direta */
  var isHtml = e.request.mode === 'navigate' ||
    url.pathname.endsWith('.html') || url.pathname.endsWith('/');
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(e.request).then(function (cached) {
      var network = fetch(e.request).then(function (resp) {
        if (resp.ok) cache.put(e.request, resp.clone());
        return resp;
      }).catch(function () { return cached; });
      return isHtml ? network.then(function (r) { return r || cached; })
                    : (cached || network);
    });
  }));
});
