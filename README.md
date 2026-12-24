# FlowGraph — fase 1 (esqueleto funcional)

Sistema novo de gráfico B3, modular, construído a partir da arquitetura em
`arquitetura_sistema_grafico.md`. O Gráfico Pro atual (HTML único no
Laboratório de Backtest) **continua no ar e intocado** até este estar melhor.

Dados reais do Yahoo Finance com **delay ~15 min** — nunca tempo real, nunca
simulação disfarçada de cotação. O selo de fonte/delay/erro fica sempre na tela.

> **v33 — layout por faixas de tela:** sistema largura × altura
> (celular, paisagem, tablet, notebook, desktop, ultrawide, zoom)
> promovido do protótipo UX aprovado: gráfico dominante, módulo
> proporcional recolhido por padrão abaixo de 1600px com Radar
> padrão, painéis docked/folha inferior sem cobrir 1D/1S, régua
> recolhível, legenda fora da plotagem, status único, Warren só
> desenha a pedido (Mostrar/Ocultar análise) e Radar compacto.
> Endereço, manifest e chaves de armazenamento preservados;
> `prototipo-ux.html` redireciona para cá.
>
> **v32 — Radar: aba Movimentação do dia:** maiores altas, maiores
> baixas, volume financeiro e volume relativo de todo o mercado
> listado (brapi `/api/quote/list`, 2 páginas, ~2.344 papéis),
> atualizando a cada 15 min com o Radar aberto (delay ~15 min da
> fonte, não é tempo real) + botão atualizar. Filtro padrão de
> volume financeiro do dia ≥ R$ 5 mi (ajustável 1/5/20 mi);
> anomalias (|variação| > 35%) fora, contadas na tela. Volume
> financeiro é estimado (preço × quantidade); volume relativo usa
> a média de 20d do snapshot do Radar. As abas antigas não mudaram.
>
> **v31 — Warren fundamentos e eventos:** bloco enxuto com semáforo
> (verde/amarelo/vermelho/cinza) antes do plano, sem proibir compra:
> janela de balanço estimada pela regra CVM, qualidade (lucro, ROE,
> dívida), preço esticado (P/L, Graham rotulado) e manchetes recentes;
> vermelho só para manchete grave recente. Fundamentos do snapshot
> `data-fundamentos/fundamentos.json` (CVM dados abertos FCA+ITR/DFP,
> 138/253 papéis líquidos; BDR/ETF/FII sem dados, declarado), gerado
> por `scripts/build_fundamentos.py` — rode a cada temporada de
> balanços. Manchetes do Google Notícias (RSS) sob demanda no
> aparelho, via proxy próprio (allowlist atualizada em
> `worker/src/index.js`; republicar o Worker para ativar essa rota)
> com fallback público. Código em `js/modules/22-fundamentos.js`.
>
> **v30 — agressão:** ferramenta ⚡ no menu lateral, abaixo da
> estrutura (começa desligada, padrão enxuto 1 zona/lado, bloco
> fino, etiqueta preço·saldo; compra ciano/venda laranja).
> Sem arquivo, inferência OHLCV rotulada; importando o negócio a
> negócio da B3 (Tick by tick, download manual, zip em fluxo),
> negócios/preços/quantidades/saldo por corretora são reais e o
> lado do agressor é estimado pela tick rule (leilão e diretos
> fora do saldo). `prototipo-agressao.html` redireciona para cá.
> Código em `js/modules/21-agressao.js`.
>
> **v29 — estrutura BOS/CHoCH:** ferramenta ⌁ no menu lateral, abaixo
> da liquidez (BOS discreto a favor da tendência, CHoCH destacado
> contra, verde para cima/rosa para baixo, sensibilidade
> interna/externa na legenda recolhível; só fechamento rompe, sem
> look-ahead; `prototipo-estrutura.html` redireciona para cá).
> Código em `js/modules/20-estrutura.js`.
>
> **v26 — liquidez + zoom:** ferramenta de liquidez no menu lateral
> (compra acima dos topos, venda abaixo dos fundos, padrão enxuto,
> bloco maior translúcido, cinza já varrida; `prototipo-liquidez.html`
> redireciona para cá) e zoom corrigido no motor (passo máximo
> 24px/candle, piso 2px no gesto, preço 0,4x–3,5x, roda proporcional,
> pinça no ponto médio, duplo clique/toque restaura). Código em
> `js/modules/19-liquidez.js` + `DragCore` em `01-core.js`.
>
> **v25 — casca de app oficial:** a moldura aprovada no protótipo
> (`prototipo-app.html`, que agora redireciona para cá) virou a tela
> oficial: topo em duas faixas sem repetir preço, módulo largo com
> título em uma linha, gráfico/módulo como cartões, dock de
> ferramentas, abas flutuantes no celular, Radar de Notícias com
> fontes menores e linha esmaecida dividindo os dias nas Notícias e
> no gráfico (virada do pregão nos TFs intradiários). Código em
> `css/app.css` (seção “Casca do app”) + `js/modules/18-app-shell.js`.

## Como rodar

Sem build: ES modules direto no navegador. Precisa de servidor HTTP
(módulos não carregam via `file://`):

```bash
npm run serve        # python3 -m http.server 8765
# abrir http://localhost:8765
npm test             # testes Node (node:test)
```

Publicação prevista: GitHub Pages (estático), como o sistema atual.
**Esta fase foi construída só localmente — nada foi publicado.**

## Estrutura

```
index.html                  shell (topbar, toolbar, bloco direito)
css/app.css                 tema escuro, responsivo (mobile empilha)
js/main.js                  orquestração da tela (não calcula regra)
js/modules/
  chart.js                  canvas: candles, escalas, pan/zoom/pinça,
                            crosshair, painéis inferiores, interação c/ desenhos
  data.js                   camada de dados: snapshot, cascata de proxies,
                            parse Yahoo/brapi, mescla, semanal, contador do candle
  indicators.js             EMA/SMA/Bollinger/VWAP/volume/RSI/MACD (cálculo puro)
  drawings.js               tendência/horizontal/retângulo/Fibonacci retração/medida
  patterns.js               STUB fase 2 (não detecta nada)
  strategies.js             STUB fase 3 (não avalia nada)
  radar.js                  Radar embutido (núcleo adaptado de radar-core.js)
  boleta.js                 boleta paper local (sem corretora, sem ordem real)
  state.js                  estado da tela + persistência local
data-pro/                   snapshot enxuto (ver abaixo)
data-radar/radar.json       snapshot do Radar enxuto
manifest.json, sw.js, icons/          PWA instalável (PNG 192/512/maskable + SVG), offline com último dado
tests/                      node:test — dados, indicadores/desenhos, radar/boleta
scripts/build_snapshot_enxuto.py       regera o snapshot a partir do Laboratório
```

Regra de fronteira (da arquitetura): módulos de tela falam com a camada de
dados e com o estado; nenhum busca rede por conta própria nem lê o DOM do outro.
O gráfico não busca dado — recebe candles prontos.

## O que funciona na fase 1

- **Busca de papel** no universo do índice (253 papéis, por ticker/nome/setor,
  com recentes e navegação por teclado). Papéis sem dados na fonte (5 renomeados)
  abrem com aviso honesto; papel fora do snapshot (ex.: vindo do Radar) abre
  vazio e a busca ao vivo preenche com candles reais.
- **TFs** 15m / 30m / 60m / 1D / 1S (semanal derivado do diário).
- **Candles reais** do snapshot + **atualização automática** pela mesma cascata
  do sistema atual: corrida paralela `corsproxy.link` → `allorigins` →
  `allorigins-get` (+ brapi nos 4 papéis liberados sem token), timeout 15s,
  um retry paciente, polling configurável (desligado/30s/1min/5min), pausa com
  aba oculta, mescla sem duplicar e sem pular o zoom. Falha mantém o snapshot
  e o selo mostra `SNAPSHOT` + erro real.
- **Pan/zoom/crosshair**: arrastar, roda do mouse no cursor, pinça no celular,
  duplo clique reseta, OHLCV do candle sob o cursor, linha do último preço.
- **Contador do candle** na topbar (tempo até fechar o candle do TF).
- **Indicadores configuráveis**: EMA, SMA, Bollinger, VWAP, volume, RSI, MACD —
  adicionar/remover, período(s), cor, visível; painéis inferiores automáticos;
  configuração salva no aparelho. Padrão: EMA 9/21/80 + volume + RSI.
- **Painéis inferiores expansíveis** (RSI/MACD/estocástico/ADX e afins):
  altura mínima legível com níveis rotulados sem sobreposição (RSI 30/50/70,
  MACD zero, estocástico 20/50/80...); alça grande “⠿ arraste” no topo de cada
  painel — arrastar para cima expande, para baixo reduz, duplo clique/toque
  alterna expandido/restaurado; botões −/+ por painel, ⛶ maximiza um painel
  (os outros viram cabeçalho temporário) e barra “Indicadores” com
  ⤢ Expandir/⤡ Reduzir o conjunto (o gráfico principal encolhe) e ↺ Padrão.
  Se a pilha não couber, ela rola por dentro (roda/arrasto sobre os painéis,
  botões ▲▼ e barra lateral) em vez de comprimir todos até ilegível.
  Alturas e estado expandido/maximizado persistem no aparelho; altura salva
  antiga abaixo do mínimo legível volta ao padrão.
- **Desenhos essenciais**: tendência, horizontal, retângulo, Fibonacci
  (retração 0–100%), medida (% e nº de candles). Arrastar para desenhar ou
  clique-clique; arrastar corpo e alças; excluir pelo botão ou tecla Delete;
  limpar tudo; persistência por papel+TF no aparelho.
- **Radar embutido** no bloco direito, alternando com a **boleta paper**:
  ranking por score (mesma regra do `radar-core.js`), filtro por texto/tipo/
  liquidez, clique abre o papel. Boleta paper manual: caixa fictício de
  R$ 100.000, compra/venda pelo último preço com delay, preço médio, realizado,
  posições e log — tudo local, **nenhuma ordem real**, sem short nesta fase.
- **Selo delay/fonte/erro** permanente + linha de status (último candle,
  horário da atualização, proxy usado, cobertura, data do snapshot).
- **PWA instalável no celular**: manifest standalone + ícones PNG reais
  192×192, 512×512 e maskable 512 (Chrome Android exige PNG com tamanho
  declarado; só SVG `sizes:"any"` não oferecia instalação) + apple-touch-icon
  180 para iOS; service worker v23 (código HTML/JS/CSS rede-primeiro com revalidação —
  online sempre roda a versão publicada; dados em cache com atualização
  em segundo plano; banner de nova versão e Ajustes → Forçar atualização
  limpa só o cache do app, sem apagar desenhos/posições/layouts); botão **⬇ Instalar app** na topbar usa o
  `beforeinstallprompt` quando o navegador oferece e, sem prompt, abre as
  instruções manuais (Android Chrome: menu ⋮ → Instalar app; iOS Safari:
  Compartilhar → Adicionar à Tela de Início).

## Dados enxutos (peso)

Snapshot copiado do Laboratório, aparado para caber em push único < 16 MiB:

| Item | Origem | Aqui |
|---|---|---|
| `data-pro/index.json` | 80 KB | cópia integral (universo da busca) |
| `data-pro/<papel>.json` × 248 | 25 MiB (520/520/760/780 candles) | ~12,9 MiB (últimos 260/260/390/390) |
| `data-radar/radar.json` | 1,5 MiB (2.349 linhas) | ~0,73 MiB (1.665 com métricas, campos da tela) |
| Código + testes + docs | — | ~0,1 MiB |

Todos os 248 papéis com dados estão no snapshot (não só os líquidos); a
atualização ao vivo mescla mais candles reais por cima do corte. Regerar:
`python3 scripts/build_snapshot_enxuto.py`.

## Limites honestos

- Yahoo é fonte não oficial e com delay ~15 min: pode mudar/bloquear; proxies
  públicos são instáveis (já quebraram antes). A troca planejada é o **Worker
  próprio** — basta preencher `LIVE_WORKER_URL` em `js/modules/data.js` e ele
  vira a primeira rota da cascata. Conta Cloudflare é decisão/criação do dono.
- Estado (desenhos, indicadores, paper, preferências) vive **neste aparelho**
  (localStorage). Sincronização entre aparelhos é fase 5, opcional.
- Boleta é paper manual: sem corretora, sem ordem real, sem short, sem custos.
- Padrões e estratégias **não rodam** aqui ainda (stubs declarados na tela).

## Fases seguintes (arquitetura)

| Fase | Entrega | Estado |
|---|---|---|
| 1. Esqueleto | shell + gráfico + dados + indicadores/desenhos básicos + Radar/boleta | **esta entrega, local** |
| 2. Estudo | padrões com projeção, Fibonacci completo, desenhos avançados (texto, desfazer) | pendente |
| 3. Operação paper | estratégias (coloração/execução armada), motor compartilhado | pendente |
| 4. Troca | novo vira endereço principal; antigo como reserva | pendente |
| 5. Evolução | Worker próprio, sincronização, tempo real/ponte Profit, alertas | decisão do dono |

Critério da fase 1 (arquitetura): abrir papel, trocar TF e atualizar sozinho
com delay, estável. Publicação no GitHub é passo separado, fora desta entrega.


## Paridade com o protótipo (v0.2.0)

O código do protótipo `prototipo-grafico-pro.html` foi portado sem reescrita de comportamento para módulos em `js/modules/` (12 arquivos por seção) + `js/vendor/` (indicadores, estratégias, motor e núcleo do Radar), CSS em `css/app.css` e Radar em tela cheia em `radar.html`. Funcionalidades: busca/lista de líquidos por setor, TFs 15m/30m/60m/1D/1S, tipos de gráfico, atualização automática com delay ~15min, contador do candle, barra esquerda agrupada, mãozinha/drag-and-drop, delete de qualquer elemento, indicadores configuráveis com cores, painéis inferiores redimensionáveis/reordenáveis, desenhos completos, Fibonacci (todas as variantes), padrões identificados com projeção, estratégias com coloração/execução paper (incl. Flow.IA), Radar no bloco direito via +Adicionar, boleta paper, layouts, comparação, replay, snapshot PNG e escala log/invertida.
- Tooltip nas barras de volume (mouse/toque): quantidade negociada, volume financeiro **estimado** (quantidade × preço típico do candle) e quantidade de negócios — a fonte Yahoo não traz nº de negócios, então a tela mostra “indisponível na fonte” em vez de inventar.

## Importação sob demanda (Radar/universo)

Clicar num papel do Radar fora do snapshot (ou digitar o ticker na busca)
importa candles reais do Yahoo (delay ~15 min) em todos os tempos
gráficos, com cache local no aparelho. Fracionário usa série própria no
intradiário e o papel-base no diário; renomeados resolvem para o código
novo com aviso na tela (ex.: ELET3 → AXIA3). Papel sem histórico
intradiário abre com fallback diário declarado. Falha de rede mostra o
erro e botão **Tentar novamente** — nenhum dado é inventado.

## Warren IA (assistente analista)

Botão **✨ Warren IA** ao lado de Estratégias (também no menu
**+ Adicionar** e na aba **Warren** do celular): assistente próprio do
FlowGraph, em formato de chat, que analisa o papel/TF atuais a
partir dos candles reais já carregados (Yahoo, delay ~15 min), do padrão
detectado pelo motor da casa e das estratégias ativas/armadas. Entrega
resumo executivo com viés e confiança qualitativa (concordância das
evidências, nunca probabilidade inventada), tendência/estrutura
(EMAs 8/21/80 e VWAP), momentum (RSI/MACD/ADX), volume/fluxo
(relativo, OBV, MFI e score Flow.IA), suporte/resistência de pivôs com
distância %, padrão com gatilho/invalidação/alvo geométrico, cenários
condicionados, plano geométrico de estudo/paper com stop/alvo/R e
riscos. Perguntas rápidas e campo livre respondem por intenção com o
contexto real; fundamento, notícia, valuation e preço-alvo de analista
**não** estão conectados e o assistente declara isso em vez de
inventar. Comparação multi-TF (15m/30m/60m/1D/1S) usa os candles
carregados/importáveis e declara TF indisponível. Ao analisar (abrir o Warren, atualizar, perguntar "Analise este
gráfico"/"Monte um plano paper" ou trocar papel/TF com ele ativo), ele
**desenha só o mais relevante no gráfico** (densidade simples, padrão):
candidatos — padrão, suporte/resistência, tendência/canal, Fibonacci
e plano — são pontuados por força, proximidade do preço, recência e
confluência, e só os vencedores entram, com teto de 9 objetos e 6
etiquetas curtas. Nível que coincide com entrada/stop/alvo é fundido
numa etiqueta só ("Entrada = resistência"); Fibonacci só aparece
fundido quando um nível dele tem confluência real; tendência só se
for dominante; padrão só se forte. O painel explica em uma linha por
que aqueles desenhos foram escolhidos, e o resto da análise continua
no texto. A densidade **Completa** mostra tudo: zonas/linhas de
suporte e resistência, canal, Fibonacci retração/extensão, padrão
com projeção e falha, alvo 1 (1R), zonas risco/recompensa,
invalidação e cenário alternativo — preços idênticos aos citados no
texto. Viés neutro não força entrada: no simples desenha só os
gatilhos condicionais de rompimento (e padrão/tendência se mandarem
na leitura). Os desenhos
são objetos reais agrupados como "Warren IA" (papel+TF+horário da
análise): selecionáveis, arrastáveis pelas alças, com etiqueta
anti-colisão arrastável, deletáveis um a um e com desfazer. Botões no
painel: **Desenhar no gráfico** (reaplica), **Ocultar/mostrar**,
**Limpar desenhos do Warren** (nunca apaga desenho manual),
**Fixar como meus desenhos** (reanálise não substitui) e densidade
simples/completa. Grupo persiste por papel+TF no aparelho; voltar ao
TF restaura o grupo salvo do mesmo contexto ou recalcula se o candle
mudou. Ações no painel: atualizar análise, copiar resumo e aplicar
indicadores sugeridos.
Conversa persiste por papel no aparelho (localStorage) e pode ser
limpa. Sem ordem real.

## Radar de Notícias — Calendário Econômico

Módulo do bloco direito igual ao Radar (botão **📰 Notícias**, menu
**+ Adicionar**, aba **Notícias** no celular, tela cheia opcional):
agenda econômica do **Brasil** (API oficial do calendário do IBGE +
feeds ICS oficiais do BCB: Copom, Focus, IBC-Br, estatísticas) e do
**mundo** (feed semanal público do ForexFactory, com impacto esperado,
previsão/consenso e anterior — esse feed não traz o resultado/actual,
e a tela declara quando o campo não vem da fonte). Filtros Hoje /
Amanhã / Semana / Todos, Brasil / Mundo, impacto e busca; contagem
regressiva, selos agora/divulgado, resumo com próximo alto impacto e
maior movimento do dia, detalhe por evento com explicação genérica do
indicador e alertas visuais/sonoros opcionais de alto impacto.

**Impacto percentual depois de cada agenda**: variação observada do
Ibovespa (^BVSP, candles 15m Yahoo, delay ~15 min) em **+15 min,
+60 min e no fechamento do pregão**, comparando com o último candle de
15m fechado antes da divulgação. Evento fora do pregão usa a abertura
seguinte (gap vs fechamento anterior), +60 min do pregão e o
fechamento seguinte, declarado na tela. Janela incompleta mostra
"janela em andamento" e evento futuro "aguardando divulgação" — nenhum
número é inventado. É **movimento observado**, não prova causal
isolada. Dólar (BRL=X) aparece como contexto secundário no detalhe.

Snapshot inicial em `data-noticias/noticias.json`, gerado por
`scripts/build_noticias.py` (rodar de novo para atualizar a base);
no cliente, IBGE/BCB atualizam direto das fontes oficiais, o feed
global e os candles via cascata de proxies já usada pelo gráfico,
com cache local, botão atualizar e erro com tentar novamente.

## Posições manuais

Módulo **💼 Posições** no bloco direito (menu **+ Adicionar**, aba
**Posições** no celular e resumo na boleta):
cadastro manual de uma compra/venda já feita — ativo com autocomplete,
Comprado/Vendido, quantidade, preço médio, data/hora opcional, stop,
alvo e custos opcionais. Lista aberta/encerrada persistente **só neste
aparelho** (`localStorage`); nenhuma posição pessoal entra no código ou
no repositório público e nenhuma ordem é enviada.

Cada posição aberta mostra preço atual, total investido/atual,
resultado aberto em R$ e %, variação do ativo no dia, resultado do dia
da posição, distância até stop/alvo e resultado se bater cada nível,
última atualização e fonte. Resumo da carteira soma investido, valor
atual, resultado aberto e realizado. Encerrar registra preço/data de
saída e resultado realizado; dá para editar, excluir e reabrir.

Preços vêm da mesma cascata Yahoo do gráfico (15m + diário para o
fechamento anterior), com **delay ~15 min** declarado, polling de
1 min, botão atualizar, importação sob demanda fora do snapshot e
erro por ativo mantendo o último preço com horário. No gráfico do
ativo, linha do preço médio com etiqueta estilo Profit
(“Comprado 300 · +R$ 75,00 (+0,78%)”), stop e alvo com etiquetas
anti-colisão arrastáveis e botão para ocultar/mostrar as linhas — sem
apagar desenhos manuais nem do Warren IA.

## Proxy próprio de dados (Cloudflare Worker)

Em `worker/` fica o proxy próprio gratuito que substitui os proxies
públicos instáveis: allowlist estrita de origem (este Pages + localhost)
e de URL (Yahoo chart + calendário econômico), cache de borda com TTL
curto e stale-if-error, timeout/retry controlados, limite por IP e
erros em JSON — sem segredos e sem virar proxy aberto. Detalhes e
deploy em `worker/README.md`. Worker implantado em
`https://flow-ia-dados.rafadibike.workers.dev` e configurado em
`LIVE_WORKER_URL` (`js/modules/03-data-live.js`) como rota primária
(gráfico, Posições, Warren via gráfico e Notícias); os
proxies públicos viram só fallback. O delay ~15 min da fonte Yahoo
continua o mesmo e declarado na tela.
