/* Boleta paper: posição simulada local, sem corretora e sem ordem real.
   Compra/venda a mercado pelo último preço (delay ~15 min declarado na
   tela). Sem venda a descoberto nesta fase: vender exige posição. */
import { escHtml, fmtPct, fmtPrice, loadJSON, saveJSON } from './state.js';

export function createPaper() {
  return { cash: 100000, positions: {}, trades: [], realized: 0 };
}
export const loadPaper = () => {
  const p = loadJSON('boleta-paper', null);
  return p && typeof p.cash === 'number' ? { ...createPaper(), ...p } : createPaper();
};
export const savePaper = (paper) => saveJSON('boleta-paper', paper);

/* Aplica operação; retorna {paper} novo ou {error}. Não muta a entrada. */
export function applyTrade(paper, { ticker, side, qty, price, ts = Date.now() }) {
  qty = Math.floor(+qty); price = +price;
  if (!ticker || !['buy', 'sell'].includes(side)) return { error: 'operação inválida' };
  if (!(qty > 0)) return { error: 'quantidade deve ser positiva' };
  if (!(price > 0) || !isFinite(price)) return { error: 'sem preço válido (delay) para operar' };
  const next = JSON.parse(JSON.stringify(paper));
  const pos = next.positions[ticker] || { qty: 0, avg: 0 };
  if (side === 'buy') {
    const cost = qty * price;
    if (cost > next.cash) return { error: 'caixa paper insuficiente para a compra' };
    pos.avg = pos.qty ? (pos.avg * pos.qty + cost) / (pos.qty + qty) : price;
    pos.qty += qty; next.cash -= cost;
  } else {
    if (qty > pos.qty) return { error: 'venda maior que a posição (sem short nesta fase)' };
    next.realized += (price - pos.avg) * qty;
    next.cash += qty * price;
    pos.qty -= qty;
    if (!pos.qty) pos.avg = 0;
  }
  if (pos.qty) next.positions[ticker] = pos; else delete next.positions[ticker];
  next.trades.unshift({ ticker, side, qty, price, ts });
  next.trades = next.trades.slice(0, 100);
  return { paper: next };
}

export function positionSummary(paper, ticker, lastPrice) {
  const pos = paper.positions[ticker];
  if (!pos || !pos.qty) return null;
  const pnl = lastPrice != null ? (lastPrice - pos.avg) * pos.qty : null;
  return { qty: pos.qty, avg: pos.avg, pnl,
           pnlPct: lastPrice != null && pos.avg ? (lastPrice / pos.avg - 1) * 100 : null };
}
export function equity(paper, prices = {}) {
  let total = paper.cash;
  for (const [ticker, pos] of Object.entries(paper.positions))
    total += pos.qty * (prices[ticker] ?? pos.avg);
  return total;
}

/* Render (DOM). ctx: {ticker, lastPrice}; callbacks {onTrade(side,qty), onReset}. */
export function renderBoleta(container, paper, ctx, callbacks) {
  const pos = positionSummary(paper, ctx.ticker, ctx.lastPrice);
  const eq = equity(paper, { [ctx.ticker]: ctx.lastPrice });
  const posRows = Object.entries(paper.positions).map(([t, p]) =>
    `<li><strong>${escHtml(t)}</strong> ${p.qty} × R$ ${fmtPrice(p.avg)}</li>`).join('');
  const tradeRows = paper.trades.slice(0, 12).map((t) =>
    `<li>${t.side === 'buy' ? 'Compra' : 'Venda'} ${t.qty} ${escHtml(t.ticker)} a R$ ${fmtPrice(t.price)}</li>`).join('');
  container.innerHTML = `
    <p class="paper-warn">Paper local — nenhuma ordem real é enviada.
      Preço de referência com delay ~15 min.</p>
    <div class="boleta-quote"><strong>${escHtml(ctx.ticker)}</strong>
      <span>R$ ${fmtPrice(ctx.lastPrice)}</span></div>
    <label class="field">Quantidade
      <input id="boletaQty" type="number" min="1" step="100" value="100" inputmode="numeric"></label>
    <div class="boleta-actions">
      <button type="button" class="btn buy" id="boletaBuy">Comprar</button>
      <button type="button" class="btn sell" id="boletaSell">Vender</button>
    </div>
    <p class="boleta-msg" id="boletaMsg" role="status"></p>
    <dl class="boleta-stats">
      <div><dt>Caixa</dt><dd>R$ ${fmtPrice(paper.cash)}</dd></div>
      <div><dt>Patrimônio*</dt><dd>R$ ${fmtPrice(eq)}</dd></div>
      <div><dt>Realizado</dt><dd>R$ ${fmtPrice(paper.realized)}</dd></div>
      <div><dt>Posição ${escHtml(ctx.ticker)}</dt><dd>${pos
        ? `${pos.qty} × R$ ${fmtPrice(pos.avg)} · <span class="${pos.pnl >= 0 ? 'up' : 'down'}">R$ ${fmtPrice(pos.pnl)} (${fmtPct(pos.pnlPct)})</span>`
        : 'sem posição'}</dd></div>
    </dl>
    ${posRows ? `<h4>Posições</h4><ul class="plain-list">${posRows}</ul>` : ''}
    ${tradeRows ? `<h4>Operações paper</h4><ul class="plain-list">${tradeRows}</ul>` : ''}
    <button type="button" class="btn ghost" id="boletaReset">Zerar paper (R$ 100.000)</button>
    <p class="muted">* Outras posições avaliadas pelo preço médio até abrir o papel.</p>`;
  const qty = () => container.querySelector('#boletaQty').value;
  container.querySelector('#boletaBuy').onclick = () => callbacks.onTrade('buy', qty());
  container.querySelector('#boletaSell').onclick = () => callbacks.onTrade('sell', qty());
  container.querySelector('#boletaReset').onclick = () => callbacks.onReset();
}
export function boletaMessage(container, text, isError = false) {
  const el = container.querySelector('#boletaMsg');
  if (el) { el.textContent = text; el.className = 'boleta-msg' + (isError ? ' err' : ' ok'); }
}
