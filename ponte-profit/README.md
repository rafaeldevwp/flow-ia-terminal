# Ponte Profit Rico → FlowGraph

Dados **reais** de agressão compradora/vendedora do seu Profit, sem pagar API
e sem enviar nada para servidor externo: tudo roda no seu computador
(`127.0.0.1`).

## Como funciona

```
Profit (aberto) → Excel com fórmulas RTD → coletor.py → http://127.0.0.1:8766/agressao.json → FlowGraph
```

O coletor gera a planilha `flowgraph-rtd.xlsx` com fórmulas
`=RTD("RTDTrading.RTDServer";;"PETR4_B_0";"ULT")` e os indicadores de
agressão **98** (compra), **89** (venda), **97** (saldo) e **103**
(acumulado), lê os valores pelo Excel e serve um JSON local.

## Passo a passo (um de cada vez)

1. Instale o **Python 3** (python.org, marque *Add python.exe to PATH*) e
   tenha o **Excel** instalado.
2. Abra o **Profit Rico** e faça login normalmente.
3. No Profit: menu **Arquivo → Exportar em Tempo Real (RTD/DDE)**.
4. Aba **Ativos**: adicione os papéis (ex.: `PETR4`, `VALE3`, `UGPA3`) e
   clique em **Adicionar**.
5. Aba **Atributos**: marque último, volume, negócios e hora.
6. Aba **Indicadores** (só Profit **Pro/Ultra**): adicione
   *TR – Volume de Agressão – Compra*, *Venda*, *Saldo* e
   *TR – Acúmulo de Agressão – Saldo*.
7. Aba **Configurações**: plataforma **Microsoft Excel (RTD)** e ative
   **Ativar transferência de dados**. Clique em **OK**.
8. Dê dois cliques em **`iniciar-ponte.bat`** nesta pasta. Ele gera a
   planilha, abre o Excel com ela e sobe a ponte local.
9. Abra o protótipo de agressão do FlowGraph. Se o selo mostrar
   **“Agressão real · Profit”**, está conectado.

Para testar sem pregão: `python coletor.py --simulador`
(dados falsos, rotulados como simulador na tela).

Diagnóstico: `python coletor.py --diagnostico`

Trocar os papéis: `python coletor.py --papeis PETR4,VALE3,ITUB4`
(lembre de adicionar os mesmos papéis na janela RTD do Profit).

## Limitações honestas

- **Indicadores RTD só no Profit Pro/Ultra** e, segundo a Nelogica,
  exportados no **tempo diário**: os volumes de agressão são os acumulados
  do dia, atualizados em tempo real — não são por candle intradiário.
  O coletor também mostra o **delta desde que a ponte ligou**.
- Se o seu Profit Rico for a versão Trader (sem aba Indicadores), a ponte
  entrega preço/volume/negócios reais, mas **sem agressão** — nesse caso o
  FlowGraph volta à inferência rotulada.
- **Só um programa pode ler o RTD por vez**: feche outras planilhas RTD
  do Profit enquanto a ponte roda.
- Profit e Excel precisam ficar **abertos durante o pregão**, no mesmo
  computador em que você abre o FlowGraph.
- Nada sai do seu computador: o servidor escuta só em `127.0.0.1`.
  Se o navegador bloquear a leitura a partir do site (rede privada),
  use o botão **Importar JSON** no painel de agressão, ou abra o
  FlowGraph no mesmo navegador/computador da ponte.
