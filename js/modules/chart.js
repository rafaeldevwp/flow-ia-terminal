/* Gráfico (canvas): candles, escalas, pan/zoom/pinça, crosshair,
   painéis inferiores (volume/RSI/MACD) e interação com desenhos.
   Não busca dado: recebe candles prontos via setData(). */
import { createDrawing, hitTest, moveDrawing, movePoint, renderDrawings } from './drawings.js';
import { IND_TYPES, instanceLabel } from './indicators.js';
import { fmtDateTime, fmtPrice, tfStep } from './state.js';

const AXIS_W = 64, AXIS_H = 22;
const COLORS = { bg: '#0b1220', grid: 'rgba(148,163,184,.14)', text: '#8a94a6',
  up: '#16c784', down: '#ff3b5c', cross: 'rgba(226,232,240,.45)' };

/* Índice fracionário de um instante t (interpola entre candles). */
export function timeToIndex(bars, t, stepSec) {
  if (!bars.length) return 0;
  if (t <= bars[0].t) return (t - bars[0].t) / stepSec;
  const last = bars[bars.length - 1];
  if (t >= last.t) return bars.length - 1 + (t - last.t) / stepSec;
  let lo = 0, hi = bars.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; (bars[mid].t <= t ? lo = mid : hi = mid); }
  const span = bars[hi].t - bars[lo].t || stepSec;
  return lo + (t - bars[lo].t) / span;
}
export function indexToTime(bars, idx, stepSec) {
  if (!bars.length) return 0;
  const i = Math.max(0, Math.min(bars.length - 1, Math.round(idx)));
  return bars[i].t + Math.round((idx - i) * stepSec);
}

export class Chart {
  /* callbacks: onCrosshair(bar|null, index), onDrawingsChange(list),
     onSelectDrawing(id|null) */
  constructor(canvas, state, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.state = state;
    this.cb = callbacks;
    this.indCalc = new Map();
    this.crossPos = null;
    this.preview = null;
    this.pendingPoint = null;
    this.pointers = new Map();
    this.drag = null;
    this.pinch = null;
    this._bind();
    this.resize();
  }

  setData(indCalc) {
    if (indCalc) this.indCalc = indCalc;
    this.draw();
  }
  resetView() {
    const n = this.state.bars.length;
    this.state.view = { end: n, count: Math.min(120, Math.max(10, n)) };
    this.draw();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    this.w = Math.max(280, rect.width); this.h = Math.max(240, rect.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  /* Janela visível + layout dos painéis. */
  layout() {
    const { bars, view, indicators } = this.state;
    const count = Math.max(5, Math.min(view.count, Math.max(5, bars.length)));
    const end = Math.max(count, Math.min(bars.length, view.end));
    const start = Math.max(0, end - count);
    const plotW = this.w - AXIS_W;
    const subTypes = [];
    for (const inst of indicators || []) {
      if (!inst.visible) continue;
      const panel = IND_TYPES[inst.type].panel;
      if (panel !== 'price' && !subTypes.includes(panel)) subTypes.push(panel);
    }
    const subH = subTypes.length ? Math.min(110, Math.max(56, this.h * 0.16)) : 0;
    const mainH = this.h - AXIS_H - subH * subTypes.length;
    const panels = subTypes.map((type, i) => ({
      type, y: mainH + i * subH, h: subH,
      instances: (indicators || []).filter(
        (inst) => inst.visible && IND_TYPES[inst.type].panel === type),
    }));
    let min = Infinity, max = -Infinity;
    for (let i = Math.floor(start); i < Math.ceil(end) && i < bars.length; i++) {
      min = Math.min(min, bars[i].l); max = Math.max(max, bars[i].h);
    }
    if (!isFinite(min)) { min = 0; max = 1; }
    const pad = (max - min || 1) * 0.07;
    return { start, end, count, plotW, mainH, panels, min: min - pad, max: max + pad };
  }

  geom(L = this.layout()) {
    const step = tfStep(this.state.tf);
    const xIdx = (idx) => ((idx - L.start + 0.5) / L.count) * L.plotW;
    const yPrice = (p) => L.mainH - ((p - L.min) / (L.max - L.min)) * L.mainH;
    return {
      width: L.plotW, xIdx, yPrice,
      x: (t) => xIdx(timeToIndex(this.state.bars, t, step)),
      y: yPrice,
      idxAt: (px) => L.start + (px / L.plotW) * L.count - 0.5,
      priceAt: (py) => L.min + ((L.mainH - py) / L.mainH) * (L.max - L.min),
    };
  }

  draw() {
    const { ctx, state } = this;
    const bars = state.bars;
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, this.w, this.h);
    if (!bars.length) {
      ctx.fillStyle = COLORS.text; ctx.font = '14px system-ui, sans-serif';
      ctx.fillText('Sem candles reais para este papel/TF.', 16, 32);
      return;
    }
    const L = this.layout(), g = this.geom(L);
    const bw = Math.max(1, (L.plotW / L.count) * 0.68);

    /* grade + eixo de preço */
    ctx.font = '11px system-ui, sans-serif';
    for (let i = 0; i <= 5; i++) {
      const p = L.min + ((L.max - L.min) * i) / 5, y = g.y(p);
      ctx.strokeStyle = COLORS.grid;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(L.plotW, y); ctx.stroke();
      ctx.fillStyle = COLORS.text;
      ctx.fillText(fmtPrice(p), L.plotW + 6, y + 3);
    }
    /* eixo de tempo */
    const ticks = Math.max(2, Math.floor(L.plotW / 110));
    for (let i = 0; i <= ticks; i++) {
      const idx = Math.round(L.start + (L.count * i) / ticks);
      const bar = bars[Math.min(bars.length - 1, Math.max(0, idx))];
      if (!bar) continue;
      ctx.fillStyle = COLORS.text;
      ctx.fillText(fmtDateTime(bar.t), Math.min(L.plotW - 74, g.xIdx(idx) - 30), this.h - 6);
    }

    /* candles */
    for (let i = Math.floor(L.start); i < Math.ceil(L.end) && i < bars.length; i++) {
      const b = bars[i], x = g.xIdx(i), up = b.c >= b.o;
      ctx.strokeStyle = ctx.fillStyle = up ? COLORS.up : COLORS.down;
      ctx.beginPath(); ctx.moveTo(x, g.y(b.h)); ctx.lineTo(x, g.y(b.l)); ctx.stroke();
      const yO = g.y(b.o), yC = g.y(b.c);
      ctx.fillRect(x - bw / 2, Math.min(yO, yC), bw, Math.max(1, Math.abs(yC - yO)));
    }

    /* indicadores sobre o preço */
    for (const inst of state.indicators || []) {
      if (!inst.visible || IND_TYPES[inst.type].panel !== 'price') continue;
      const calc = this.indCalc.get(inst.uid);
      if (!calc) continue;
      calc.lines.forEach((line, li) => {
        ctx.strokeStyle = line.color || inst.params.color || '#f5c542';
        ctx.lineWidth = li === 1 && calc.lines.length === 3 ? 1 : 1.4;
        ctx.beginPath(); let pen = false;
        for (let i = Math.floor(L.start); i < Math.ceil(L.end) && i < bars.length; i++) {
          const v = line.values[i];
          if (v == null) { pen = false; continue; }
          const x = g.xIdx(i), y = g.y(v);
          pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true;
        }
        ctx.stroke();
      });
    }

    /* último preço */
    const last = bars[bars.length - 1];
    ctx.strokeStyle = 'rgba(245,197,66,.55)'; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(0, g.y(last.c)); ctx.lineTo(L.plotW, g.y(last.c)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f5c542';
    ctx.fillText(fmtPrice(last.c), L.plotW + 6, g.y(last.c) + 3);

    /* desenhos */
    renderDrawings(ctx, state.drawings, g, {
      selectedId: state.selectedDrawingId, preview: this.preview,
      stepSec: tfStep(state.tf),
    });

    /* painéis inferiores */
    for (const panel of L.panels) this._drawPanel(panel, L, g, bw);

    /* crosshair */
    if (this.crossPos && state.cross >= 0 && bars[state.cross]) {
      const x = g.xIdx(state.cross), y = this.crossPos.y;
      ctx.strokeStyle = COLORS.cross; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.h - AXIS_H); ctx.stroke();
      if (y < L.mainH) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(L.plotW, y); ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(fmtPrice(g.priceAt(y)), L.plotW + 6, y + 3);
      }
      ctx.setLineDash([]);
    }
  }

  _drawPanel(panel, L, g, bw) {
    const { ctx, state } = this;
    const bars = state.bars;
    ctx.strokeStyle = COLORS.grid;
    ctx.beginPath(); ctx.moveTo(0, panel.y); ctx.lineTo(L.plotW, panel.y); ctx.stroke();
    let min = Infinity, max = -Infinity;
    const series = [];
    for (const inst of panel.instances) {
      const calc = this.indCalc.get(inst.uid);
      if (!calc) continue;
      series.push({ inst, calc });
      const scan = (arr) => { if (!arr) return;
        for (let i = Math.floor(L.start); i < Math.ceil(L.end) && i < bars.length; i++)
          if (arr[i] != null) { min = Math.min(min, arr[i]); max = Math.max(max, arr[i]); } };
      scan(calc.bars); scan(calc.hist);
      calc.lines.forEach((l) => scan(l.values));
      (calc.guides || []).forEach((v) => { min = Math.min(min, v); max = Math.max(max, v); });
    }
    if (!isFinite(min)) return;
    if (panel.type === 'vol') min = 0;
    const pad = (max - min || 1) * 0.08; min -= panel.type === 'vol' ? 0 : pad; max += pad;
    const y = (v) => panel.y + panel.h - ((v - min) / (max - min)) * panel.h;
    ctx.font = '11px system-ui, sans-serif';
    series.forEach(({ inst, calc }, si) => {
      ctx.fillStyle = inst.params.color || COLORS.text;
      ctx.fillText(instanceLabel(inst), 6 + si * 130, panel.y + 13);
      if (calc.bars) for (let i = Math.floor(L.start); i < Math.ceil(L.end) && i < bars.length; i++) {
        ctx.fillStyle = bars[i].c >= bars[i].o ? 'rgba(22,199,132,.55)' : 'rgba(255,59,92,.55)';
        ctx.fillRect(g.xIdx(i) - bw / 2, y(calc.bars[i]), bw, panel.y + panel.h - y(calc.bars[i]));
      }
      if (calc.hist) for (let i = Math.floor(L.start); i < Math.ceil(L.end) && i < bars.length; i++) {
        if (calc.hist[i] == null) continue;
        ctx.fillStyle = calc.hist[i] >= 0 ? 'rgba(22,199,132,.6)' : 'rgba(255,59,92,.6)';
        ctx.fillRect(g.xIdx(i) - bw / 2, Math.min(y(0), y(calc.hist[i])), bw,
                     Math.max(1, Math.abs(y(calc.hist[i]) - y(0))));
      }
      (calc.guides || []).forEach((v) => {
        ctx.strokeStyle = COLORS.grid; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(0, y(v)); ctx.lineTo(L.plotW, y(v)); ctx.stroke();
        ctx.setLineDash([]);
      });
      calc.lines.forEach((line) => {
        ctx.strokeStyle = line.color || inst.params.color || '#8a94a6';
        ctx.lineWidth = 1.3; ctx.beginPath(); let pen = false;
        for (let i = Math.floor(L.start); i < Math.ceil(L.end) && i < bars.length; i++) {
          const v = line.values[i];
          if (v == null) { pen = false; continue; }
          pen ? ctx.lineTo(g.xIdx(i), y(v)) : ctx.moveTo(g.xIdx(i), y(v)); pen = true;
        }
        ctx.stroke();
      });
    });
    ctx.fillStyle = COLORS.text;
    ctx.fillText(panel.type === 'vol' ? '' : max.toFixed(panel.type === 'rsi' ? 0 : 2),
                 L.plotW + 6, panel.y + 12);
  }

  _pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  _pointAt(pos, g) {
    return { t: indexToTime(this.state.bars, g.idxAt(pos.x), tfStep(this.state.tf)),
             p: g.priceAt(pos.y) };
  }
  _setCross(pos) {
    const L = this.layout(), g = this.geom(L);
    const idx = Math.round(g.idxAt(pos.x));
    const clamped = Math.max(0, Math.min(this.state.bars.length - 1, idx));
    this.state.cross = pos.x <= L.plotW ? clamped : -1;
    this.crossPos = pos;
    this.cb.onCrosshair?.(this.state.cross >= 0 ? this.state.bars[this.state.cross] : null,
                         this.state.cross);
  }

  _bind() {
    const el = this.canvas;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      const pos = this._pos(e);
      this.pointers.set(e.pointerId, pos);
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y),
                       count: this.state.view.count, end: this.state.view.end };
        this.drag = null; return;
      }
      const L = this.layout(), g = this.geom(L);
      if (this.state.tool !== 'cursor' && pos.y < L.mainH) {
        const point = this._pointAt(pos, g);
        if (this.pendingPoint) {
          this._commitDrawing([this.pendingPoint, point]);
          this.pendingPoint = null; this.preview = null;
        } else if (this.state.tool === 'hline') {
          this._commitDrawing([point]);
        } else {
          this.drag = { kind: 'draw', start: point, startPos: pos, moved: false };
          this.preview = createDrawing(this.state.tool, [point, point]);
        }
        this.draw(); return;
      }
      /* cursor: desenho selecionável/arrastável ou pan */
      const hit = [...this.state.drawings].reverse()
        .map((d) => ({ d, hit: hitTest(d, pos.x, pos.y, g) })).find((x) => x.hit);
      if (hit && pos.y < L.mainH) {
        this.state.selectedDrawingId = hit.d.id;
        this.cb.onSelectDrawing?.(hit.d.id);
        this.drag = { kind: hit.hit.part === 'point' ? 'draw-point' : 'draw-body',
          id: hit.d.id, index: hit.hit.index, start: this._pointAt(pos, g),
          original: JSON.parse(JSON.stringify(hit.d)) };
      } else {
        if (this.state.selectedDrawingId) {
          this.state.selectedDrawingId = null;
          this.cb.onSelectDrawing?.(null);
        }
        this.drag = { kind: 'pan', startPos: pos,
          end: this.state.view.end, count: this.state.view.count };
      }
      this._setCross(pos); this.draw();
    });

    el.addEventListener('pointermove', (e) => {
      const pos = this._pos(e);
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, pos);
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const n = this.state.bars.length;
        this.state.view.count = Math.max(10, Math.min(n, this.pinch.count * (this.pinch.dist / dist)));
        this.state.view.end = Math.min(n, Math.max(this.state.view.count, this.pinch.end));
        this.draw(); return;
      }
      const L = this.layout(), g = this.geom(L);
      if (this.drag?.kind === 'draw') {
        const point = this._pointAt(pos, g);
        if (Math.hypot(pos.x - this.drag.startPos.x, pos.y - this.drag.startPos.y) > 4)
          this.drag.moved = true;
        this.preview = createDrawing(this.state.tool, [this.drag.start, point]);
        this.preview.id = 'preview';
      } else if (this.pendingPoint && this.state.tool !== 'cursor') {
        this.preview = createDrawing(this.state.tool,
          [this.pendingPoint, this._pointAt(pos, g)]);
        this.preview.id = 'preview';
      } else if (this.drag?.kind === 'pan') {
        const dxBars = ((pos.x - this.drag.startPos.x) / L.plotW) * this.drag.count;
        const n = this.state.bars.length;
        this.state.view.end = Math.max(this.drag.count,
          Math.min(n + this.drag.count * 0.25, this.drag.end - dxBars));
      } else if (this.drag?.kind === 'draw-body' || this.drag?.kind === 'draw-point') {
        const point = this._pointAt(pos, g);
        const list = this.state.drawings.map((d) => {
          if (d.id !== this.drag.id) return d;
          return this.drag.kind === 'draw-point'
            ? movePoint(this.drag.original, this.drag.index, point)
            : moveDrawing(this.drag.original,
                point.t - this.drag.start.t, point.p - this.drag.start.p);
        });
        this.state.drawings = list;
      }
      this._setCross(pos); this.draw();
    });

    const up = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.drag?.kind === 'draw') {
        if (this.drag.moved && this.preview) {
          this._commitDrawing(this.preview.points);
          this.preview = null;
        } else {
          /* clique sem arrastar: aguarda o segundo ponto */
          this.pendingPoint = this.drag.start;
        }
      }
      if (this.drag?.kind === 'draw-body' || this.drag?.kind === 'draw-point')
        this.cb.onDrawingsChange?.(this.state.drawings);
      this.drag = null;
      this.draw();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => {
      if (!this.drag) { this.crossPos = null; this.state.cross = -1;
        this.cb.onCrosshair?.(null, -1); this.draw(); }
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const pos = this._pos(e), L = this.layout(), g = this.geom(L);
      const idx = g.idxAt(pos.x);
      const factor = e.deltaY > 0 ? 1.15 : 0.87;
      const n = this.state.bars.length;
      const count = Math.max(10, Math.min(Math.max(10, n), this.state.view.count * factor));
      const frac = L.count ? (idx - L.start) / L.count : 0.5;
      this.state.view.count = count;
      this.state.view.end = Math.max(count,
        Math.min(n + count * 0.25, idx + count * (1 - frac) - 0.5));
      this.draw();
    }, { passive: false });
    el.addEventListener('dblclick', () => this.resetView());
  }

  _commitDrawing(points) {
    const d = createDrawing(this.state.tool, points);
    this.state.drawings = [...this.state.drawings, d];
    this.state.selectedDrawingId = d.id;
    this.cb.onSelectDrawing?.(d.id);
    this.cb.onDrawingsChange?.(this.state.drawings);
  }
  cancelPending() { this.pendingPoint = null; this.preview = null; this.draw(); }
}
