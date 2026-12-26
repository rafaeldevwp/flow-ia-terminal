/* Warren Chat — oficial v42. Conversa sobre dados estruturados já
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
        'neste papel/TF salvo neste aparelho. Desenhe no gráfico e ' +
        'pergunte de novo que eu explico.'] };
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

/* ================= integração oficial (v42) =================
   Chat dentro do painel Warren, vinculado ao papel/TF abertos.
   Só leitura dos dados do aparelho: desenho manual, posição,
   backtest salvo e resumo do paper nunca são alterados aqui. */
let warrenChatEvidence = null;
const warrenChatCompareCache = {};
function warrenChatReadJson(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); }
  catch (e) { return null; }
}
function warrenChatDrawing() {
  const manual = (state.drawings || []).filter(d => d &&
    !(typeof WarrenCore !== 'undefined' && WarrenCore.isWarrenDrawing(d)));
  if (state.selEl && state.selEl.kind === 'drawing') {
    const sel = state.drawings[state.selEl.index];
    if (sel && manual.includes(sel)) return sel;
  }
  return manual.length ? manual[manual.length - 1] : null;
}
function warrenChatPosition() {
  try {
    if (typeof positionsOpen === 'function')
      return positionsOpen().find(p => p.ticker === state.ticker) || null;
  } catch (e) {}
  const store = warrenChatReadJson('flowia:posicoes:v1');
  const items = store && Array.isArray(store.items) ? store.items
    : Array.isArray(store) ? store : [];
  return items.find(p => p && p.ticker === state.ticker &&
    p.status !== 'closed') || null;
}
function warrenChatCtxSync(compareAnalysis) {
  const runs = warrenChatReadJson('flowgraph:backtest:runs');
  return { ticker: state.ticker, tf: state.tf, bars: state.bars,
    analysis: warrenState.analysis, multiTf: null, fundamentals: null,
    drawing: warrenChatDrawing(), position: warrenChatPosition(),
    backtest: Array.isArray(runs) && runs.length ? runs[0] : null,
    paper: warrenChatReadJson('flowgraph:paper-macd:state'),
    compareAnalysis: compareAnalysis || null };
}
function warrenChatSuggestions() {
  try { return WarrenChatCore.suggestions(warrenChatCtxSync()); }
  catch (e) { return WarrenChatCore.SUGGESTIONS.slice(0, 8); }
}
function warrenChatRenderSuggestions() {
  const box = document.querySelector('#sidePanel .warren-quick');
  if (!box) return;
  box.innerHTML = warrenChatSuggestions().map(q =>
    '<button class="warren-q" data-warren-q="' + escHtml(q) + '">' +
    escHtml(q) + '</button>').join('');
}
async function warrenChatCompareAnalysis(other) {
  const key = other + '|' + state.tf;
  if (warrenChatCompareCache[key]) return warrenChatCompareCache[key];
  let bars = state.liveCache && state.liveCache[key];
  if (!bars || bars.length < 30) {
    const r = await fetchYahooViaProxies(other, state.tf, null,
      { wide: true, background: true });
    bars = r.parsed && r.parsed.bars ? r.parsed.bars : r.parsed;
  }
  if (!bars || bars.length < 30) return null;
  let pattern = null;
  try {
    const scan = detectPatterns(bars);
    pattern = scan && scan.patterns.length ? scan.patterns[0] : null;
  } catch (e) {}
  const a = WarrenCore.analyze(bars, { ticker: other, tf: state.tf,
    tfLabel: tfLabelOf(state.tf), pattern });
  warrenChatCompareCache[key] = a;
  return a;
}
async function warrenChatAnswer(q) {
  const a = warrenState.key === warrenCtxKey() && warrenState.analysis
    ? warrenState.analysis : warrenAnalyze();
  const intent = WarrenChatCore.intentOf(q, { ticker: state.ticker });
  const ctx = warrenChatCtxSync();
  ctx.analysis = a;
  if (intent === 'comparar') {
    const others = WarrenChatCore.extractTickers(q)
      .filter(t => t !== state.ticker);
    if (others.length) {
      try { ctx.compareAnalysis = await warrenChatCompareAnalysis(others[0]); }
      catch (e) { ctx.compareAnalysis = null; }
    }
  }
  if (intent === 'multitf') {
    let entries = TFS.map(([tf, label]) => ({ tf, label,
      ticker: state.ticker, bars: warrenBarsForTf(tf) }));
    if (entries.some(e => !e.bars || e.bars.length < 30) &&
        typeof importAllTfs === 'function' &&
        typeof inSnapshot === 'function' && !inSnapshot(state.ticker)) {
      try { await importAllTfs(state.ticker); } catch (e) {}
      entries = TFS.map(([tf, label]) => ({ tf, label,
        ticker: state.ticker, bars: warrenBarsForTf(tf) }));
    }
    ctx.multiTf = WarrenCore.multiTf(entries);
  }
  if (intent === 'fundamentos' && typeof fundLoad === 'function') {
    try {
      ctx.fundamentals = await fundLoad(state.ticker,
        state.bars.length ? state.bars[state.bars.length - 1].c : null);
    } catch (e) { ctx.fundamentals = null; }
  }
  const ans = WarrenChatCore.answer(q, ctx);
  /* desenho da análise continua enxuto e só quando pedido/pergunta
     de leitura — abrir o painel não desenha (grupo oculto por padrão
     no layout; Mostrar no gráfico é ação do usuário) */
  if (['resumo', 'plano', 'comprar', 'niveis', 'padrao'].includes(intent)) {
    const drawn = warrenApplyDrawings(a,
      { force: intent === 'resumo' || intent === 'plano' });
    if (drawn && drawn.summary) ans.lines = [...ans.lines, drawn.summary];
    warrenSyncDrawButtons();
  }
  return ans;
}
function warrenChatBindPanel(panel) {
  if (!panel || panel.dataset.warrenChatBound) return;
  panel.dataset.warrenChatBound = '1';
  panel.addEventListener('click', async e => {
    const q = e.target.closest && e.target.closest('[data-warren-q]');
    if (q) { warrenAsk(q.dataset.warrenQ); return; }
    const evBtn = e.target.closest && e.target.closest('.warren-ev');
    if (evBtn) {
      warrenLoadMsgs();
      const m = (warrenState.msgs[state.ticker] || [])[+evBtn.dataset.msg];
      const ev = m && m.evidence && m.evidence[+evBtn.dataset.ev];
      if (!ev) return;
      warrenChatEvidence = { ...ev, ticker: state.ticker, tf: state.tf };
      if (ev.kind === 'desenho') {
        const d = warrenChatDrawing();
        const idx = d ? state.drawings.indexOf(d) : -1;
        if (idx >= 0 && typeof selectElement === 'function')
          selectElement({ kind: 'drawing', index: idx },
            { controls: false, draw: false });
      }
      if (typeof draw === 'function') draw();
      showToast('Destacado no gráfico: ' + ev.label + '. Nada foi apagado.');
      return;
    }
    const cp = e.target.closest && e.target.closest('.warren-copy-msg');
    if (cp) {
      warrenLoadMsgs();
      const m = (warrenState.msgs[state.ticker] || [])[+cp.dataset.copy];
      if (!m) return;
      try {
        await navigator.clipboard.writeText((m.title || 'Warren IA') + '\n' +
          (m.lines || []).join('\n'));
        cp.textContent = 'Copiado ✓';
      } catch (err) { cp.textContent = 'Não foi possível copiar'; }
      setTimeout(() => { cp.textContent = 'Copiar resposta'; }, 2000);
    }
  });
  panel.addEventListener('focusin', e => {
    if (e.target && e.target.id === 'warrenInput') {
      /* teclado do celular encolhe a tela: envio continua visível */
      setTimeout(() => {
        const form = document.getElementById('warrenForm');
        if (form) form.scrollIntoView({ block: 'end', behavior: 'smooth' });
      }, 250);
    }
  });
}
/* evidência destacada: linha temporária, nunca desenho salvo */
function drawWarrenChatEvidence() {
  const ev = warrenChatEvidence;
  if (!ev || typeof geom === 'undefined' || !geom || !ctx) return;
  if (ev.ticker !== state.ticker || ev.tf !== state.tf) return;
  if (!(ev.price > 0)) return;
  const y = geom.Y(ev.price);
  const off = y < 0 || y > geom.priceH;
  const yc = Math.max(11, Math.min(geom.priceH - 11, y));
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, geom.plotW, geom.priceH); ctx.clip();
  ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 1.8;
  ctx.setLineDash(off ? [2, 4] : [7, 4]);
  ctx.beginPath(); ctx.moveTo(0, yc); ctx.lineTo(geom.plotW, yc); ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = '700 11px JetBrains Mono,monospace';
  const text = (off ? (y < 0 ? '▲ ' : '▼ ') : '') + ev.label;
  const w = Math.min(geom.plotW - 16, ctx.measureText(text).width + 16);
  ctx.fillStyle = 'rgba(8,47,73,.92)';
  ctx.fillRect(8, Math.max(2, yc - 26), w, 21);
  ctx.fillStyle = '#A5F3FC'; ctx.textAlign = 'left';
  ctx.fillText(text, 16, Math.max(16, yc - 12));
  ctx.restore();
}
if (typeof document !== 'undefined' && typeof draw === 'function' &&
    !draw.__warrenChatWrapped) {
  const origDrawWarrenChat = draw;
  const wrappedWarrenChat = function () {
    origDrawWarrenChat(); drawWarrenChatEvidence();
  };
  wrappedWarrenChat.__warrenChatWrapped = true;
  draw = wrappedWarrenChat;
  /* endereço do protótipo redireciona p/ oficial abrindo o Warren */
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('module') === 'warren' || location.hash === '#warren')
      setTimeout(() => {
        if (state.panel !== 'warren') openWarren();
      }, 350);
  } catch (e) {}
}
