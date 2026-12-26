/* Warren Chat — protótipo. Conversa sobre dados estruturados já
   calculados no aparelho: motor LOCAL determinístico, sem LLM, sem
   tokens, sem chave de API. Cada resposta nasce de números do
   WarrenCore (candles reais Yahoo, delay ~15 min), do snapshot CVM,
   dos desenhos/posições/backtests salvos neste aparelho e do resumo
   do Paper MACD. Pergunta sem dado responde "não tenho esse dado" e
   sugere pergunta válida — nunca inventa. Warren é leitura/contexto:
   reprovado como estratégia e como filtro nos backtests de 25/12. */
const WarrenChatCore = (() => {
  'use strict';
  const fin = v => v != null && typeof v === 'number' && isFinite(v);
  const f2 = v => fin(v) ? v.toLocaleString('pt-BR',
    { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
  const f1 = v => fin(v) ? v.toLocaleString('pt-BR',
    { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
  const f0 = v => fin(v) ? Math.round(v).toLocaleString('pt-BR') : '—';
  const pct = v => fin(v) ? (v >= 0 ? '+' : '') + f2(v) + '%' : '—';
  const brl = v => fin(v) ? (v < 0 ? '−R$ ' : 'R$ ') + f2(Math.abs(v)) : '—';
  const norm = s => String(s || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const SUGGESTIONS = [
    'Por que esse viés?', 'Onde estão suporte e resistência?',
    'Qual o padrão e a invalidação?', 'Monte o plano paper',
    'Compare os tempos gráficos', 'Fundamentos e eventos?',
    'Explica meu desenho', 'Como está minha posição?',
    'E o último backtest salvo?', 'Como está o paper MACD?',
    'O que mudou na semana?', 'Vale comprar agora?'];

  function extractTickers(q) {
    const found = String(q || '').toUpperCase()
      .match(/\b[A-Z]{4}\d{1,2}\b/g) || [];
    return [...new Set(found)];
  }

  function intentOf(q, ctx) {
    const s = norm(q);
    const tickers = extractTickers(q);
    const cur = ctx && ctx.ticker;
    if (/(compar|versus| vs |contra| ou )/.test(s) &&
        tickers.some(t => t !== cur)) return 'comparar';
    if (/(desenho|tracei|linha que|canal que|minha linha|meu canal|fibonacci que|retangulo que)/.test(s))
      return 'desenho';
    if (/(posicao|estou comprado|estou vendido|minha compra|preco medio|meu stop|meu alvo)/.test(s))
      return 'posicao';
    if (/(backtest|teste salvo|ultimo teste|execucao salva)/.test(s))
      return 'backtest';
    if (/(paper macd|macd.*varredura|varredura.*macd|como esta o paper|paper.*(pendente|aberta|fechada|resultado|validacao))/.test(s))
      return 'paper';
    if (/(preco[- ]alvo|alvo de analista|consenso|recomendacao de banco)/.test(s))
      return 'sem-dado';
    if (/(fundament|balanco|lucro|dividendo|roe|p\/l|divida|noticia|manchete|evento|semaforo|valuation)/.test(s))
      return 'fundamentos';
    if (/(vale comprar|devo comprar|comprar agora|vale a pena|entro agora|compraria|vender agora|devo vender)/.test(s))
      return 'comprar';
    if (/(por ?que|motivo|confianca|vies|explica)/.test(s)) return 'porque';
    if (/(tempos graficos|multi|outros tfs|compare.*tf|15m|30m|60m|semanal)/.test(s) &&
        !/(padrao|suporte|resistencia|plano)/.test(s)) return 'multitf';
    if (/(mudou|mudanca|na semana|ultimos dias|hoje)/.test(s)) return 'mudou';
    if (/(padrao|figura|ombro|triangulo|cunha|bandeira|topo duplo|fundo duplo|invalid)/.test(s))
      return 'padrao';
    if (/(suporte|resistencia|nivel|niveis|onde.*(para|segura|trava))/.test(s))
      return 'niveis';
    if (/(plano|stop|alvo|gatilho|entrada|risco.*r\b|operar)/.test(s))
      return 'plano';
    if (/(volume|fluxo|obv|mfi)/.test(s)) return 'volume';
    if (/(momentum|rsi|macd|adx|forca|esticado|sobrecomprado|sobrevendido)/.test(s))
      return 'momentum';
    if (/(tendencia|alta|baixa|lateral|direcao|estrutura|media)/.test(s))
      return 'tendencia';
    if (/(cenario|otimista|pessimista|e se|romper|perder)/.test(s))
      return 'cenarios';
    if (/(risco|perigo|errado)/.test(s)) return 'riscos';
    if (/(analis|grafico|resumo|visao geral|leitura|o que (voce|vc) (ve|acha))/.test(s))
      return 'resumo';
    return 'desconhecida';
  }

  function section(a, id) {
    const s = a && (a.sections || []).find(x => x.id === id);
    return s ? s.lines.filter(Boolean) : [];
  }
  function evChip(label, price, kind) {
    return fin(price) && price > 0 ? { label, price, kind: kind || 'nivel' } : null;
  }
  function baseEvidence(a) {
    if (!a || !a.ok) return [];
    const out = [];
    const sup = a.levels.supports[0], res = a.levels.resistances[0];
    if (sup) out.push(evChip('Suporte R$ ' + f2(sup.price), sup.price, 'suporte'));
    if (res) out.push(evChip('Resistência R$ ' + f2(res.price), res.price, 'resistencia'));
    if (fin(a.metrics.ema21))
      out.push(evChip('EMA21 R$ ' + f2(a.metrics.ema21), a.metrics.ema21, 'media'));
    return out.filter(Boolean);
  }
  function noData(what, ctx) {
    return { intent: 'sem-dado', title: 'Não tenho esse dado',
      lines: ['Não tenho esse dado: ' + what + '. Eu só respondo com o que ' +
        'está calculado neste aparelho — candles reais de ' +
        (ctx && ctx.ticker ? ctx.ticker : 'do papel aberto') +
        ', snapshot CVM, seus desenhos, posições, backtests salvos e o ' +
        'resumo do paper. Nada é inventado.',
        'Perguntas que eu consigo responder estão nas sugestões abaixo.'],
      evidence: [], suggestions: SUGGESTIONS.slice(0, 6) };
  }

  /* ---------- desenho do usuário ---------- */
  const DRAW_NAMES = { hline: 'linha horizontal', trend: 'linha de tendência',
    ray: 'raio', rect: 'retângulo/zona', channel: 'canal', fib: 'Fibonacci',
    fib_ext: 'extensão de Fibonacci', vline: 'linha vertical',
    ellipse: 'elipse', triangle: 'triângulo', path: 'desenho livre',
    text: 'texto', measure: 'medida' };
  function explainDrawing(d, price) {
    if (!d || !Array.isArray(d.pts) || !d.pts.length)
      return { ok: false, lines: ['Não tenho esse dado: nenhum desenho seu ' +
        'neste papel/TF salvo neste aparelho. Desenhe no gráfico oficial ' +
        '(mesma origem) ou toque em “Desenho de exemplo” aqui no ' +
        'protótipo para ver como eu explico.'] };
    const name = DRAW_NAMES[d.type] || d.type;
    const prices = d.pts.map(q => q.p).filter(fin);
    const lines = ['Seu desenho: ' + name +
      (d.warrenLabel ? ' (“' + d.warrenLabel + '”)' : '') +
      ', com ' + prices.length + ' ponto(s): ' +
      prices.map(p => 'R$ ' + f2(p)).join(' · ') + '.'];
    const near = prices.slice().sort((x, y) =>
      Math.abs(x - price) - Math.abs(y - price))[0];
    if (fin(price) && fin(near))
      lines.push('Preço atual R$ ' + f2(price) + ' está ' +
        pct((price / near - 1) * 100) + ' do ponto mais próximo do desenho ' +
        '(R$ ' + f2(near) + ').');
    if (d.type === 'hline' && prices.length) {
      const p = prices[0];
      lines.push(price >= p
        ? 'Leitura geométrica: enquanto fechar acima de R$ ' + f2(p) +
          ', a linha funciona como suporte de referência; fechamento ' +
          'abaixo invalida essa leitura.'
        : 'Leitura geométrica: enquanto fechar abaixo de R$ ' + f2(p) +
          ', a linha funciona como resistência de referência; ' +
          'fechamento acima invalida essa leitura.');
    } else if (prices.length >= 2) {
      const lo = Math.min(...prices), hi = Math.max(...prices);
      lines.push('Faixa do desenho: R$ ' + f2(lo) + ' a R$ ' + f2(hi) +
        ' (' + f2((hi / lo - 1) * 100) + '% de amplitude). ' +
        (price > hi ? 'Preço acima da faixa: fechamento de volta abaixo de R$ ' +
          f2(hi) + ' invalida o rompimento.'
          : price < lo ? 'Preço abaixo da faixa: fechamento de volta acima de R$ ' +
          f2(lo) + ' invalida a perda da zona.'
          : 'Preço dentro da faixa: as bordas são as referências de ' +
          'invalidação geométrica.'));
      if (d.type === 'trend' || d.type === 'channel' || d.type === 'ray') {
        const a = d.pts[0], b = d.pts[1];
        if (a && b && fin(a.t) && fin(b.t) && b.t !== a.t) {
          const slopeDay = (b.p - a.p) / ((b.t - a.t) / 86400);
          lines.push('Inclinação entre os dois primeiros pontos: ' +
            (slopeDay >= 0 ? '+' : '−') + 'R$ ' + f2(Math.abs(slopeDay)) +
            ' por dia (geométrica, projetada dos seus pontos).');
        }
      }
      if (d.type === 'fib' || d.type === 'fib_ext') {
        const lo2 = Math.min(...prices), hi2 = Math.max(...prices);
        [0.382, 0.5, 0.618].forEach(r => lines.push('Retração ' +
          f1(r * 100) + '%: R$ ' + f2(hi2 - (hi2 - lo2) * r) + '.'));
      }
    }
    lines.push('Isso explica a geometria do seu desenho — não confirma ' +
      'que o nível vai segurar. Nenhum desenho foi apagado ou movido.');
    return { ok: true, lines,
      evidence: prices.slice(0, 3).map((p, i) =>
        evChip('Desenho ponto ' + (i + 1) + ' R$ ' + f2(p), p, 'desenho'))
        .filter(Boolean) };
  }

  /* ---------- posição aberta (só leitura) ---------- */
  function positionLines(pos, price) {
    if (!pos) return null;
    const sign = pos.side === 'short' ? -1 : 1;
    const lines = [(pos.side === 'short' ? 'Vendido' : 'Comprado') + ' em ' +
      pos.ticker + ': ' + f0(pos.qty) + ' papéis a preço médio de R$ ' +
      f2(pos.avgPrice) + (fin(pos.costs) && pos.costs
        ? ' (custos registrados ' + brl(pos.costs) + ')' : '') + '.'];
    if (fin(price)) {
      const result = sign * pos.qty * (price - pos.avgPrice) - (pos.costs || 0);
      const invested = pos.qty * pos.avgPrice + (pos.costs || 0);
      lines.push('Preço atual (delay ~15 min) R$ ' + f2(price) +
        ': resultado aberto ' + brl(result) + ' (' +
        pct(invested ? result / invested * 100 : null) + ' sobre o investido).');
      const riskDist = fin(pos.stop) ? Math.abs(pos.avgPrice - pos.stop) : null;
      if (riskDist > 0)
        lines.push('Em R do seu stop: ' +
          f2(sign * (price - pos.avgPrice) / riskDist) + 'R ' +
          '(risco inicial de R$ ' + f2(riskDist) + ' por papel, ' +
          brl(riskDist * pos.qty) + ' no total).');
    } else lines.push('Sem preço atual carregado para calcular o resultado.');
    if (fin(pos.stop)) lines.push('Stop registrado: R$ ' + f2(pos.stop) +
      (fin(price) ? ' (' + pct((pos.stop / price - 1) * 100) +
        ' do preço atual)' : '') +
      ' — registro no aparelho, não é ordem na corretora.');
    else lines.push('Nenhum stop registrado nesta posição.');
    if (fin(pos.target)) lines.push('Alvo registrado: R$ ' + f2(pos.target) +
      (fin(price) ? ' (' + pct((pos.target / price - 1) * 100) +
        ' do preço atual)' : '') + '.');
    lines.push('Só leitura: não alterei sua posição nem enviei ordem.');
    return lines;
  }

  /* ---------- backtest salvo ---------- */
  function backtestLines(run) {
    if (!run) return null;
    const m = run.metrics || {};
    const when = run.at ? new Date(run.at).toLocaleString('pt-BR',
      { timeZone: 'America/Sao_Paulo' }) : 'data não registrada';
    const lines = ['Último backtest salvo neste aparelho: “' +
      (run.name || run.strategyName || 'sem nome') + '” — ' +
      (run.ticker || '—') + ' ' + (run.tf || '') + ', salvo em ' + when + '.'];
    if (fin(m.trades)) lines.push(f0(m.trades) + ' trades · líquido ' +
      brl(m.net) + ' (' + pct(m.netPct) + ') · win rate ' + f1(m.winRate) +
      '% · profit factor ' + f2(m.profitFactor) + ' · expectância ' +
      f2(m.expectancyR) + 'R/trade · drawdown máximo ' + brl(m.maxDD) +
      ' (' + pct(m.maxDDPct) + ').');
    if (Array.isArray(run.period) && run.period.length === 2)
      lines.push('Período dos candles: ' +
        new Date(run.period[0] * 1000).toLocaleDateString('pt-BR') + ' a ' +
        new Date(run.period[1] * 1000).toLocaleDateString('pt-BR') +
        (run.hash ? ' · hash da execução ' + run.hash : '') + '.');
    lines.push('Backtest é passado com custos declarados, não prova: a ' +
      'validação é paper para frente sem mudar a regra.');
    return lines;
  }

  /* ---------- paper MACD (resumo salvo) ---------- */
  function paperLines(paper) {
    const rule = 'Regra congelada (hash b625b696): MACD 12/26/9 diário, ' +
      'só compras, cruzamento para cima no fecho + varredura sell-side ' +
      'Smart Money conhecida nos últimos 12 candles; entrada na abertura ' +
      'seguinte, stop 1,5×ATR14, alvo 2R, tempo 30 candles, custos ' +
      '0,06%/lado + 5 bps/lado, universo de 20 líquidos, sem ordem real.';
    if (!paper || !Array.isArray(paper.summary) || !paper.summary.length)
      return { ok: false, lines: [rule,
        'Não tenho esse dado: nenhum resumo do paper salvo neste aparelho ' +
        'ainda. Abra o módulo 📝 Paper no FlowGraph oficial para ele ' +
        'calcular e salvar; depois eu leio daqui.'] };
    const pend = paper.summary.filter(r => r.pending).map(r => r.ticker);
    const open = paper.summary.filter(r => r.open).map(r => r.ticker);
    const closed = paper.summary.reduce((a, r) => a + (r.closed || 0), 0);
    const lines = [rule,
      'Resumo salvo neste aparelho' + (paper.savedAt ? ' em ' +
        new Date(paper.savedAt).toLocaleString('pt-BR',
          { timeZone: 'America/Sao_Paulo' }) : '') + ': ' +
      pend.length + ' pendente(s)' + (pend.length ? ' (' + pend.join(', ') +
        ', para a próxima abertura)' : '') + ', ' + open.length +
      ' aberta(s)' + (open.length ? ' (' + open.join(', ') + ')' : '') +
      ', ' + closed + ' fechada(s).'];
    lines.push(closed === 0
      ? 'Resultado até aqui: nenhum trade fechado — paper em validação, ' +
        'sem número para comemorar ou condenar ainda.'
      : 'O resultado em R não fica salvo neste resumo — abra o módulo ' +
        '📝 Paper para a curva e o log completos. Não vou estimar.');
    return { ok: true, lines };
  }

  /* ---------- o que mudou ---------- */
  function changedLines(bars, tf) {
    if (!bars || bars.length < 22) return null;
    const n = bars.length, last = bars[n - 1];
    const chg = k => fin(bars[n - 1 - k].c)
      ? (last.c / bars[n - 1 - k].c - 1) * 100 : null;
    const win = bars.slice(-6);
    const hi = Math.max(...win.map(b => b.h)), lo = Math.min(...win.map(b => b.l));
    const volNow = last.v || 0;
    const volBase = bars.slice(-21, -1).map(b => b.v || 0).filter(v => v > 0);
    const volAvg = volBase.length
      ? volBase.reduce((a, b) => a + b, 0) / volBase.length : null;
    return ['Último candle fechado: R$ ' + f2(last.c) + ' (' +
        pct(chg(1)) + ' vs. candle anterior).',
      'Em 5 candles: ' + pct(chg(5)) + ' · em 20 candles: ' + pct(chg(20)) + '.',
      'Faixa dos últimos 6 candles: R$ ' + f2(lo) + ' a R$ ' + f2(hi) +
        ' — preço a ' + pct((last.c / hi - 1) * 100) + ' do topo da faixa.',
      volAvg ? 'Volume do último candle: ' + f2(volNow / volAvg) +
        '× a média dos 20 anteriores.' : 'Volume sem base comparável.',
      'Mudança medida só nos candles carregados deste TF (' + tf +
        '), com delay ~15 min.'];
  }

  /* ---------- comparar dois papéis ---------- */
  function compareLines(a, b) {
    if (!a || !b || !a.ok || !b.ok) return null;
    const row = x => x.ticker + ' R$ ' + f2(x.price) + ': viés ' + x.bias +
      ' (confiança ' + x.confidence + ', concordância ' + x.agreePct +
      '%) · RSI ' + f0(x.metrics.rsi) + ' · ADX ' + f0(x.metrics.adx) +
      ' · 20 candles ' + pct(x.metrics.chg20) +
      (x.levels.supports[0] ? ' · suporte R$ ' +
        f2(x.levels.supports[0].price) + ' (' +
        pct(x.levels.supports[0].distPct) + ')' : '') +
      (x.levels.resistances[0] ? ' · resistência R$ ' +
        f2(x.levels.resistances[0].price) + ' (' +
        pct(x.levels.resistances[0].distPct) + ')' : '') + '.';
    const lines = [row(a), row(b)];
    const score = x => (x.bias === 'comprador' ? 2 : x.bias === 'vendedor' ? -2 : 0) +
      (fin(x.metrics.chg20) ? Math.sign(x.metrics.chg20) : 0);
    const d = score(a) - score(b);
    lines.push(d === 0
      ? 'Leitura comparada: empate nos critérios medidos (viés e variação ' +
        'de 20 candles) neste TF. Desempate honesto: fundamentos, liquidez ' +
        'e distância do gatilho — pergunte de cada um.'
      : 'Leitura comparada: ' + (d > 0 ? a.ticker : b.ticker) +
        ' está à frente nos critérios medidos (viés e variação de 20 ' +
        'candles) neste TF. Isso ordena a leitura, não é recomendação: ' +
        'o Warren foi reprovado como estratégia/filtro.');
    return lines;
  }

  function answer(q, ctx) {
    ctx = ctx || {};
    const a = ctx.analysis;
    const intent = intentOf(q, ctx);
    const sug = SUGGESTIONS.slice(0, 6);
    if (intent === 'sem-dado')
      return noData('preço-alvo/consenso de analista não existe nas minhas ' +
        'fontes (candles Yahoo + snapshot CVM)', ctx);
    if (intent === 'desenho') {
      const ex = explainDrawing(ctx.drawing, a && a.price);
      return { intent, title: 'Seu desenho', lines: ex.lines,
        evidence: ex.evidence || [], suggestions: sug };
    }
    if (intent === 'posicao') {
      const lines = positionLines(ctx.position, a && a.price);
      if (!lines) return { intent, title: 'Sua posição',
        lines: ['Não tenho esse dado: nenhuma posição aberta de ' +
          (ctx.ticker || 'este papel') + ' registrada neste aparelho. ' +
          'Cadastre no módulo Posições do oficial (mesma origem) que eu ' +
          'leio daqui — só leitura, sem ordem.'],
        evidence: [], suggestions: sug };
      if (ctx.position._example)
        lines.unshift('Posição DE EXEMPLO do protótipo (isolada, não é a ' +
          'sua posição real):');
      const ev = [];
      if (fin(ctx.position.stop))
        ev.push(evChip('Seu stop R$ ' + f2(ctx.position.stop),
          ctx.position.stop, 'stop'));
      if (fin(ctx.position.target))
        ev.push(evChip('Seu alvo R$ ' + f2(ctx.position.target),
          ctx.position.target, 'alvo'));
      ev.push(evChip('Preço médio R$ ' + f2(ctx.position.avgPrice),
        ctx.position.avgPrice, 'media'));
      return { intent, title: 'Sua posição em ' + ctx.position.ticker,
        lines, evidence: ev.filter(Boolean), suggestions: sug };
    }
    if (intent === 'backtest') {
      const lines = backtestLines(ctx.backtest);
      if (!lines) return { intent, title: 'Backtest salvo',
        lines: ['Não tenho esse dado: nenhum backtest salvo neste aparelho. ' +
          'Rode e salve no módulo 🧪 Backtest do oficial que eu leio o ' +
          'resumo daqui.'], evidence: [], suggestions: sug };
      return { intent, title: 'Último backtest salvo', lines,
        evidence: [], suggestions: sug };
    }
    if (intent === 'paper') {
      const p = paperLines(ctx.paper);
      return { intent, title: 'Paper MACD × varredura', lines: p.lines,
        evidence: [], suggestions: sug };
    }
    if (intent === 'comparar') {
      const lines = compareLines(a, ctx.compareAnalysis);
      if (!lines) return noData('não consegui candles reais do outro papel ' +
        'citado agora (rede ou papel sem dados na fonte)', ctx);
      return { intent, title: 'Comparando ' + a.ticker + ' × ' +
        ctx.compareAnalysis.ticker, lines,
        evidence: baseEvidence(a), suggestions: sug };
    }
    if (!a || !a.ok)
      return { intent, title: 'Sem candles para ler',
        lines: [a ? a.summary : 'Não tenho esse dado: candles de ' +
          (ctx.ticker || 'este papel') + ' ainda não carregaram. ' +
          'Aguarde a busca ou toque em Atualizar.'],
        evidence: [], suggestions: sug };
    if (intent === 'fundamentos') {
      const fd = ctx.fundamentals;
      if (!fd) return { intent, title: 'Fundamentos e eventos',
        lines: ['Não tenho esse dado ainda: snapshot CVM/manchetes não ' +
          'carregaram neste aparelho. Toque em Atualizar e pergunte de novo.'],
        evidence: [], suggestions: sug };
      const dot = { verde: '🟢', amarelo: '🟡', vermelho: '🔴',
        cinza: '⚪' }[fd.sem.level] || '⚪';
      const lines = [dot + ' Semáforo fundamentos/eventos: ' +
        fd.sem.level.toUpperCase() + ' — alerta, não proíbe compra.'];
      (fd.sem.alerts || []).forEach(x => lines.push(x.text));
      const m = fd.sem.metrics, rec = fd.rec;
      if (rec) {
        const parts = [];
        if (m && fin(m.roe)) parts.push('ROE ' + f1(m.roe) + '%');
        if (m && fin(m.margem)) parts.push('margem líquida ' + f1(m.margem) + '%');
        if (m && fin(m.plRatio)) parts.push('P/L ' + f1(m.plRatio));
        if (m && fin(m.pvp)) parts.push('P/VP ' + f2(m.pvp));
        if (m && fin(m.divPl)) parts.push('dívida líquida/PL ' + f2(m.divPl) + '×');
        if (parts.length) lines.push('Indicadores do snapshot: ' +
          parts.join(' · ') + '.');
        lines.push('Empresa: ' + (rec.empresa || ctx.ticker) +
          ' · balanço de referência ' + (rec.balancoRef || '—') +
          (fd.generatedAt ? ' · snapshot gerado em ' +
            String(fd.generatedAt).slice(0, 10).split('-').reverse().join('/') : '') +
          ' (CVM dados abertos).');
      }
      (fd.news || []).slice(0, 3).forEach(nw =>
        lines.push('Manchete: “' + nw.title + '”' + (nw.at ? ' (' +
          new Date(nw.at).toLocaleDateString('pt-BR') + ')' : '') + '.'));
      if (fd.newsError) lines.push(fd.newsError);
      lines.push('Sem preço-alvo de analista nas minhas fontes — não invento.');
      return { intent, title: 'Fundamentos e eventos', lines,
        evidence: [], suggestions: sug };
    }
    if (intent === 'comprar') {
      const lines = ['Não recomendo compra nem venda — entrego a leitura ' +
        'com o risco medido, e a decisão é sua.',
        a.summary, ...section(a, 'plano'), ...section(a, 'riscos').slice(0, 3),
        'E o aviso que importa: nos backtests de 25/12, o plano/padrões do ' +
        'Warren perderam líquido em todos os recortes e ele reprovou como ' +
        'filtro (0/14 positivo fora da amostra no 60m). Leitura, não sinal. ' +
        'O candidato em validação é o paper MACD × varredura.'];
      const ev = baseEvidence(a);
      if (a.plan && fin(a.plan.trigger))
        ev.push(evChip('Gatilho R$ ' + f2(a.plan.trigger), a.plan.trigger, 'gatilho'));
      if (a.plan && fin(a.plan.stop))
        ev.push(evChip('Stop R$ ' + f2(a.plan.stop), a.plan.stop, 'stop'));
      return { intent, title: 'Vale comprar agora?', lines,
        evidence: ev.filter(Boolean), suggestions: sug };
    }
    if (intent === 'porque') {
      const lines = ['Viés ' + a.bias + ' com confiança ' + a.confidence +
        ' em ' + a.ticker + ' · ' + a.tfLabel + ' a R$ ' + f2(a.price) +
        '. Confiança aqui é concordância ponderada das evidências (' +
        a.agreePct + '%), não probabilidade de acerto.',
        'Evidências, com peso:'];
      a.evidence.slice().sort((x, y) => y.w - x.w).forEach(e =>
        lines.push((e.dir > 0 ? '▲ ' : e.dir < 0 ? '▼ ' : '● ') + e.label +
          ' (peso ' + e.w + ')'));
      lines.push('Saldo ponderado: ' + (a.score > 0 ? '+' : '') + a.score +
        ' (≥ +2 comprador, ≤ −2 vendedor, entre isso neutro).');
      lines.push('Toque numa evidência abaixo para destacar o nível no gráfico.');
      return { intent, title: 'Por que esse viés?', lines,
        evidence: baseEvidence(a), suggestions: sug };
    }
    if (intent === 'multitf') {
      if (!ctx.multiTf || !ctx.multiTf.length)
        return { intent, title: 'Tempos gráficos',
          lines: ['Não tenho esse dado ainda: os outros TFs de ' + a.ticker +
            ' estão carregando. Pergunte de novo em alguns segundos.'],
          evidence: [], suggestions: sug };
      return { intent, title: 'Multi-TF de ' + a.ticker,
        lines: ctx.multiTf.map(e => e.line).concat(
          ['Cada TF lê só os candles fechados dele (delay ~15 min). ' +
           'Divergência entre TFs é informação, não erro.']),
        evidence: baseEvidence(a), suggestions: sug };
    }
    if (intent === 'mudou') {
      const lines = changedLines(ctx.bars, a.tfLabel);
      if (!lines) return noData('histórico curto demais neste TF para ' +
        'medir mudança', ctx);
      return { intent, title: 'O que mudou em ' + a.ticker, lines,
        evidence: baseEvidence(a), suggestions: sug };
    }
    if (intent === 'padrao') {
      const lines = section(a, 'padrao');
      const ev = [];
      if (a.pattern && a.pattern.projection) {
        ev.push(evChip('Gatilho do padrão R$ ' +
          f2(a.pattern.projection.trigger), a.pattern.projection.trigger, 'gatilho'));
        ev.push(evChip('Invalidação R$ ' +
          f2(a.pattern.projection.invalidation),
          a.pattern.projection.invalidation, 'stop'));
        ev.push(evChip('Alvo geométrico R$ ' +
          f2(a.pattern.projection.target), a.pattern.projection.target, 'alvo'));
      }
      return { intent, title: 'Padrão gráfico', lines,
        evidence: ev.filter(Boolean), suggestions: sug };
    }
    if (intent === 'niveis')
      return { intent, title: 'Suporte e resistência',
        lines: section(a, 'niveis'), evidence: baseEvidence(a),
        suggestions: sug };
    if (intent === 'plano') {
      const ev = [];
      if (a.plan) {
        ev.push(evChip('Gatilho R$ ' + f2(a.plan.trigger), a.plan.trigger, 'gatilho'));
        ev.push(evChip('Stop R$ ' + f2(a.plan.stop), a.plan.stop, 'stop'));
        ev.push(evChip('Alvo 1R R$ ' + f2(a.plan.target1), a.plan.target1, 'alvo'));
        ev.push(evChip('Alvo 2R R$ ' + f2(a.plan.target), a.plan.target, 'alvo'));
      }
      return { intent, title: 'Plano geométrico (paper)',
        lines: section(a, 'plano'), evidence: ev.filter(Boolean),
        suggestions: sug };
    }
    if (intent === 'tendencia')
      return { intent, title: 'Tendência e estrutura',
        lines: section(a, 'tendencia'), evidence: baseEvidence(a),
        suggestions: sug };
    if (intent === 'momentum')
      return { intent, title: 'Momentum', lines: section(a, 'momentum'),
        evidence: baseEvidence(a), suggestions: sug };
    if (intent === 'volume')
      return { intent, title: 'Volume e fluxo', lines: section(a, 'volume'),
        evidence: [], suggestions: sug };
    if (intent === 'cenarios')
      return { intent, title: 'Cenários condicionados',
        lines: section(a, 'cenarios'), evidence: baseEvidence(a),
        suggestions: sug };
    if (intent === 'riscos')
      return { intent, title: 'Riscos e invalidação',
        lines: section(a, 'riscos'), evidence: baseEvidence(a),
        suggestions: sug };
    if (intent === 'resumo')
      return { intent, title: 'Leitura de ' + a.ticker + ' · ' + a.tfLabel,
        lines: [a.summary, ...section(a, 'tendencia').slice(0, 2),
          ...section(a, 'niveis').slice(0, 2)],
        evidence: baseEvidence(a), suggestions: sug };
    return { intent: 'desconhecida', title: 'Não tenho esse dado',
      lines: ['Não tenho esse dado — ou não entendi a pergunta. Eu respondo ' +
        'sobre o que está calculado neste aparelho: viés e evidências, ' +
        'tendência, momentum, volume, suporte/resistência, padrão, plano ' +
        'paper, multi-TF, fundamentos CVM, seu desenho, sua posição, ' +
        'backtest salvo, paper MACD, comparação entre papéis e o que mudou.',
        'Resumo rápido enquanto isso: ' + a.summary],
      evidence: baseEvidence(a), suggestions: SUGGESTIONS.slice(0, 6) };
  }

  function suggestions(ctx) {
    const out = SUGGESTIONS.slice();
    if (ctx && ctx.position) {
      out.splice(out.indexOf('Como está minha posição?'), 1);
      out.unshift('Como está minha posição?');
    }
    if (ctx && ctx.drawing) {
      out.splice(out.indexOf('Explica meu desenho'), 1);
      out.unshift('Explica meu desenho');
    }
    return out.slice(0, 8);
  }

  return { norm, intentOf, extractTickers, answer, suggestions,
    explainDrawing, positionLines, backtestLines, paperLines,
    changedLines, compareLines, SUGGESTIONS };
})();
globalThis.WarrenChatCore = WarrenChatCore;

/* ================= UI do protótipo ================= */
if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const LS = 'proto-warren-chat:';
  const WORKER = 'https://flow-ia-dados.rafadibike.workers.dev';
  const TFS = { '15m': ['15 minutos', '60d', 900], '30m': ['30 minutos', '60d', 1800],
    '60m': ['60 minutos', '2y', 3600], '1d': ['Diário', '5y', 86400],
    '1wk': ['Semanal', '10y', 604800] };
  const UNIVERSE = ['PETR4','VALE3','ITUB4','BBDC4','ABEV3','B3SA3','WEGE3',
    'RENT3','SUZB3','BBAS3','ITSA4','RADL3','LREN3','ASAI3','UGPA3',
    'VBBR3','RAIL3','BEEF3','GGBR4','CSAN3'];
  let ticker = 'PETR4', tf = '1d', bars = [], analysis = null,
    route = '—', highlight = null, showDrawing = false, busy = false;
  const cache = {}; /* ticker|tf -> {bars, analysis} */
  let multiTf = null, fundamentals = null;
  const esc = s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d,
      maximumFractionDigits: d });

  function cleanBars(raw) {
    return (raw || []).filter(b => b &&
      [b.t, b.o, b.h, b.l, b.c].every(v =>
        typeof v === 'number' && isFinite(v) && v > 0))
      .map(b => ({ t: b.t, o: b.o, c: b.c,
        h: Math.max(b.h, b.o, b.c), l: Math.min(b.l, b.o, b.c),
        v: typeof b.v === 'number' && isFinite(b.v) && b.v > 0 ? b.v : 0 }));
  }
  function barsFromYahoo(json) {
    const res = json && json.chart && json.chart.result &&
      json.chart.result[0];
    if (!res || !Array.isArray(res.timestamp) || !res.indicators ||
        !res.indicators.quote || !res.indicators.quote[0])
      throw new Error('sem candles');
    const q = res.indicators.quote[0];
    const out = cleanBars(res.timestamp.map((t, i) => ({ t,
      o: q.open && q.open[i], h: q.high && q.high[i],
      l: q.low && q.low[i], c: q.close && q.close[i],
      v: q.volume && q.volume[i] })));
    if (!out.length) throw new Error('sem candles');
    return out;
  }
  function closedOnly(list, tfKey) {
    if (!list.length) return list;
    const span = TFS[tfKey][2], now = Date.now() / 1000;
    if (tfKey === '1d') {
      const hour = parseInt(new Intl.DateTimeFormat('en-GB',
        { timeZone: 'America/Sao_Paulo', hour: '2-digit',
          hour12: false }).format(new Date()), 10) % 24;
      const today = new Intl.DateTimeFormat('en-CA',
        { timeZone: 'America/Sao_Paulo' }).format(new Date());
      return list.filter(b => {
        const d = new Intl.DateTimeFormat('en-CA',
          { timeZone: 'America/Sao_Paulo' }).format(new Date(b.t * 1000));
        return d < today || (d === today && hour >= 18);
      });
    }
    return list.filter(b => now >= b.t + span);
  }
  async function fetchBars(tk, tfKey) {
    const key = tk + '|' + tfKey;
    if (cache[key]) return cache[key];
    const inner = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
      tk + '.SA?interval=' + tfKey + '&range=' + TFS[tfKey][1] +
      '&includePrePost=false';
    const routes = [
      { name: 'proxy próprio', url: WORKER + '/?url=' + encodeURIComponent(inner) },
      { name: 'corsproxy', url: 'https://corsproxy.link/?' + encodeURIComponent(inner) },
      { name: 'allorigins', url: 'https://api.allorigins.win/raw?url=' +
        encodeURIComponent(inner) }];
    let lastErr = null;
    for (const r of routes) {
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 20000);
        const resp = await fetch(r.url, { signal: ctl.signal });
        clearTimeout(to);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const b = closedOnly(barsFromYahoo(await resp.json()), tfKey);
        if (b.length < 30) throw new Error('histórico curto (' + b.length + ')');
        route = r.name;
        cache[key] = b;
        return b;
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('sem dados');
  }
  function analyzeBars(tk, tfKey, list) {
    let pattern = null;
    try {
      const scan = typeof detectPatterns === 'function'
        ? detectPatterns(list) : null;
      pattern = scan && scan.patterns.length ? scan.patterns[0] : null;
    } catch (e) {}
    return WarrenCore.analyze(list, { ticker: tk, tf: tfKey,
      tfLabel: TFS[tfKey][0], pattern });
  }

  /* dados salvos pelo oficial (mesma origem) — só leitura */
  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); }
    catch (e) { return null; }
  }
  function userDrawing() {
    const own = readJson(LS + 'drawing:' + ticker + ':' + tf);
    if (own) return own;
    const arr = readJson('grafico-pro:' + ticker + ':' + tf);
    if (!Array.isArray(arr)) return null;
    const mine = arr.filter(d => d && d.origin !== 'warren' && !d.warren);
    return mine.length ? mine[mine.length - 1] : null;
  }
  function openPosition() {
    const store = readJson('flowia:posicoes:v1');
    const items = store && Array.isArray(store.items) ? store.items
      : Array.isArray(store) ? store : [];
    return items.find(p => p && p.ticker === ticker &&
      p.status !== 'closed') || null;
  }
  function lastBacktest() {
    const runs = readJson('flowgraph:backtest:runs');
    return Array.isArray(runs) && runs.length ? runs[0] : null;
  }
  function paperSummary() {
    return readJson('flowgraph:paper-macd:state');
  }
  function ctxNow(compareAnalysis) {
    return { ticker, tf, bars, analysis, multiTf, fundamentals,
      drawing: userDrawing(), position: openPosition(),
      backtest: lastBacktest(), paper: paperSummary(), compareAnalysis };
  }

  /* ---------- gráfico enxuto: candles, sem desenho ao abrir ---------- */
  function drawChart() {
    const cv = $('wcChart'); if (!cv || !bars.length) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const light = document.documentElement.dataset.theme === 'light';
    const view = bars.slice(-120);
    let lo = Math.min(...view.map(b => b.l)),
      hi = Math.max(...view.map(b => b.h));
    const extra = [];
    if (highlight) extra.push(highlight.price);
    if (showDrawing) {
      const d = userDrawing();
      if (d) d.pts.forEach(q => extra.push(q.p));
    }
    extra.forEach(p => { lo = Math.min(lo, p); hi = Math.max(hi, p); });
    const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    const axisW = 52, plotW = w - axisW - 6;
    const X = i => 4 + plotW * (i + 0.5) / view.length;
    const Y = p => 8 + (h - 28) * (1 - (p - lo) / (hi - lo));
    g.clearRect(0, 0, w, h);
    g.font = '11px system-ui';
    g.fillStyle = light ? '#5b657a' : '#8a94a8';
    for (let i = 0; i <= 4; i++) {
      const p = lo + (hi - lo) * i / 4, y = Y(p);
      g.strokeStyle = light ? '#e3e8f2' : '#1c2436';
      g.beginPath(); g.moveTo(4, y); g.lineTo(4 + plotW, y); g.stroke();
      g.fillText(fmt(p), 8 + plotW, y + 4);
    }
    const bw = Math.max(1, plotW / view.length * 0.65);
    view.forEach((b, i) => {
      const up = b.c >= b.o;
      g.strokeStyle = g.fillStyle = up ? '#16c784' : '#ff3b5c';
      g.beginPath(); g.moveTo(X(i), Y(b.h)); g.lineTo(X(i), Y(b.l)); g.stroke();
      const y1 = Y(Math.max(b.o, b.c)), y2 = Y(Math.min(b.o, b.c));
      g.fillRect(X(i) - bw / 2, y1, bw, Math.max(1, y2 - y1));
    });
    if (showDrawing) {
      const d = userDrawing();
      if (d && d.pts.length) {
        g.strokeStyle = '#f59e0b'; g.lineWidth = 1.6;
        g.setLineDash([5, 4]);
        if (d.type === 'hline' || d.pts.length === 1) {
          g.beginPath(); g.moveTo(4, Y(d.pts[0].p));
          g.lineTo(4 + plotW, Y(d.pts[0].p)); g.stroke();
        } else {
          const t0 = view[0].t, t1 = view[view.length - 1].t;
          const Xt = t => 4 + plotW * (t - t0) / Math.max(1, t1 - t0);
          g.beginPath();
          d.pts.forEach((q, i) => i ? g.lineTo(Xt(q.t), Y(q.p))
            : g.moveTo(Xt(q.t), Y(q.p)));
          if (d.type === 'rect' || d.type === 'triangle') g.closePath();
          g.stroke();
        }
        g.setLineDash([]); g.lineWidth = 1;
      }
    }
    if (highlight) {
      g.strokeStyle = '#22d3ee'; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(4, Y(highlight.price));
      g.lineTo(4 + plotW, Y(highlight.price)); g.stroke();
      g.lineWidth = 1; g.fillStyle = '#22d3ee';
      g.fillText(highlight.label, 8, Math.max(12, Y(highlight.price) - 5));
    }
    const last = view[view.length - 1];
    g.fillStyle = light ? '#5b657a' : '#8a94a8';
    g.fillText(new Date(view[0].t * 1000).toLocaleDateString('pt-BR') +
      '  →  ' + new Date(last.t * 1000).toLocaleDateString('pt-BR') +
      ' · ' + view.length + ' candles', 6, h - 6);
  }

  /* ---------- conversa ---------- */
  function history() {
    const h = readJson(LS + 'msgs:' + ticker);
    return Array.isArray(h) ? h : [];
  }
  function saveHistory(msgs) {
    try { localStorage.setItem(LS + 'msgs:' + ticker,
      JSON.stringify(msgs.slice(-40))); } catch (e) {}
  }
  function renderMsgs() {
    const box = $('wcMsgs');
    const msgs = history();
    box.innerHTML = msgs.map((m, i) => {
      if (m.role === 'user')
        return '<div class="wc-msg user"><p>' + esc(m.text) + '</p></div>';
      const ev = (m.evidence || []).map((e, j) =>
        '<button type="button" class="wc-ev" data-msg="' + i +
        '" data-ev="' + j + '">' + esc(e.label) + '</button>').join('');
      return '<div class="wc-msg bot"><h3>' + esc(m.title || 'Warren') +
        '</h3>' + (m.lines || []).map(l => '<p>' + esc(l) + '</p>').join('') +
        (ev ? '<div class="wc-evs">' + ev + '</div>' : '') +
        '<button type="button" class="wc-copy" data-copy="' + i +
        '">Copiar resposta</button></div>';
    }).join('') || '<p class="wc-mut">Pergunte algo sobre ' + esc(ticker) +
      ' — ou toque numa sugestão. Respondo só com dados calculados aqui.</p>';
    box.querySelectorAll('.wc-ev').forEach(btn => {
      btn.onclick = () => {
        const m = history()[+btn.dataset.msg];
        const e = m && m.evidence && m.evidence[+btn.dataset.ev];
        if (!e) return;
        highlight = e;
        if (e.kind === 'desenho') showDrawing = true;
        drawChart();
        $('wcChartCard').scrollIntoView({ block: 'nearest',
          behavior: 'smooth' });
        $('wcStatus').textContent = 'Destacado no gráfico: ' + e.label +
          '. Nada foi apagado.';
      };
    });
    box.querySelectorAll('.wc-copy').forEach(btn => {
      btn.onclick = async () => {
        const m = history()[+btn.dataset.copy];
        if (!m) return;
        try {
          await navigator.clipboard.writeText((m.title || 'Warren') +
            '\n' + (m.lines || []).join('\n'));
          btn.textContent = 'Copiado ✓';
        } catch (e) { btn.textContent = 'Não foi possível copiar'; }
        setTimeout(() => { btn.textContent = 'Copiar resposta'; }, 2000);
      };
    });
    box.scrollTop = box.scrollHeight;
  }
  function renderSuggestions() {
    $('wcSug').innerHTML = WarrenChatCore.suggestions(ctxNow())
      .map(s => '<button type="button" class="wc-chip">' + esc(s) +
        '</button>').join('');
    $('wcSug').querySelectorAll('.wc-chip').forEach(ch => {
      ch.onclick = () => ask(ch.textContent);
    });
  }
  async function ask(q) {
    q = String(q || '').trim();
    if (!q || busy) return;
    busy = true;
    const msgs = history();
    msgs.push({ role: 'user', text: q });
    saveHistory(msgs); renderMsgs();
    $('wcInput').value = '';
    try {
      let compareAnalysis = null;
      const intent = WarrenChatCore.intentOf(q, { ticker });
      if (intent === 'comparar') {
        const others = WarrenChatCore.extractTickers(q)
          .filter(t => t !== ticker);
        if (others.length) {
          $('wcStatus').textContent = 'Buscando candles de ' + others[0] + '…';
          try {
            const b2 = await fetchBars(others[0], tf);
            compareAnalysis = analyzeBars(others[0], tf, b2);
          } catch (e) { compareAnalysis = null; }
        }
      }
      const ans = WarrenChatCore.answer(q, ctxNow(compareAnalysis));
      msgs.push({ role: 'bot', title: ans.title, lines: ans.lines,
        evidence: ans.evidence || [] });
      saveHistory(msgs); renderMsgs(); renderSuggestions();
      $('wcStatus').textContent = 'Fonte: Yahoo via ' + route +
        ' · delay ~15 min · último candle fechado ' +
        (bars.length ? new Date(bars[bars.length - 1].t * 1000)
          .toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—') +
        ' · motor local, sem tokens.';
    } finally { busy = false; }
  }

  async function loadMultiTf() {
    multiTf = null;
    const keys = Object.keys(TFS);
    const entries = await Promise.all(keys.map(async k => {
      try {
        const list = k === tf ? bars : await fetchBars(ticker, k);
        const a = analyzeBars(ticker, k, list);
        return { tf: k, label: TFS[k][0], ok: a.ok, bias: a.bias,
          confidence: a.confidence,
          line: TFS[k][0] + ': viés ' + a.bias + ' (confiança ' +
            a.confidence + ') · R$ ' + fmt(a.price) + ' · RSI ' +
            fmt(a.metrics.rsi, 0) + ' · ADX ' + fmt(a.metrics.adx, 0) +
            (a.levels.supports[0] ? ' · suporte R$ ' +
              fmt(a.levels.supports[0].price) : '') +
            (a.levels.resistances[0] ? ' · resistência R$ ' +
              fmt(a.levels.resistances[0].price) : '') + '.' };
      } catch (e) {
        return { tf: k, label: TFS[k][0], ok: false,
          line: TFS[k][0] + ': indisponível (sem candles reais agora).' };
      }
    }));
    multiTf = entries;
  }
  async function loadFundamentals() {
    fundamentals = null;
    try {
      if (typeof fundLoad === 'function')
        fundamentals = await fundLoad(ticker,
          analysis ? analysis.price : null);
    } catch (e) { fundamentals = null; }
  }

  async function load() {
    $('wcStatus').textContent = 'Buscando candles reais de ' + ticker +
      ' (' + TFS[tf][0] + ')…';
    $('wcError').textContent = '';
    highlight = null; showDrawing = false;
    try {
      bars = await fetchBars(ticker, tf);
      analysis = analyzeBars(ticker, tf, bars);
      $('wcHead').textContent = ticker + ' · ' + TFS[tf][0] + ' · R$ ' +
        fmt(analysis.price) + ' · viés ' + analysis.bias +
        ' (confiança ' + analysis.confidence + ')';
      $('wcStatus').textContent = 'Fonte: Yahoo via ' + route +
        ' · delay ~15 min · ' + bars.length + ' candles fechados · ' +
        'motor local, sem tokens. Sem desenho ao abrir.';
      drawChart(); renderMsgs(); renderSuggestions();
      loadMultiTf(); loadFundamentals();
    } catch (e) {
      $('wcError').innerHTML = 'Não consegui candles reais de ' +
        esc(ticker) + ' agora (' + esc(e.message || 'rede') +
        '). Nada foi inventado. <button type="button" id="wcRetry" ' +
        'class="wc-btn small">Tentar de novo</button>';
      const r = $('wcRetry'); if (r) r.onclick = load;
      if (bars.length) drawChart();
      renderMsgs(); renderSuggestions();
    }
  }

  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(LS + 'theme', t); } catch (e) {}
    drawChart();
  }
  function init() {
    $('wcUniverse').innerHTML = UNIVERSE
      .map(t => '<option value="' + t + '">').join('');
    try {
      const saved = JSON.parse(localStorage.getItem(LS + 'ctx') || 'null');
      if (saved && saved.ticker) ticker = saved.ticker;
      if (saved && TFS[saved.tf]) tf = saved.tf;
      const theme = localStorage.getItem(LS + 'theme');
      if (theme) document.documentElement.dataset.theme = theme;
    } catch (e) {}
    $('wcTicker').value = ticker;
    $('wcTf').value = tf;
    const persist = () => {
      try { localStorage.setItem(LS + 'ctx',
        JSON.stringify({ ticker, tf })); } catch (e) {}
    };
    $('wcLoad').onclick = () => {
      const v = $('wcTicker').value.trim().toUpperCase();
      if (!/^[A-Z0-9]{4,7}$/.test(v)) {
        $('wcError').textContent = 'Papel inválido: digite algo como ' +
          'PETR4. Nada foi carregado.';
        return;
      }
      ticker = v; tf = $('wcTf').value; persist(); load();
    };
    $('wcTicker').addEventListener('input', () => {
      $('wcError').textContent = '';
    });
    $('wcTicker').addEventListener('keydown', e => {
      if (e.key === 'Enter') $('wcLoad').click();
    });
    $('wcTf').onchange = () => { tf = $('wcTf').value; persist(); load(); };
    $('wcSend').onclick = () => ask($('wcInput').value);
    $('wcInput').addEventListener('focus', () => {
      /* teclado do celular encolhe a tela: traz o envio para a vista */
      setTimeout(() => $('wcInput').scrollIntoView(
        { block: 'end', behavior: 'smooth' }), 250);
    });
    $('wcInput').addEventListener('keydown', e => {
      if (e.key === 'Enter') ask($('wcInput').value);
    });
    $('wcClear').onclick = () => {
      saveHistory([]); highlight = null; showDrawing = false;
      drawChart(); renderMsgs();
      $('wcStatus').textContent = 'Conversa de ' + ticker + ' limpa.';
    };
    $('wcTheme').onclick = () => setTheme(
      document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
    $('wcExampleDrawing').onclick = () => {
      if (!analysis || !bars.length) return;
      const sup = analysis.levels.supports[0];
      const price = sup ? sup.price : analysis.price * 0.97;
      const d = { type: 'hline', pts: [{ t: bars[bars.length - 1].t, p: price }],
        warrenLabel: 'exemplo do protótipo' };
      try { localStorage.setItem(LS + 'drawing:' + ticker + ':' + tf,
        JSON.stringify(d)); } catch (e) {}
      showDrawing = true; drawChart(); renderSuggestions();
      ask('Explica meu desenho');
    };
    $('wcExamplePosition').onclick = () => {
      /* posição de exemplo ISOLADA no protótipo: nunca toca a oficial */
      if (!analysis) return;
      const avg = analysis.price * 0.98;
      const store = { items: [{ id: 'proto-exemplo', ticker, side: 'long',
        qty: 300, avgPrice: avg, stop: avg * 0.97,
        target: avg * 1.06, costs: 0, status: 'open' }] };
      try { localStorage.setItem(LS + 'posicao-exemplo',
        JSON.stringify(store)); } catch (e) {}
      ask('Como está minha posição?');
    };
    window.addEventListener('resize', drawChart);
    load();
  }
  /* posição: oficial primeiro; exemplo isolado só se não houver oficial */
  const _openPosition = openPosition;
  openPosition = function () {
    const real = _openPosition();
    if (real) return real;
    const ex = readJson(LS + 'posicao-exemplo');
    const items = ex && Array.isArray(ex.items) ? ex.items : [];
    const found = items.find(p => p.ticker === ticker &&
      p.status !== 'closed') || null;
    return found ? { ...found, _example: true } : null;
  };
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', init);
  else init();
}
