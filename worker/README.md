# Proxy próprio do Flow.IA Terminal (Cloudflare Worker)

Sai dos proxies públicos instáveis (`corsproxy.link`, `allorigins`) para um
Worker gratuito na conta do dono, com cache de borda. **Não tira o delay**:
a fonte continua Yahoo Finance com delay ~15 min, declarado na tela.

## O que ele aceita (não é proxy aberto)

- Só `GET`, só de `https://rafaeldevwp.github.io` (e `localhost` p/ teste).
- Só duas famílias de URL, as que o cliente já usa:
  - `query1/query2.finance.yahoo.com/v8/finance/chart/<símbolo>` com
    `interval` ∈ {15m, 30m, 60m, 1d}, `range` ∈ {5d, 1mo, 3mo, 1y, 2y, 5y}
    e `includePrePost=false`;
  - `nfs.faireconomy.media/ff_calendar_thisweek.json` (calendário econômico).
- IBGE, BCB e brapi têm CORS próprio e continuam diretos no cliente.
- Cache por URL: 45 s intradiário, 5 min diário, 15 min calendário.
  Se a fonte cair, serve a última cópia (`X-Flow-Cache: STALE`).
- Timeout de 12 s, um retry em erro 5xx/rede, limite de 180 req/min por IP,
  erros em JSON (`{error:{code,message}}`), nenhum segredo no código.

Uso: `GET https://<worker>/?url=<url interna codificada>` e
`GET https://<worker>/health`.

## Deploy (um passo, conta gratuita)

Opção A — pelo Muse: conectar a conta Cloudflare no link seguro que o
Muse apresenta e dizer “pronto”; o deploy e a ligação no cliente são
feitos em seguida, sem senha no chat.

Opção B — manual, nesta pasta:

```bash
npx wrangler login
npx wrangler deploy
```

A saída mostra a URL pública (ex.: `https://flow-ia-proxy.<conta>.workers.dev`).

## Ligar no cliente

Preencher `LIVE_WORKER_URL` em `js/modules/03-data-live.js` com a URL do
Worker (sem barra final). Ele vira a **rota primária** do gráfico, das
Posições, do Warren (via gráfico) e do Radar de Notícias; os proxies
públicos ficam só como fallback, e o selo de status mostra `via worker`.
Publicar no GitHub Pages com bump de cache no `sw.js`.
