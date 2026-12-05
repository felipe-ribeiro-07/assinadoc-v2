/**
 * Controller: Canvas
 * Gerencia o desenho de assinatura com Pointer Events (dedo, stylus e mouse),
 * suavização de traços, suporte a alta densidade (Retina/HiDPI) e múltiplos quadros sincronizados.
 */

const CanvasController = {
  _canvases: new Map(), // canvasId -> { canvas, ctx, hintEl, drawing, activePointerId, ro }
  _strokes: [], // Array of strokes; each stroke = [{ x, y, width }] normalized 0..1
  _currentStroke: null,
  _onDrawCb: null,
  _onClearCb: null,

  init(canvasId, { onDraw = null, onClear = null, hintId = 'canvasHint' } = {}) {
    if (onDraw) this._onDrawCb = onDraw;
    if (onClear) this._onClearCb = onClear;

    this.attachCanvas(canvasId, hintId);
    this._strokes = [];
    this._currentStroke = null;
    this._redrawAll();
    this._updateHints();
  },

  attachCanvas(canvasId, hintId = 'canvasHint') {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    if (this._canvases.has(canvasId)) {
      this._resizeCanvas(canvasId);
      return;
    }

    const ctx = canvas.getContext('2d');
    const hintEl = hintId ? document.getElementById(hintId) : null;
    const entry = {
      canvas,
      ctx,
      hintEl,
      drawing: false,
      activePointerId: null,
      ro: null,
    };

    this._canvases.set(canvasId, entry);
    this._resizeCanvas(canvasId);
    this._bindCanvasEvents(canvasId, entry);

    if (window.ResizeObserver) {
      entry.ro = new ResizeObserver(() => {
        this._resizeCanvas(canvasId);
      });
      entry.ro.observe(canvas);
    }
  },

  _resizeCanvas(canvasId) {
    const entry = this._canvases.get(canvasId);
    if (!entry) return;
    const { canvas } = entry;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      this._renderEntry(entry);
    }
  },

  _bindCanvasEvents(canvasId, entry) {
    const { canvas } = entry;

    const toNormPoint = (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
      return { x, y, p: pressure };
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.cancelable) e.preventDefault();
      this._resizeCanvas(canvasId);

      entry.drawing = true;
      entry.activePointerId = e.pointerId;
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch {}
      }

      const pt = toNormPoint(e);
      this._currentStroke = [pt];
      this._strokes.push(this._currentStroke);
      this._updateHints();
      this._redrawAll();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!entry.drawing || entry.activePointerId !== e.pointerId || !this._currentStroke) return;
      if (e.cancelable) e.preventDefault();

      const pt = toNormPoint(e);
      const prev = this._currentStroke[this._currentStroke.length - 1];
      const dx = pt.x - prev.x;
      const dy = pt.y - prev.y;
      if (dx * dx + dy * dy < 0.000015) return;

      this._currentStroke.push(pt);
      this._redrawAll();
      if (this._onDrawCb) this._onDrawCb();
    });

    const finishStroke = (e) => {
      if (!entry.drawing || entry.activePointerId !== e.pointerId) return;
      entry.drawing = false;
      entry.activePointerId = null;
      if (canvas.releasePointerCapture) {
        try { canvas.releasePointerCapture(e.pointerId); } catch {}
      }

      if (this._currentStroke && this._currentStroke.length === 1) {
        // Ensure a single tap draws a clean dot
        const p0 = this._currentStroke[0];
        this._currentStroke.push({ x: Math.min(1, p0.x + 0.002), y: p0.y, p: p0.p });
        this._redrawAll();
      }
      this._currentStroke = null;
      if (this._onDrawCb) this._onDrawCb();
    };

    canvas.addEventListener('pointerup', finishStroke);
    canvas.addEventListener('pointercancel', finishStroke);
  },

  _renderStrokeOnCtx(ctx, stroke, width, height) {
    if (!stroke || stroke.length === 0) return;

    const baseWidth = Math.max(2, Math.min(width, height) * 0.014);
    ctx.strokeStyle = '#111111';
    ctx.fillStyle = '#111111';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.length === 1) {
      const p = stroke[0];
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * height, baseWidth * 0.6, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    ctx.beginPath();
    const p0 = stroke[0];
    ctx.moveTo(p0.x * width, p0.y * height);

    for (let i = 1; i < stroke.length - 1; i++) {
      const curr = stroke[i];
      const next = stroke[i + 1];
      const midX = ((curr.x + next.x) / 2) * width;
      const midY = ((curr.y + next.y) / 2) * height;
      ctx.lineWidth = baseWidth * (0.75 + (curr.p || 0.5) * 0.5);
      ctx.quadraticCurveTo(curr.x * width, curr.y * height, midX, midY);
    }

    const last = stroke[stroke.length - 1];
    ctx.lineWidth = baseWidth * (0.75 + (last.p || 0.5) * 0.5);
    ctx.lineTo(last.x * width, last.y * height);
    ctx.stroke();
  },

  _renderEntry(entry) {
    const { canvas, ctx } = entry;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of this._strokes) {
      this._renderStrokeOnCtx(ctx, stroke, canvas.width, canvas.height);
    }
  },

  _redrawAll() {
    for (const entry of this._canvases.values()) {
      this._renderEntry(entry);
    }
  },

  _updateHints() {
    const has = this.hasStroke();
    for (const entry of this._canvases.values()) {
      if (entry.hintEl) {
        entry.hintEl.style.opacity = has ? '0' : '1';
      }
    }
  },

  hasStroke() {
    return this._strokes.length > 0;
  },

  undoStroke() {
    if (this._strokes.length === 0) return false;
    this._strokes.pop();
    this._redrawAll();
    this._updateHints();
    if (this.hasStroke()) {
      if (this._onDrawCb) this._onDrawCb();
    } else if (this._onClearCb) {
      this._onClearCb();
    }
    return true;
  },

  clear() {
    this._strokes = [];
    this._currentStroke = null;
    this._redrawAll();
    this._updateHints();
    if (this._onClearCb) this._onClearCb();
  },

  refreshAll() {
    for (const canvasId of this._canvases.keys()) {
      this._resizeCanvas(canvasId);
    }
    this._redrawAll();
    this._updateHints();
  },

  getDataURL() {
    if (!this.hasStroke()) return null;

    // Export at consistent crisp high resolution regardless of screen size
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = 800;
    exportCanvas.height = 320;
    const ctx = exportCanvas.getContext('2d');
    for (const stroke of this._strokes) {
      this._renderStrokeOnCtx(ctx, stroke, exportCanvas.width, exportCanvas.height);
    }
    return exportCanvas.toDataURL('image/png');
  },
};

export default CanvasController;
