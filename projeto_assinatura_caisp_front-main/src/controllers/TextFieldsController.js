/**
 * Controller: TextFields
 * Gerencia campos de texto preenchíveis em múltiplas páginas, duplicação, guias e propriedades.
 */

import AppState from '../models/AppState.js';
import { DocumentService } from '../models/ApiService.js';
import { confirmAction } from '../views/UI.js';
import {
  applyBoxStyle,
  attachBoxInteractions,
  centerBoxAtNormalizedPoint,
  clampNormalizedBox,
} from '../utils/positioning.js';

const FIELD_PADDING_X_PT = 4;
const FIELD_PADDING_Y_PT = 3;

const TextFieldsController = {
  _selectedId: null,
  _syncTimer: null,
  _onStateChange: null,
  _onBeforeMutate: null,
  _onSelectSignatureClear: null,
  _onGuides: null,

  configure({ onStateChange, onBeforeMutate, onSelectField, onGuides }) {
    this._onStateChange = onStateChange;
    this._onBeforeMutate = onBeforeMutate;
    this._onSelectSignatureClear = onSelectField;
    this._onGuides = onGuides;
  },

  getSelectedId() {
    return this._selectedId;
  },

  getSelectedField() {
    return AppState.textFields.find(f => f.id === this._selectedId) || null;
  },

  selectField(id) {
    this._selectedId = id;
    if (id && this._onSelectSignatureClear) {
      this._onSelectSignatureClear();
    }
    document.querySelectorAll('.pdf-text-field').forEach(el => {
      el.classList.toggle('selected', el.dataset.fieldId === id);
    });
    if (this._onStateChange) this._onStateChange();
  },

  deselectAll() {
    if (this._selectedId === null) return;
    this._selectedId = null;
    document.querySelectorAll('.pdf-text-field').forEach(el => {
      el.classList.remove('selected');
    });
    if (this._onStateChange) this._onStateChange();
  },

  _captureHistory() {
    if (this._onBeforeMutate) this._onBeforeMutate();
  },

  createFieldAtNormalized(page, rx, ry, overlayEl, stageEl, visualPageWidth, peerBoxes = []) {
    this._captureHistory();
    const defaultW = 0.28;
    const defaultH = 0.055;
    const box = centerBoxAtNormalizedPoint(rx, ry, defaultW, defaultH, 0.06, 0.025);

    const field = {
      id: `tf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      page,
      nx: box.nx,
      ny: box.ny,
      nw: box.nw,
      nh: box.nh,
      text: '',
      fontSize: 12,
      color: '#111111',
    };

    AppState.textFields.push(field);
    AppState.markDirty();
    this._selectedId = field.id;
    if (this._onSelectSignatureClear) this._onSelectSignatureClear();

    this.renderPageFields(overlayEl, stageEl, page, visualPageWidth, peerBoxes);
    this.scheduleSync();

    const textarea = overlayEl.querySelector(`.pdf-text-field[data-field-id="${field.id}"] textarea`);
    if (textarea) textarea.focus();

    return field;
  },

  createQuickField(page, overlayEl, stageEl, visualPageWidth, peerBoxes = []) {
    const onPageCount = AppState.textFields.filter(f => f.page === page).length;
    const offset = (onPageCount % 5) * 0.04;
    return this.createFieldAtNormalized(
      page,
      Math.min(0.8, 0.5 + offset),
      Math.min(0.85, 0.35 + offset),
      overlayEl,
      stageEl,
      visualPageWidth,
      peerBoxes
    );
  },

  duplicateSelected(overlayEl, stageEl, currentPage, visualPageWidth, peerBoxes = []) {
    const src = this.getSelectedField();
    if (!src) return null;

    this._captureHistory();
    const shifted = clampNormalizedBox(
      { nx: src.nx + 0.03, ny: src.ny + 0.03, nw: src.nw, nh: src.nh },
      0.06,
      0.025
    );
    const copy = {
      ...src,
      id: `tf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      page: currentPage,
      ...shifted,
    };

    AppState.textFields.push(copy);
    AppState.markDirty();
    this._selectedId = copy.id;
    this.renderPageFields(overlayEl, stageEl, currentPage, visualPageWidth, peerBoxes);
    this.scheduleSync();
    return copy;
  },

  async deleteFieldWithConfirm(id, overlayEl, stageEl, page, visualPageWidth, peerBoxes = []) {
    const target = AppState.textFields.find(f => f.id === id);
    if (!target) return false;

    const preview = target.text?.trim()
      ? `"${target.text.trim().slice(0, 40)}"`
      : 'este campo de texto';

    const ok = await confirmAction({
      title: 'Excluir campo de texto',
      message: `Tem certeza que deseja excluir ${preview}? Você poderá desfazer com Ctrl+Z.`,
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return false;

    this._captureHistory();
    AppState.textFields = AppState.textFields.filter(f => f.id !== id);
    AppState.markDirty();
    if (this._selectedId === id) this._selectedId = null;
    this.renderPageFields(overlayEl, stageEl, page, visualPageWidth, peerBoxes);
    this.scheduleSync();
    return true;
  },

  updateSelectedProps(patch, overlayEl, stageEl, visualPageWidth) {
    const field = this.getSelectedField();
    if (!field) return;

    if (patch.fontSize !== undefined || patch.color !== undefined) {
      this._captureHistory();
    }
    Object.assign(field, patch);
    AppState.markDirty();

    const boxEl = overlayEl?.querySelector(`.pdf-text-field[data-field-id="${field.id}"]`);
    if (boxEl) {
      const textarea = boxEl.querySelector('.tf-input');
      if (textarea && patch.text !== undefined && textarea.value !== patch.text) {
        textarea.value = patch.text;
      }
      applyBoxStyle(boxEl, field);
    }

    this.updateProportionalScaling(stageEl, visualPageWidth);
    if (this._onStateChange) this._onStateChange();
    this.scheduleSync();
  },

  nudgeSelected(dx, dy, overlayEl, stageEl) {
    const field = this.getSelectedField();
    if (!field) return;
    this._captureHistory();
    const next = clampNormalizedBox(
      { nx: field.nx + dx, ny: field.ny + dy, nw: field.nw, nh: field.nh },
      0.06,
      0.025
    );
    Object.assign(field, next);
    AppState.markDirty();

    const boxEl = overlayEl?.querySelector(`.pdf-text-field[data-field-id="${field.id}"]`);
    if (boxEl) applyBoxStyle(boxEl, field);
    if (this._onStateChange) this._onStateChange();
    this.scheduleSync();
  },

  updateProportionalScaling(stageEl, visualPageWidth) {
    if (!stageEl || !visualPageWidth) return;
    const rect = stageEl.getBoundingClientRect();
    if (!rect.width) return;

    const scale = rect.width / visualPageWidth;
    stageEl.querySelectorAll('.pdf-text-field').forEach(el => {
      const field = AppState.textFields.find(f => f.id === el.dataset.fieldId);
      if (!field) return;
      const textarea = el.querySelector('.tf-input');
      if (!textarea) return;
      textarea.style.fontSize = `${field.fontSize * scale}px`;
      textarea.style.lineHeight = '1.2';
      textarea.style.padding = `${FIELD_PADDING_Y_PT * scale}px ${FIELD_PADDING_X_PT * scale}px`;
      textarea.style.color = field.color || '#111111';
    });
  },

  renderPageFields(overlayEl, stageEl, page, visualPageWidth, getExtraPeers = []) {
    if (!overlayEl || !stageEl) return;
    overlayEl.querySelectorAll('.pdf-text-field').forEach(el => el.remove());

    const pageFields = AppState.textFields.filter(f => f.page === page);

    for (const field of pageFields) {
      const boxEl = document.createElement('div');
      boxEl.className = `pdf-text-field${field.id === this._selectedId ? ' selected' : ''}`;
      boxEl.dataset.fieldId = field.id;
      applyBoxStyle(boxEl, field);

      boxEl.innerHTML = `
        <div class="tf-toolbar" title="Arraste para mover">
          <span class="tf-grip" aria-hidden="true">⋮⋮</span>
          <button type="button" class="tf-btn tf-duplicate" title="Duplicar (Ctrl+D)" aria-label="Duplicar campo">❐</button>
          <button type="button" class="tf-btn tf-delete" title="Excluir (Del)" aria-label="Excluir campo">×</button>
        </div>
        <textarea class="tf-input" placeholder="Digite aqui..." aria-label="Campo de texto preenchível"></textarea>
        <div class="box-resize-handle" title="Arraste para redimensionar"></div>
      `;

      const textarea = boxEl.querySelector('.tf-input');
      textarea.value = field.text || '';

      textarea.addEventListener('focus', () => {
        this.selectField(field.id);
      });

      let textSnapshotDone = false;
      textarea.addEventListener('input', () => {
        if (!textSnapshotDone) {
          this._captureHistory();
          textSnapshotDone = true;
        }
        field.text = textarea.value;
        AppState.markDirty();
        if (this._onStateChange) this._onStateChange();
        this.scheduleSync();
      });
      textarea.addEventListener('blur', () => {
        textSnapshotDone = false;
      });

      boxEl.querySelector('.tf-duplicate').addEventListener('click', (e) => {
        e.stopPropagation();
        this._selectedId = field.id;
        this.duplicateSelected(overlayEl, stageEl, page, visualPageWidth, getExtraPeers);
      });

      boxEl.querySelector('.tf-delete').addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteFieldWithConfirm(field.id, overlayEl, stageEl, page, visualPageWidth, getExtraPeers);
      });

      attachBoxInteractions({
        boxEl,
        stageEl,
        getBox: () => field,
        getPeerBoxes: () => {
          const peers = AppState.textFields.filter(f => f.page === page && f.id !== field.id);
          const extra = typeof getExtraPeers === 'function' ? getExtraPeers() : getExtraPeers;
          return peers.concat(extra || []);
        },
        onStart: () => this._captureHistory(),
        onUpdate: (next) => {
          field.nx = next.nx;
          field.ny = next.ny;
          field.nw = next.nw;
          field.nh = next.nh;
          applyBoxStyle(boxEl, field);
          if (this._onStateChange) this._onStateChange();
        },
        onCommit: () => {
          AppState.markDirty();
          this.scheduleSync();
        },
        onSelect: () => this.selectField(field.id),
        onGuides: (gx, gy) => {
          if (this._onGuides) this._onGuides(gx, gy);
        },
        minW: 0.06,
        minH: 0.025,
        dragHandleSelector: '.tf-toolbar',
        ignoreSelector: 'textarea, input, button, select',
      });

      overlayEl.appendChild(boxEl);
    }

    this.updateProportionalScaling(stageEl, visualPageWidth);
    if (this._onStateChange) this._onStateChange();
  },

  scheduleSync() {
    if (!AppState.docId) return;
    clearTimeout(this._syncTimer);
    this._syncTimer = setTimeout(() => {
      this.syncNow().catch(() => {});
    }, 350);
  },

  async syncNow() {
    if (!AppState.docId) return;
    clearTimeout(this._syncTimer);
    await DocumentService.updateFields(AppState.docId, AppState.textFields);
  },
};

export default TextFieldsController;
