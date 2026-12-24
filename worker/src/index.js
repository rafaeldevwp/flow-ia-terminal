/* FlowGraph — proxy próprio (Cloudflare Worker, plano gratuito).
 *
 * NÃO é proxy aberto: só aceita GET de origens conhecidas (Pages do
 * dono + localhost) e só repassa para uma allowlist estrita de URLs
 * que o cliente já usa:
 *   - Yahoo Finance chart (query1/query2, /v8/finance/chart/<símbolo>,
 *     interval/range de conjuntos fechados, includePrePost=false)
 *   - Calendário econômico semanal (nfs.faireconomy.media, arquivo fixo)
 *   - Manchetes por empresa (news.google.com RSS, busca limitada)
 * IBGE/BCB/brapi têm CORS próprio e continuam diretos no cliente.
 *
 * Cache de borda por URL normalizada (TTL curto; dado tem delay ~15min
 * na fonte). Em falha do upstream, serve a cópia vencida se existir
 * (stale-if-error), declarando no header X-Flow-Cache: STALE.
 * Sem segredos, sem cookies, sem Authorization repassado.
 */

const ALLOWED_ORIGINS = new Set([
  'https://rafaeldevwp.github.io',
]);
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

const YAHOO_HOSTS = new Set([
  'query1.finance.yahoo.com',
  'query2.finance.yahoo.com',
]);
const YAHOO_INTERVALS = new Set(['15m', '30m', '60m', '1d']);
const YAHOO_RANGES = new Set(['5d', '1mo', '3mo', '1y', '2y', '5y']);
/* símbolo Yahoo: PETR4.SA, ^BVSP, BRL=X — nada além disso */
const YAHOO_SYMBOL = /^[A-Z0-9]{1,12}(\.SA)?$|^\^BVSP$|^BRL=X$/;

const UPSTREAM_TIMEOUT_MS = 12000;
const RATE_LIMIT_PER_MIN = 180; /* por IP, por isolate (aproximado) */
const rateBuckets = new Map();

export function _resetRateLimitForTests() { rateBuckets.clear(); }

function allowedOrigin(origin) {
  if (!origin) return null;
  if (ALLOWED_ORIGINS.has(origin) || LOCAL_ORIGIN.test(origin)) return origin;
  return null;
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonError(status, code, message, origin, extra) {
  return new Response(JSON.stringify({ error: { code, message, ...(extra || {}) } }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(origin ? corsHeaders(origin) : {}),
    },
  });
}

/* Valida e normaliza a URL interna. Retorna {url, ttl} ou null. */
export function validateInnerUrl(raw) {
  if (!raw || raw.length > 512) return null;
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;

  if (YAHOO_HOSTS.has(u.hostname)) {
    const m = u.pathname.match(/^\/v8\/finance\/chart\/([^/]+)$/);
    if (!m) return null;
    let symbol;
    try { symbol = decodeURIComponent(m[1]); } catch { return null; }
    if (!YAHOO_SYMBOL.test(symbol)) return null;
    const interval = u.searchParams.get('interval');
    const range = u.searchParams.get('range');
    const prePost = u.searchParams.get('includePrePost');
    if (!YAHOO_INTERVALS.has(interval) || !YAHOO_RANGES.has(range)) return null;
    if (prePost !== null && prePost !== 'false') return null;
    for (const k of u.searchParams.keys())
      if (!['interval', 'range', 'includePrePost'].includes(k)) return null;
    const clean = new URL('https://query1.finance.yahoo.com/v8/finance/chart/' +
      encodeURIComponent(symbol));
    clean.searchParams.set('interval', interval);
    clean.searchParams.set('range', range);
    clean.searchParams.set('includePrePost', 'false');
    return { url: clean.toString(), ttl: interval === '1d' ? 300 : 45, source: 'yahoo' };
  }

  if (u.hostname === 'news.google.com' && u.pathname === '/rss/search') {
    const q = u.searchParams.get('q') || '';
    if (!q || q.length > 80 || /[<>"']/.test(q)) return null;
    for (const k of u.searchParams.keys())
      if (!['q', 'hl', 'gl', 'ceid'].includes(k)) return null;
    const clean = new URL('https://news.google.com/rss/search');
    clean.searchParams.set('q', q);
    clean.searchParams.set('hl', 'pt-BR');
    clean.searchParams.set('gl', 'BR');
    clean.searchParams.set('ceid', 'BR:pt-419');
    return { url: clean.toString(), ttl: 1800, source: 'googlenews' };
  }

  if (u.hostname === 'nfs.faireconomy.media' &&
      u.pathname === '/ff_calendar_thisweek.json' && !u.search) {
    return { url: 'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
             ttl: 900, source: 'faireconomy' };
  }
  return null;
}

function rateLimited(request, now) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const windowStart = Math.floor(now / 60000);
  const key = ip + ':' + windowStart;
  const count = (rateBuckets.get(key) || 0) + 1;
  rateBuckets.set(key, count);
  if (rateBuckets.size > 5000) { /* poda janelas velhas */
    for (const k of rateBuckets.keys())
      if (!k.endsWith(':' + windowStart)) rateBuckets.delete(k);
  }
  return count > RATE_LIMIT_PER_MIN;
}

async function fetchUpstream(url) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), UPSTREAM_TIMEOUT_MS);
    try {
      const r = await fetch(url, {
        signal: ctl.signal,
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'FlowIA-Terminal-Proxy/1.0 (+https://rafaeldevwp.github.io/flow-ia-terminal/)',
        },
        redirect: 'manual',
      });
      if (r.status >= 300 && r.status < 400)
        return { error: 'upstream_redirect', status: 502, upstreamStatus: r.status };
      if (r.ok) return { response: r };
      /* 4xx (404 ticker inexistente, 429) não melhora com retry */
      if (r.status < 500)
        return { error: 'upstream_http', status: r.status === 404 ? 404 : 502,
                 upstreamStatus: r.status };
      lastError = { error: 'upstream_http', status: 502, upstreamStatus: r.status };
    } catch (e) {
      lastError = { error: e && e.name === 'AbortError' ? 'upstream_timeout' : 'upstream_network',
                    status: 504 };
    } finally {
      clearTimeout(timer);
    }
    if (attempt === 0) await new Promise(r => setTimeout(r, 400));
  }
  return lastError;
}

export async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  const origin = allowedOrigin(request.headers.get('Origin'));

  if (url.pathname === '/health') {
    return new Response(JSON.stringify({
      ok: true, service: 'flow-ia-proxy',
      note: 'Dados Yahoo com delay ~15 min; proxy não é tempo real.',
    }), { headers: { 'Content-Type': 'application/json; charset=utf-8',
                     'Cache-Control': 'no-store',
                     ...(origin ? corsHeaders(origin) : {}) } });
  }

  if (request.method === 'OPTIONS') {
    if (!origin) return jsonError(403, 'origin_not_allowed', 'Origem não autorizada.', null);
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== 'GET')
    return jsonError(405, 'method_not_allowed', 'Só GET.', origin);
  if (!origin)
    return jsonError(403, 'origin_not_allowed',
      'Este proxy só atende o FlowGraph.', null);
  if (url.pathname !== '/' && url.pathname !== '/proxy')
    return jsonError(404, 'not_found', 'Use /?url=<url codificada>.', origin);
  if (rateLimited(request, Date.now())) {
    const r = jsonError(429, 'rate_limited',
      'Muitas requisições; aguarde um minuto.', origin);
    r.headers.set('Retry-After', '60');
    return r;
  }

  const target = validateInnerUrl(url.searchParams.get('url'));
  if (!target)
    return jsonError(400, 'url_not_allowed',
      'URL fora da allowlist do FlowGraph.', origin);

  const cache = (typeof caches !== 'undefined' && caches.default) || null;
  const cacheKey = new Request('https://flow-ia-proxy.cache/' +
    encodeURIComponent(target.url));
  let stale = null;
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const at = Number(hit.headers.get('X-Flow-Cached-At') || 0);
        if (Date.now() - at < target.ttl * 1000) {
          const h = new Headers(hit.headers);
          for (const [k, v] of Object.entries(corsHeaders(origin))) h.set(k, v);
          h.set('X-Flow-Cache', 'HIT');
          return new Response(hit.body, { status: hit.status, headers: h });
        }
        stale = hit;
      }
    } catch { /* cache é otimização; segue sem ele */ }
  }

  const result = await fetchUpstream(target.url);
  if (!result.response) {
    if (stale) {
      const h = new Headers(stale.headers);
      for (const [k, v] of Object.entries(corsHeaders(origin))) h.set(k, v);
      h.set('X-Flow-Cache', 'STALE');
      h.set('X-Flow-Stale-Reason', result.error);
      return new Response(stale.body, { status: 200, headers: h });
    }
    return jsonError(result.status || 502, result.error,
      'A fonte de dados falhou (' + result.error + ').', origin,
      result.upstreamStatus ? { upstreamStatus: result.upstreamStatus } : null);
  }

  const body = await result.response.arrayBuffer();
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    /* s-maxage longo guarda a cópia p/ stale-if-error; o frescor real
       é controlado por X-Flow-Cached-At + TTL acima. */
    'Cache-Control': 'public, max-age=' + target.ttl + ', s-maxage=3600',
    'X-Flow-Cache': 'MISS',
    'X-Flow-Source': target.source,
    'X-Flow-Cached-At': String(Date.now()),
    ...corsHeaders(origin),
  });
  const response = new Response(body, { status: 200, headers });
  if (cache) {
    const put = cache.put(cacheKey, response.clone()).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(put); else await put;
  }
  return response;
}

export default {
  fetch(request, env, ctx) { return handleRequest(request, env, ctx); },
};
