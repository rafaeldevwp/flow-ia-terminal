/* Desenhos essenciais: tendência, horizontal, retângulo, Fibonacci
   (retração) e medida. Geometria pura em coordenadas de dados
   (ponto = {t: epoch seg, p: preço}); render e hit-test recebem as
   conversões x(t)/y(p) do gráfico. Persistência por papel+TF. */
import { loadJSON, saveJSON } from './state.js';

export const DRAW_TYPES = {
  trend: { label: 'Linha de tendência', points: 2 },
  hline: { label: 'Linha horizontal', points: 1 },
  rect: { label: 'Retângulo', points: 2 },
  fib: { label: 'Fibonacci (retração)', points: 2 },
  measure: { label: 'Medida', points: 2 },
};
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

let seq = 0;
export function createDrawing(type, points, color = '#f5c542') {
  if (!DRAW_TYPES[type]) throw new Error('desenho desconhecido: ' + type);
  return { id: 'd' + (++seq) + Date.now().toString(36), type,
           points: points.map((pt) => ({ t: pt.t, p: pt.p })), color };
}

/* Níveis de preço da retração entre os dois pontos (a -> b). */
export function fibPrices(d) {
  const [a, b] = d.points;
  return FIB_LEVELS.map((level) => ({ level, price: a.p + (b.p - a.p) * level }));
}

export function measureInfo(d, stepSec = 3600) {
  const [a, b] = d.points;
  const diff = b.p - a.p;
  return {
    diff, pct: a.p ? (diff / a.p) * 100 : 0,
    bars: Math.round(Math.abs(b.t - a.t) / stepSec),
  };
}

export function moveDrawing(d, dt, dp) {
  return { ...d, points: d.points.map((pt) => ({ t: pt.t + dt, p: pt.p + dp })) };
}
export function movePoint(d, idx, point) {
  const points = d.points.slice();
  points[idx] = { t: point.t, p: point.p };
  return { ...d, points };
}

const distToSegment = (px, py, x1, y1, x2, y2) => {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  const u = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + u * dx), py - (y1 + u * dy));
};

/* geom: {x(t)->px, y(p)->py, width}. Retorna {part:'point',index} |
   {part:'body'} | null. Tolerância em px. */
export function hitTest(d, px, py, geom, tol = 7) {
  const pts = d.points.map((pt) => ({ x: geom.x(pt.t), y: geom.y(pt.p) }));
  for (let i = 0; i < pts.length; i++)
    if (Math.hypot(px - pts[i].x, py - pts[i].y) <= tol + 3)
      return { part: 'point', index: i };
  if (d.type === 'hline')
    return Math.abs(py - pts[0].y) <= tol ? { part: 'body' } : null;
  if (pts.length < 2) return null;
  if (d.type === 'rect') {
    const [a, b] = pts;
    const inX = px >= Math.min(a.x, b.x) - tol && px <= Math.max(a.x, b.x) + tol;
    const inY = py >= Math.min(a.y, b.y) - tol && py <= Math.max(a.y, b.y) + tol;
    const onEdge = inX && inY &&
      (Math.abs(px - a.x) <= tol || Math.abs(px - b.x) <= tol ||
       Math.abs(py - a.y) <= tol || Math.abs(py - b.y) <= tol);
    return onEdge ? { part: 'body' } : null;
  }
  if (d.type === 'fib') {
    const x1 = Math.min(pts[0].x, pts[1].x), x2 = Math.max(pts[0].x, pts[1].x);
    if (px < x1 - tol || px > x2 + tol) return null;
    return fibPrices(d).some(({ price }) => Math.abs(py - geom.y(price)) <= tol)
      ? { part: 'body' } : null;
  }
  return distToSegment(px, py, pts[0].x, pts[0].y, pts[1].x, pts[1].y) <= tol
    ? { part: 'body' } : null;
}

export function renderDrawings(ctx, drawings, geom, opts = {}) {
  const { selectedId = null, preview = null, stepSec = 3600 } = opts;
  const all = preview ? [...drawings, preview] : drawings;
  for (const d of all) {
    const sel = d.id === selectedId || d === preview;
    ctx.save();
    ctx.strokeStyle = d.color || '#f5c542';
    ctx.fillStyle = d.color || '#f5c542';
    ctx.lineWidth = sel ? 2 : 1.4;
    ctx.font = '11px system-ui, sans-serif';
    const pts = d.points.map((pt) => ({ x: geom.x(pt.t), y: geom.y(pt.p) }));
    if (d.type === 'hline') {
      ctx.beginPath(); ctx.moveTo(0, pts[0].y); ctx.lineTo(geom.width, pts[0].y); ctx.stroke();
      ctx.fillText(d.points[0].p.toFixed(2).replace('.', ','), 6, pts[0].y - 4);
    } else if (pts.length >= 2) {
      const [a, b] = pts;
      if (d.type === 'trend' || d.type === 'measure') {
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      if (d.type === 'rect') {
        ctx.globalAlpha = 0.12;
        ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y),
                     Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        ctx.globalAlpha = 1;
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y),
                       Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      }
      if (d.type === 'fib') {
        const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
        for (const { level, price } of fibPrices(d)) {
          const y = geom.y(price);
          ctx.globalAlpha = level === 0 || level === 1 ? 0.9 : 0.55;
          ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.fillText((level * 100).toFixed(1).replace('.', ',') + '%  ' +
                       price.toFixed(2).replace('.', ','), x2 + 5, y + 3);
        }
      }
      if (d.type === 'measure') {
        const m = measureInfo(d, stepSec);
        const txt = (m.diff >= 0 ? '+' : '') + m.diff.toFixed(2).replace('.', ',') +
          ' (' + (m.pct >= 0 ? '+' : '') + m.pct.toFixed(2).replace('.', ',') +
          '%) · ' + m.bars + ' candles';
        ctx.fillText(txt, Math.min(a.x, b.x), Math.min(a.y, b.y) - 6);
      }
    }
    if (sel) for (const pt of pts) {
      ctx.beginPath(); ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#0b1220'; ctx.fill();
      ctx.strokeStyle = d.color || '#f5c542'; ctx.stroke();
    }
    ctx.restore();
  }
}

const key = (ticker, tf) => 'desenhos:' + ticker + ':' + tf;
export function loadDrawings(ticker, tf) {
  const list = loadJSON(key(ticker, tf), []);
  return Array.isArray(list) ? list.filter((d) => DRAW_TYPES[d.type] && Array.isArray(d.points)) : [];
}
export const saveDrawings = (ticker, tf, list) => saveJSON(key(ticker, tf), list);
