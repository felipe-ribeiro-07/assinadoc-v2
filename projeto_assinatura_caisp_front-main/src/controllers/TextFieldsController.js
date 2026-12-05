/**
 * Controller: TextFields
 * Gerencia campos de texto preenchíveis em múltiplas páginas, duplicação, guias e propriedades.
 * Protege contra auto-zoom de navegadores móveis mantendo inputs sempre >= 16px e edição rápida nativa.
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

function isTouchOrCompactViewport() {
  if (typeof window === 'undefined') return false;
  const isDesktopStudio = window.matchMedia('(min-width: 960px) and (orientation: landscape), (min-width: 1120px)').matches;
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;
  return !isDesktopStudio || isCoarse;
}

const TextFieldsController = {
  _selectedId: null,
  _syncTimer: null,
  _onStateChange: null,
  _onBeforeMutate: null,
  _onSelectSignatureClear: null,
  _onGuides: null,
  _onOpenProps: null,
  _onOpenQuickEdit: null,

  configure({ onStateChange, onBeforeMutate, onSelectField, onGuides, onOpenProps, onOpenQuickEdit }) {
    this._onStateChange = onStateChange;
    this._onBeforeMutate = onBeforeMutate;
    this._onSelectSignatureClear = onSelectField;
    this._onGuides = onGuides;
    this._onOpenProps = onOpenProps || null;
    this._onOpenQuickEdit = onOpenQuickEdit || null;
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

  _syncToolbarPlacement(boxEl, field) {
    if (!boxEl || !field) return;
    boxEl.classList.toggle('toolbar-below', field.ny < 0.08);
  },

  createFieldAtNormalized(page, rx, ry, overlayEl, stageEl, visualPageWidth, peerBoxes = []) {
    this._captureHistory();
    const defaultW = 0.32;
    const defaultH = 0.058;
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

    if (isTouchOrCompactViewport()) {
      if (this._onOpenQuickEdit) {
        this._onOpenQuickEdit(field);
      }
    } else {
      const textarea = overlayEl.querySelector(`.pdf-text-field[data-field-id="${field.id}"] textarea`);
      if (textarea) {
        try {
          textarea.focus({ preventScroll: true });
        } catch {
          textarea.focus();
        }
      }
    }

    return field;
  },

  createQuickField(page, overlayEl, stageEl, visualPageWidth, peerBoxes = []) {
    const onPageCount = AppState.textFields.filter(f => f.page === page).length;
    const offset = (onPageCount % 5) * 0.04;
    return this.createFieldAtNormalized(
      page,
      Math.min(0.78, 0.5 + offset),
      Math.min(0.82, 0.35 + offset),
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
      this._syncToolbarPlacement(boxEl, field);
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
    if (boxEl) {
      applyBoxStyle(boxEl, field);
      this._syncToolbarPlacement(boxEl, field);
    }
    if (this._onStateChange) this._onStateChange();
    this.scheduleSync();
  },

  updateProportionalScaling(stageEl, visualPageWidth) {
    if (!stageEl || !visualPageWidth) return;
    const rect = stageEl.getBoundingClientRect();
    if (!rect.width) return;

    const scale = rect.width / visualPageWidth;
    const touchMode = isTouchOrCompactViewport();

    stageEl.querySelectorAll('.pdf-text-field').forEach(el => {
      const field = AppState.textFields.find(f => f.id === el.dataset.fieldId);
      if (!field) return;
      const textarea = el.querySelector('.tf-input');
      if (!textarea) return;

      const targetFontPx = Math.max(4, field.fontSize * scale);
      const padX = FIELD_PADDING_X_PT * scale;
      const padY = FIELD_PADDING_Y_PT * scale;

      textarea.readOnly = touchMode;
      textarea.tabIndex = touchMode ? -1 : 0;
      textarea.style.color = field.color || '#111111';
      textarea.style.lineHeight = '1.2';

      // Keep computed font-size >= 16px at all times so mobile browsers never auto-zoom
      if (targetFontPx < 16) {
        const k = targetFontPx / 16;
        textarea.style.fontSize = '16px';
        textarea.style.padding = `${padY / k}px ${padX / k}px`;
        textarea.style.width = `${100 / k}%`;
        textarea.style.height = `${100 / k}%`;
        textarea.style.transform = `scale(${k})`;
        textarea.style.transformOrigin = '0 0';
      } else {
        textarea.style.fontSize = `${targetFontPx}px`;
        textarea.style.padding = `${padY}px ${padX}px`;
        textarea.style.width = '100%';
        textarea.style.height = '100%';
        textarea.style.transform = '';
        textarea.style.transformOrigin = '';
      }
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
      this._syncToolbarPlacement(boxEl, field);

      boxEl.innerHTML = `
        <div class="tf-toolbar" title="Arraste para mover">
          <span class="tf-grip" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></svg>
          </span>
          <button type="button" class="tf-btn tf-edit" title="Editar texto e propriedades" aria-label="Editar texto">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button type="button" class="tf-btn tf-duplicate" title="Duplicar (Ctrl+D)" aria-label="Duplicar campo">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <button type="button" class="tf-btn tf-delete" title="Excluir (Del)" aria-label="Excluir campo">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="tf-input-wrap">
          <textarea class="tf-input" placeholder="Digite aqui..." aria-label="Campo de texto preenchível"></textarea>
        </div>
        <div class="box-resize-handle" title="Arraste para redimensionar" aria-label="Redimensionar campo"></div>
      `;

      const textarea = boxEl.querySelector('.tf-input');
      textarea.value = field.text || '';

      textarea.addEventListener('focus', () => {
        if (isTouchOrCompactViewport()) {
          textarea.blur();
          this.selectField(field.id);
          if (this._onOpenQuickEdit) this._onOpenQuickEdit(field);
          return;
        }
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

      boxEl.querySelector('.tf-edit').addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectField(field.id);
        if (isTouchOrCompactViewport() && this._onOpenQuickEdit) {
          this._onOpenQuickEdit(field);
        } else if (this._onOpenProps) {
          this._onOpenProps();
        }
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

      // On touch/mobile, allow dragging anywhere on the box (since textarea is readOnly)
      // and open quick text bar on tap without drag!
      let tapStartX = 0;
      let tapStartY = 0;
      let wasAlreadySelected = false;

      boxEl.addEventListener('pointerdown', (e) => {
        tapStartX = e.clientX;
        tapStartY = e.clientY;
        wasAlreadySelected = (this._selectedId === field.id);
      }, { capture: true });

      boxEl.addEventListener('pointerup', (e) => {
        if (!isTouchOrCompactViewport()) return;
        if (e.target.closest('button, .box-resize-handle')) return;
        const moved = Math.hypot(e.clientX - tapStartX, e.clientY - tapStartY) > 6;
        if (!moved && (wasAlreadySelected || !field.text)) {
          if (this._onOpenQuickEdit) this._onOpenQuickEdit(field);
        }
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
          this._syncToolbarPlacement(boxEl, field);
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
        ignoreSelector: isTouchOrCompactViewport()
          ? 'button, select'
          : 'textarea, input, button, select',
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
