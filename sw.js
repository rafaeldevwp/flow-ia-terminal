/* Service worker do FlowGraph (v26 — anti-cache-preso).
   Causa do "parece que tem cache": HTML vinha da rede, mas JS/CSS
   eram cache-first (stale-while-revalidate) — a versão nova só
   entrava no carregamento seguinte, misturando HTML novo com
   código velho. Agora:
   - Código (HTML/JS/CSS/manifest): REDE PRIMEIRO com revalidação
     (cache:'no-cache'); cache só é reserva offline. Online, o app
     sempre roda o código publicado.
   - version.json: só rede, nunca cache (detecção de versão nova).
   - Dados snapshot/Radar/Notícias: stale-while-revalidate.
   - Ícones: cache primeiro + revalida.
   - Install precacheia item a item e NÃO força skipWaiting: quem
     decide é o cliente (banner "Nova versão — Atualizar" ou o
     cliente antigo, que já manda SKIP_WAITING ao detectar).
   - Activate apaga caches antigos e assume os clientes. */
var APP_VERSION = 'v47';
var CACHE = 'flow-ia-terminal-v47';
var SHELL = [".", "index.html", "radar.html", "css/app.css", "css/selects.css", "css/paper-grafico.css", "manifest.json",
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
  "js/modules/15-posicoes.js", "js/modules/16-appearance.js",
  "js/modules/17-update.js", "js/modules/18-app-shell.js",
  "js/modules/19-liquidez.js", "js/modules/20-estrutura.js",
  "js/modules/21-agressao.js",
  "js/modules/22-fundamentos.js",
  "js/modules/00-migracao-v34.js",
  "js/modules/00-migracao-v35.js",
  "js/modules/00-migracao-v38.js",
  "js/modules/00-migracao-v39.js",
  "js/modules/00-migracao-v42.js",
  "js/modules/23-layout-faixas.js",
  "js/modules/24-workspace.js",
  "js/modules/25-profit-p0.js",
  "js/modules/26-backtest.js",
  "js/modules/27-selects.js",
  "js/modules/28-smart-money.js",
  "js/modules/29-paper-macd.js",
  "js/modules/30-replay-sinais.js",
  "js/modules/31-warren-chat.js",
  "js/modules/32-paper-universo.js",
  "js/modules/33-paper-grafico.js",
  "js/modules/34-paper-alarme.js",
  "data-pro/index.json"];
var RUNTIME_MAX = 220;

self.addEventListener('message', function (e) {
  if (!e.data) return;
  if (e.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (e.data.type === 'GET_VERSION' && e.ports && e.ports[0])
    e.ports[0].postMessage({ type: 'VERSION', version: APP_VERSION });
});

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) {
      return fetch(u, { cache: 'reload' }).then(function (r) {
        if (r.ok) return c.put(u, r);
      }).catch(function () {});
    }));
  }));
  /* sem skipWaiting automático: ver cabeçalho */
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); })
    .then(function () { return self.clients.matchAll({ type: 'window' }); })
    .then(function (cs) {
      cs.forEach(function (c) {
        c.postMessage({ type: 'SW_ACTIVATED', version: APP_VERSION }); });
    }));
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

function isCode(url, request) {
  return request.mode === 'navigate' ||
    url.pathname.endsWith('/') || url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') || url.pathname.endsWith('.css') ||
    url.pathname.endsWith('manifest.json');
}
function isData(url) {
  return /\/(data-pro|data-radar|data-noticias|data-fundamentos)\//.test(url.pathname);
}

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; /* proxies/Yahoo: rede */
  /* detecção de versão: rede pura, sem cache em nenhum sentido */
  if (url.pathname.endsWith('/version.json') ||
      url.pathname.endsWith('version.json')) {
    e.respondWith(fetch(e.request, { cache: 'no-store' }));
    return;
  }
  var code = isCode(url, e.request);
  var isHtml = e.request.mode === 'navigate' ||
    url.pathname.endsWith('.html') || url.pathname.endsWith('/');
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).then(function (cached) {
      /* código revalida sempre (no-cache); dado/ícone também revalida
         em segundo plano, mas serve a cópia na hora */
      var network = fetch(e.request, { cache: 'no-cache' }).then(function (resp) {
        if (resp.ok) {
          var copy = resp.clone();
          cache.put(e.request, copy).then(function () { trimCache(cache); })
            .catch(function () {});
          return resp;
        }
        return cached || resp; /* erro HTTP nunca entra no cache */
      }).catch(function () {
        if (cached) return cached;
        if (isHtml) return cache.match('index.html', { ignoreSearch: true });
        return new Response('offline', { status: 504,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      });
      /* CÓDIGO: rede primeiro (online = versão publicada, sem atraso
         de um carregamento). DADO/ÍCONE: cópia primeiro + revalida. */
      return code ? network : (cached || network);
    });
  }));
});
