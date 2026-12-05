/**
 * Controller: Canvas
 * Gerencia o canvas de desenho de assinatura.
 */

const CanvasController = {
  _canvas: null,
  _ctx: null,
  _drawing: false,
  _hasStroke: false,
  _onDrawCb: null,
  _onClearCb: null,
  _eventsBound: false,

  init(canvasId, { onDraw = null, onClear = null } = {}) {
    this._canvas = document.getElementById(canvasId);
    if (!this._canvas) return;
    this._ctx = this._canvas.getContext('2d');
    this._hasStroke = false;
    this._onDrawCb = onDraw;
    this._onClearCb = onClear;
    if (!this._eventsBound) {
      this._setupEvents();
      this._eventsBound = true;
    }
    this._styleCtx();
  },

  _styleCtx() {
    this._ctx.strokeStyle = '#111111';
    this._ctx.lineWidth = 2.5;
    this._ctx.lineCap = 'round';
    this._ctx.lineJoin = 'round';
    this._ctx.clearRect(0, 0, this._canvas.width, this._canvas.height);
  },

  _setupEvents() {
    const c = this._canvas;

    // Mouse
    c.addEventListener('mousedown', (e) => { this._drawing = true; this._start(e); });
    c.addEventListener('mousemove', (e) => { if (this._drawing) this._draw(e); });
    window.addEventListener('mouseup', () => {
      if (!this._drawing) return;
      this._drawing = false;
      this._ctx.beginPath();
    });
    c.addEventListener('mouseleave', () => { this._ctx.beginPath(); });

    // Touch
    c.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this._drawing = true;
      this._start(e.touches[0]);
    }, { passive: false });
    c.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (this._drawing) this._draw(e.touches[0]);
    }, { passive: false });
    c.addEventListener('touchend', () => { this._drawing = false; this._ctx.beginPath(); });
  },

  _getPos(e) {
    const rect = this._canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (this._canvas.width / rect.width),
      y: (e.clientY - rect.top) * (this._canvas.height / rect.height),
    };
  },

  _start(e) {
    const hint = document.getElementById('canvasHint');
    if (hint) hint.style.opacity = '0';
    const { x, y } = this._getPos(e);
    this._ctx.beginPath();
    this._ctx.moveTo(x, y);
  },

  _draw(e) {
    const { x, y } = this._getPos(e);
    this._ctx.lineTo(x, y);
    this._ctx.stroke();
    this._hasStroke = true;
    if (this._onDrawCb) this._onDrawCb();
  },

  clear() {
    if (this._ctx) {
      this._ctx.clearRect(0, 0, this._canvas.width, this._canvas.height);
      this._hasStroke = false;
      const hint = document.getElementById('canvasHint');
      if (hint) hint.style.opacity = '1';
      if (this._onClearCb) this._onClearCb();
    }
  },

  getDataURL() {
    if (!this._hasStroke || !this._canvas) return null;
    return this._canvas.toDataURL('image/png');
  },
};

export default CanvasController;
