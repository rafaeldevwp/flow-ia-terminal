/* FlowGraph v43 — linhas do paper MACD × varredura no gráfico
   oficial, promovidas do protótipo aprovado pelo usuário em
   28/12/2026 (prototipo-paper-grafico.html).
   Só leitura visual: reaproveita o PaperMacdCore oficial (regra
   congelada, hash b625b696) sobre candles diários reais (Yahoo,
   delay ~15 min). Posição aberta desenha entrada/stop/alvo 2R e a
   linha "Agora" com o parcial; pendente desenha só a linha do
   sinal; sem posição, nada no gráfico. Universo de seleção
   expandido (189 líquidos incl. BDRs) é EXPLORAÇÃO: a validação
   oficial segue nos 20 líquidos e nada aqui grava nas chaves
   flowgraph:paper-macd:. Nenhuma ordem real. No replay as linhas
   somem (seriam futuro vazado). */
'use strict';

const PaperGraficoCore = (() => {
  const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d,
      maximumFractionDigits: d });
  const fmtR = v => v == null || !isFinite(v) ? '—'
    : (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v)) + 'R';
  const fmtSigned = (v, d = 2) => v == null || !isFinite(v) ? '—'
    : (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), d);

  /* parcial da posição aberta no preço atual (delay declarado) */
  function partial(paper, lastPrice) {
    if (!paper || !paper.open || lastPrice == null ||
        !isFinite(lastPrice) || lastPrice <= 0) return null;
    const p = paper.open;
    const diff = lastPrice - p.entry;
    return { price: lastPrice, r: diff / p.riskDist,
      pct: diff / p.entry * 100, perShare: diff,
      per10k: diff / p.entry * 10000 };
  }

  /* linhas a desenhar: aberta = Agora/entrada/stop/alvo;
     pendente = só o sinal; sem posição = nenhuma */
  function linesFor(paper, lastPrice) {
    if (!paper) return [];
    if (paper.open) {
      const p = paper.open;
      const pt = partial(paper, lastPrice);
      const cur = pt ? [{ role: 'agora', price: pt.price,
        color: pt.r >= 0 ? '#22c55e' : '#f87171', dash: [2, 3],
        label: 'Agora ' + fmt(pt.price) + ' · ' + fmtR(pt.r) + ' · ' +
          fmtSigned(pt.pct, 1) + '%' }] : [];
      return cur.concat([
        { role: 'alvo', price: p.target, color: '#22c55e', dash: [6, 4],
          label: 'Alvo 2R ' + fmt(p.target) },
        { role: 'entrada', price: p.entry, color: '#38bdf8', dash: [],
          label: 'Paper entrada ' + fmt(p.entry) },
        { role: 'stop', price: p.stop, color: '#f87171', dash: [6, 4],
          label: 'Stop ' + fmt(p.stop) }
      ]);
    }
    if (paper.pending) {
      return [{ role: 'pendente', price: paper.pending.signalClose,
        color: '#f59e0b', dash: [3, 4],
        label: 'Paper pendente · entra na próx. abertura' }];
    }
    return [];
  }

  /* níveis que precisam caber na escala (sem a linha Agora: o
     último preço já está no gráfico) */
  function levelsFor(paper) {
    return linesFor(paper, null)
      .filter(l => l.role !== 'agora').map(l => l.price);
  }

  /* escopo do papel: oficial (20), exploração (189) ou fora */
  function scopeOf(ticker, official, universe) {
    if ((official || []).includes(ticker)) return 'oficial';
    if ((universe || []).some(u => u.t === ticker)) return 'exploracao';
    return 'fora';
  }

  return { partial, linesFor, levelsFor, scopeOf, fmt, fmtR, fmtSigned };
})();

globalThis.PaperGraficoCore = PaperGraficoCore;

if (typeof document !== 'undefined' &&
    typeof PaperMacdCore !== 'undefined') {
  const Core = PaperMacdCore;
  const PG = PaperGraficoCore;
  const WORKER = 'https://flow-ia-dados.rafadibike.workers.dev';
  const UNIVERSE = globalThis.FG_PAPER_UNIVERSO || [];
  const META = new Map(UNIVERSE.map(u => [u.t, u]));
  const esc = s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  let curTicker = null;      /* papel do estado exibido */
  let curPaper = null;       /* resultado do motor p/ curTicker */
  let curError = null;
  let loading = false;
  let expanded = false;
  let chipSig = '';
  const cache = new Map();   /* ticker -> {at, paper} */
  const CACHE_MS = 5 * 60 * 1000;

  const scope = t => PG.scopeOf(t, Core.RULE.universe, UNIVERSE);
  const inScope = t => scope(t) !== 'fora';
  const replayOn = () =>
    typeof state !== 'undefined' && state.replay && state.replay.on;
  const lastPrice = () => {
    const bars = (typeof state !== 'undefined' && state.bars) || [];
    const b = bars[bars.length - 1];
    return b && isFinite(b.c) && b.c > 0 ? b.c : null;
  };

  /* ---------- dados: mesma fonte/rotas do módulo Paper ---------- */
  async function fetchDaily(ticker) {
    const inner = 'https://query1.finance.yahoo.com/v8/finance/chart/' +
      ticker + '.SA?interval=1d&range=5y&includePrePost=false';
    const routes = [
      WORKER + '/?url=' + encodeURIComponent(inner),
      'https://corsproxy.link/?' + encodeURIComponent(inner),
      'https://api.allorigins.win/raw?url=' + encodeURIComponent(inner)
    ];
    let lastErr = null;
    for (const url of routes) {
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 20000);
        const resp = await fetch(url, { signal: ctl.signal });
        clearTimeout(to);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return Core.barsFromYahoo(await resp.json());
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('sem dados');
  }

  async function ensurePaper(ticker) {
    if (!inScope(ticker)) { curTicker = ticker; curPaper = null;
      curError = null; return; }
    const hit = cache.get(ticker);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      curTicker = ticker; curPaper = hit.paper; curError = null;
      return;
    }
    if (loading && curTicker === ticker) return;
    loading = true;
    const wanted = ticker;
    try {
      const bars = await fetchDaily(ticker);
      const closed = Core.closedBars(bars, Date.now());
      const paper = Core.processTicker(ticker, closed);
      cache.set(ticker, { at: Date.now(), paper });
      if (typeof state !== 'undefined' && state.ticker === wanted) {
        curTicker = wanted; curPaper = paper; curError = null;
      }
    } catch (e) {
      if (typeof state !== 'undefined' && state.ticker === wanted) {
        curTicker = wanted; curPaper = null;
        curError = String(e.message || e);
      }
    } finally {
      loading = false;
      chipSig = '';
      if (typeof draw === 'function') draw();
    }
  }

  /* ---------- chip enxuto sobre o gráfico ---------- */
  function chipEl() {
    let el = document.getElementById('paperChip');
    if (el) return el;
    const wrap = document.getElementById('wrap');
    if (!wrap) return null;
    el = document.createElement('div');
    el.id = 'paperChip';
    el.setAttribute('role', 'status');
    wrap.appendChild(el);
    return el;
  }

  function scopeNote(ticker) {
    const m = META.get(ticker);
    if (scope(ticker) === 'oficial')
      return 'Universo oficial de 20 líquidos da validação.';
    return 'Modo exploração (189 líquidos' +
      (m ? ', vol. médio ~R$ ' + PG.fmt(m.v, 1) + ' mi/dia' : '') +
      '): a validação oficial segue só nos 20, regra congelada.' +
      (m && m.k === 'BDR' ? ' BDR carrega variação cambial embutida.' : '');
  }

  function renderChip() {
    const el = chipEl();
    if (!el) return;
    const ticker = typeof state !== 'undefined' ? state.ticker : null;
    if (!ticker || replayOn() || !inScope(ticker)) {
      el.hidden = true; chipSig = ''; return;
    }
    const price = lastPrice();
    const pt = curTicker === ticker ? PG.partial(curPaper, price) : null;
    const sig = [ticker, curTicker, curError, loading, expanded,
      curPaper && curPaper.open ? 'open' : curPaper && curPaper.pending
        ? 'pend' : 'none',
      pt ? pt.price.toFixed(2) : ''].join('|');
    if (sig === chipSig && !el.hidden) return;
    chipSig = sig;
    el.hidden = false;

    let head, body = '';
    if (curTicker !== ticker || (loading && !curPaper && !curError)) {
      head = '📝 Paper: carregando ' + esc(ticker) + '…';
    } else if (curError) {
      head = '📝 Paper: sem dados de ' + esc(ticker) +
        ' <button type="button" id="paperChipRetry">Tentar de novo</button>';
      body = 'Não consegui buscar os candles diários (' + esc(curError) +
        '). O gráfico segue normal; as linhas do paper voltam quando a ' +
        'fonte responder.';
    } else if (curPaper && curPaper.open) {
      const p = curPaper.open;
      const cls = pt && pt.r >= 0 ? 'pg-pos' : 'pg-neg';
      head = '📝 Paper ' + esc(ticker) + (pt
        ? ' <b class="' + cls + '">' + PG.fmtR(pt.r) + ' · ' +
          PG.fmtSigned(pt.pct, 1) + '%</b>' : ' posição aberta');
      body = 'Entrada ' + PG.fmt(p.entry) + ' (' + esc(p.entryDate) +
        ') · Stop ' + PG.fmt(p.stop) + ' · Alvo 2R ' + PG.fmt(p.target) +
        (pt ? '<br>Agora ' + PG.fmt(pt.price) + ' · R$ ' +
          PG.fmtSigned(pt.per10k, 0) + ' por R$ 10 mil (paper, simulação ' +
          'declarada, sem custos) · por ação R$ ' +
          PG.fmtSigned(pt.perShare) : '') +
        '<br>Delay ~15 min; parcial atualiza com o gráfico. Gestão ' +
        'oficial no candle diário fechado. ' + scopeNote(ticker);
    } else if (curPaper && curPaper.pending) {
      const p = curPaper.pending;
      head = '📝 Paper ' + esc(ticker) + ' <b class="pg-pend">sinal ' +
        'pendente</b>';
      body = 'Sinal no fecho de ' + esc(p.signalDate) + ' a ' +
        PG.fmt(p.signalClose) + ': entra na abertura do próximo pregão. ' +
        'Stop/alvo só depois da abertura (stop = abertura − 1,5×ATR de ' +
        PG.fmt(p.atr) + '), por isso só a linha do sinal. ' +
        scopeNote(ticker);
    } else {
      head = '📝 Paper ' + esc(ticker) + ': sem posição';
      body = 'Sem posição aberta nem sinal pendente no último fecho' +
        (curPaper && curPaper.lastDate
          ? ' (' + esc(curPaper.lastDate) + ')' : '') +
        '; por isso o gráfico fica sem linhas do paper. ' +
        scopeNote(ticker);
    }
    el.innerHTML = '<button type="button" id="paperChipHead" ' +
      'aria-expanded="' + expanded + '">' + head +
      '<span class="pg-chev">' + (expanded ? '▾' : '▸') + '</span></button>' +
      (expanded && body
        ? '<div id="paperChipBody">' + body + '</div>' : '');
    const hb = document.getElementById('paperChipHead');
    if (hb) hb.onclick = e => {
      if (e.target.id === 'paperChipRetry') return;
      expanded = !expanded; chipSig = ''; renderChip();
    };
    const rb = document.getElementById('paperChipRetry');
    if (rb) rb.onclick = () => { cache.delete(ticker); curError = null;
      chipSig = ''; ensurePaper(ticker); renderChip(); };
  }

  /* ---------- linhas no canvas (etiquetas à direita; as de
     Posições ficam à esquerda, sem sobrepor) ---------- */
  function drawPaperLines() {
    if (replayOn() || typeof geom === 'undefined' || !geom) return;
    const ticker = typeof state !== 'undefined' ? state.ticker : null;
    if (!ticker || curTicker !== ticker || !curPaper) return;
    const lines = PG.linesFor(curPaper, lastPrice());
    if (!lines.length) return;
    const light = document.body.classList.contains('chart-light');
    const labelBg = light ? 'rgba(255,255,255,.92)'
      : 'rgba(11,15,26,.88)';
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, geom.plotW, geom.priceH); ctx.clip();
    const placed = lines.map(l => {
      const y = geom.Y(l.price);
      const off = y < 0 || y > geom.priceH;
      return { ...l, y, off,
        ly: Math.max(11, Math.min(geom.priceH - 11, y)),
        text: off ? (y < 0 ? '▲ ' : '▼ ') + l.label : l.label };
    }).sort((a, b) => a.ly - b.ly);
    for (let i = 1; i < placed.length; i++)
      if (placed[i].ly - placed[i - 1].ly < 20)
        placed[i].ly = placed[i - 1].ly + 20;
    for (let i = placed.length - 1; i >= 0; i--) {
      placed[i].ly = Math.max(11,
        Math.min(geom.priceH - 11, placed[i].ly));
      if (i < placed.length - 1 && placed[i + 1].ly - placed[i].ly < 20)
        placed[i].ly = placed[i + 1].ly - 20;
    }
    ctx.font = '600 11px Inter,system-ui,sans-serif';
    ctx.textBaseline = 'middle';
    placed.forEach(l => {
      ctx.strokeStyle = l.color; ctx.lineWidth = 1.4;
      ctx.setLineDash(l.off ? [2, 4] : l.dash);
      const lineY = Math.max(0, Math.min(geom.priceH, l.y));
      ctx.beginPath();
      ctx.moveTo(0, lineY);
      ctx.lineTo(geom.plotW, lineY);
      ctx.stroke();
      ctx.setLineDash([]);
      let text = l.text;
      const maxW = Math.max(90, geom.plotW - 16);
      while (text.length > 8 && ctx.measureText(text).width + 14 > maxW)
        text = text.slice(0, -2);
      if (text !== l.text) text = text.trimEnd() + '…';
      const tw = ctx.measureText(text).width + 14;
      const lx = Math.max(4, geom.plotW - tw - 4);
      ctx.fillStyle = labelBg; ctx.strokeStyle = l.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx, l.ly - 9, tw, 18, 5);
      else ctx.rect(lx, l.ly - 9, tw, 18);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = l.color; ctx.textAlign = 'center';
      ctx.fillText(text, lx + tw / 2, l.ly + 0.5);
    });
    ctx.restore();
  }

  /* escala inclui entrada/stop/alvo (mesmo gancho das Posições) */
  if (typeof positionPriceLevels === 'function' &&
      !positionPriceLevels.__paperWrapped) {
    const origLevels = positionPriceLevels;
    const wrappedLevels = function () {
      const out = origLevels();
      if (!replayOn() && typeof state !== 'undefined' &&
          curTicker === state.ticker && curPaper)
        PG.levelsFor(curPaper).forEach(v => out.push(v));
      return out;
    };
    wrappedLevels.__paperWrapped = true;
    positionPriceLevels = wrappedLevels;
  }

  /* desenha junto das linhas de Posições, a cada draw() oficial
     (troca de papel/TF, zoom, arrasto e polling passam por aqui) */
  if (typeof drawPositionLines === 'function' &&
      !drawPositionLines.__paperWrapped) {
    const origDrawPos = drawPositionLines;
    const wrappedDraw = function () {
      const ticker = typeof state !== 'undefined' ? state.ticker : null;
      if (ticker && ticker !== curTicker) ensurePaper(ticker);
      origDrawPos();
      drawPaperLines();
      renderChip();
    };
    wrappedDraw.__paperWrapped = true;
    drawPositionLines = wrappedDraw;
  }

  /* papel inicial (draw pode rodar antes deste módulo carregar) */
  if (typeof state !== 'undefined' && state.ticker)
    ensurePaper(state.ticker);
  globalThis.PaperGrafico = { ensurePaper, renderChip,
    state: () => ({ ticker: curTicker, paper: curPaper,
      error: curError }) };
}
