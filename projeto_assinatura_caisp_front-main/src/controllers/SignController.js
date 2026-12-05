import { DocumentService, SignatureService } from '../models/ApiService.js';
import AppState from '../models/AppState.js';
import {
  showToast,
  showStep,
  setLoading,
  confirmAction,
  renderSignStep,
  updateProgress,
} from '../views/UI.js';
import CanvasController from './CanvasController.js';
import TextFieldsController from './TextFieldsController.js';
import { EditorHistory } from '../utils/history.js';
import {
  applyBoxStyle,
  attachBoxInteractions,
  centerBoxAtNormalizedPoint,
  clampNormalizedBox,
  clientPointToNormalized,
} from '../utils/positioning.js';

const SignController = {
  _initialized: false,
  _loadedDocId: null,
  _currentPage: 1,
  _mode: 'sign', // 'sign' | 'text'
  _zoom: 1,
  _sigBox: null,
  _sigSelected: false,
  _sigWRatio: 0.28,
  _sigHRatio: 0.075,
  _pageVisualWidth: 595,
  _pageVisualHeight: 842,
  _pdfDoc: null,
  _pdfDocUrl: null,
  _resizeObserver: null,
  _history: new EditorHistory(40),

  init() {
    if (!this._initialized) {
      this._bindEvents();
      this._initialized = true;
    }

    if (this._loadedDocId !== AppState.docId) {
      this._loadedDocId = AppState.docId;
      this._currentPage = 1;
      this._zoom = 1;
      this._mode = 'sign';
      this._sigBox = null;
      this._sigSelected = false;
      this._pdfDoc = null;
      this._pdfDocUrl = null;
      this._history.clear();
      this._updateModeUI();
      this._updateZoomUI();
      this._updateHistoryUI();
      this._renderCurrentSigner();
    } else {
      this._syncPageControls();
      this._renderPdfPage();
      this._refreshUI();
    }
  },

  _snapshot() {
    return {
      textFields: AppState.textFields,
      sigBox: this._sigBox,
    };
  },

  _restoreSnapshot(snap) {
    if (!snap) return;
    AppState.textFields = snap.textFields || [];
    this._sigBox = snap.sigBox || null;
    AppState.markDirty();

    const stage = document.getElementById('pdfPageStage');
    const overlay = document.getElementById('pdfOverlay');
    TextFieldsController.renderPageFields(
      overlay,
      stage,
      this._currentPage,
      this._pageVisualWidth,
      () => (this._sigBox ? [this._sigBox] : [])
    );
    this._renderSigMarker();
    this._refreshUI();
    TextFieldsController.scheduleSync();
  },

  _pushHistory() {
    this._history.push(this._snapshot());
    this._updateHistoryUI();
  },

  _undo() {
    const prev = this._history.undo(this._snapshot());
    if (prev) this._restoreSnapshot(prev);
    this._updateHistoryUI();
  },

  _redo() {
    const next = this._history.redo(this._snapshot());
    if (next) this._restoreSnapshot(next);
    this._updateHistoryUI();
  },

  _updateHistoryUI() {
    const btnUndo = document.getElementById('btnUndo');
    const btnRedo = document.getElementById('btnRedo');
    if (btnUndo) btnUndo.disabled = !this._history.canUndo();
    if (btnRedo) btnRedo.disabled = !this._history.canRedo();
  },

  _showGuides(gx, gy) {
    const guideX = document.getElementById('guideX');
    const guideY = document.getElementById('guideY');
    if (guideX) {
      if (gx != null) {
        guideX.style.left = `${gx * 100}%`;
        guideX.style.display = 'block';
      } else {
        guideX.style.display = 'none';
      }
    }
    if (guideY) {
      if (gy != null) {
        guideY.style.top = `${gy * 100}%`;
        guideY.style.display = 'block';
      } else {
        guideY.style.display = 'none';
      }
    }
  },

  _bindEvents() {
    TextFieldsController.configure({
      onStateChange: () => this._refreshUI(),
      onBeforeMutate: () => this._pushHistory(),
      onSelectField: () => {
        this._sigSelected = false;
        this._renderSigMarker();
      },
      onGuides: (gx, gy) => this._showGuides(gx, gy),
    });

    document.getElementById('btnClearCanvas')?.addEventListener('click', async () => {
      if (CanvasController.getDataURL()) {
        const ok = await confirmAction({
          title: 'Limpar assinatura desenhada',
          message: 'Deseja apagar o traço atual da assinatura para desenhar novamente?',
          confirmLabel: 'Limpar',
          danger: true,
        });
        if (!ok) return;
      }
      CanvasController.clear();
      this._refreshUI();
    });

    document.getElementById('btnApplySignature')?.addEventListener('click', () => this._apply());
    document.getElementById('btnBackToSigners')?.addEventListener('click', () => showStep('signers'));
    document.getElementById('btnGoReview')?.addEventListener('click', () => this._openReview());
    document.getElementById('btnBackToEditor')?.addEventListener('click', () => showStep('sign'));
    document.getElementById('btnFinalizeDoc')?.addEventListener('click', () => this._finalize());

    document.getElementById('btnModeSign')?.addEventListener('click', () => this._setMode('sign'));
    document.getElementById('btnModeText')?.addEventListener('click', () => this._setMode('text'));

    document.getElementById('btnUndo')?.addEventListener('click', () => this._undo());
    document.getElementById('btnRedo')?.addEventListener('click', () => this._redo());

    document.getElementById('btnAddTextField')?.addEventListener('click', () => {
      this._setMode('text');
      const stage = document.getElementById('pdfPageStage');
      const overlay = document.getElementById('pdfOverlay');
      if (stage && overlay) {
        TextFieldsController.createQuickField(
          this._currentPage,
          overlay,
          stage,
          this._pageVisualWidth,
          () => (this._sigBox ? [this._sigBox] : [])
        );
      }
    });

    // Drag-and-drop from toolbar palette onto PDF
    document.querySelectorAll('[draggable="true"][data-tool]').forEach(btn => {
      btn.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/plain', btn.dataset.tool);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
      });
    });

    const previewWrap = document.getElementById('pdfPreview');
    const stage = document.getElementById('pdfPageStage');
    const overlay = document.getElementById('pdfOverlay');

    if (previewWrap && stage && overlay) {
      previewWrap.addEventListener('dragover', (e) => {
        e.preventDefault();
        previewWrap.classList.add('drop-target');
      });
      previewWrap.addEventListener('dragleave', () => {
        previewWrap.classList.remove('drop-target');
      });
      previewWrap.addEventListener('drop', (e) => {
        e.preventDefault();
        previewWrap.classList.remove('drop-target');
        const tool = e.dataTransfer?.getData('text/plain');
        if (!tool) return;
        const { rx, ry } = clientPointToNormalized(e.clientX, e.clientY, stage);

        if (tool === 'text') {
          this._setMode('text');
          TextFieldsController.createFieldAtNormalized(
            this._currentPage,
            rx,
            ry,
            overlay,
            stage,
            this._pageVisualWidth,
            () => (this._sigBox ? [this._sigBox] : [])
          );
        } else if (tool === 'sign') {
          this._setMode('sign');
          this._placeSignatureAtNormalized(rx, ry);
        }
      });
    }

    // Zoom & Page nav
    document.getElementById('btnZoomIn')?.addEventListener('click', () => this._changeZoom(this._zoom + 0.2));
    document.getElementById('btnZoomOut')?.addEventListener('click', () => this._changeZoom(this._zoom - 0.2));
    document.getElementById('btnZoomFit')?.addEventListener('click', () => this._changeZoom(1));

    const pageInput = document.getElementById('sigPage');
    pageInput?.addEventListener('change', () => this._goToPage(Number(pageInput.value)));
    document.getElementById('btnPrevPage')?.addEventListener('click', () => this._goToPage(this._currentPage - 1));
    document.getElementById('btnNextPage')?.addEventListener('click', () => this._goToPage(this._currentPage + 1));

    // Stage click placement
    if (stage && overlay) {
      stage.addEventListener('click', (e) => {
        if (e.target.closest('#sigMarker, .pdf-text-field, .applied-sig-box')) return;
        const { rx, ry } = clientPointToNormalized(e.clientX, e.clientY, stage);

        if (this._mode === 'text') {
          TextFieldsController.createFieldAtNormalized(
            this._currentPage,
            rx,
            ry,
            overlay,
            stage,
            this._pageVisualWidth,
            () => (this._sigBox ? [this._sigBox] : [])
          );
          return;
        }

        this._placeSignatureAtNormalized(rx, ry);
      });

      if (window.ResizeObserver) {
        this._resizeObserver = new ResizeObserver(() => {
          TextFieldsController.updateProportionalScaling(stage, this._pageVisualWidth);
        });
        this._resizeObserver.observe(stage);
      }
    }

    // Draggable & resizable signature box
    const marker = document.getElementById('sigMarker');
    if (marker && stage) {
      attachBoxInteractions({
        boxEl: marker,
        stageEl: stage,
        getBox: () => this._sigBox || { nx: 0.36, ny: 0.8, nw: this._sigWRatio, nh: this._sigHRatio },
        getPeerBoxes: () => AppState.textFields.filter(f => f.page === this._currentPage),
        onStart: () => this._pushHistory(),
        onUpdate: (next) => {
          this._sigBox = next;
          applyBoxStyle(marker, next);
          this._renderPropertiesPanel();
        },
        onCommit: () => AppState.markDirty(),
        onSelect: () => {
          TextFieldsController.deselectAll();
          this._sigSelected = true;
          this._renderSigMarker();
          this._renderPropertiesPanel();
        },
        onGuides: (gx, gy) => this._showGuides(gx, gy),
        minW: 0.08,
        minH: 0.03,
      });
    }

    this._bindPropertiesEvents();
    this._bindKeyboardShortcuts();
  },

  _bindPropertiesEvents() {
    const stage = document.getElementById('pdfPageStage');
    const overlay = document.getElementById('pdfOverlay');

    const propText = document.getElementById('propTextInput');
    propText?.addEventListener('input', () => {
      TextFieldsController.updateSelectedProps(
        { text: propText.value },
        overlay,
        stage,
        this._pageVisualWidth
      );
    });

    document.getElementById('propFontDec')?.addEventListener('click', () => {
      const f = TextFieldsController.getSelectedField();
      if (!f) return;
      TextFieldsController.updateSelectedProps(
        { fontSize: Math.max(6, f.fontSize - 2) },
        overlay,
        stage,
        this._pageVisualWidth
      );
    });

    document.getElementById('propFontInc')?.addEventListener('click', () => {
      const f = TextFieldsController.getSelectedField();
      if (!f) return;
      TextFieldsController.updateSelectedProps(
        { fontSize: Math.min(48, f.fontSize + 2) },
        overlay,
        stage,
        this._pageVisualWidth
      );
    });

    document.querySelectorAll('#propColorSwatches .swatch-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        TextFieldsController.updateSelectedProps(
          { color: btn.dataset.color },
          overlay,
          stage,
          this._pageVisualWidth
        );
      });
    });

    const colorCustom = document.getElementById('propColorCustom');
    colorCustom?.addEventListener('input', () => {
      TextFieldsController.updateSelectedProps(
        { color: colorCustom.value },
        overlay,
        stage,
        this._pageVisualWidth
      );
    });

    document.getElementById('btnPropDuplicate')?.addEventListener('click', () => {
      TextFieldsController.duplicateSelected(
        overlay,
        stage,
        this._currentPage,
        this._pageVisualWidth,
        () => (this._sigBox ? [this._sigBox] : [])
      );
    });

    document.getElementById('btnPropDelete')?.addEventListener('click', () => {
      const id = TextFieldsController.getSelectedId();
      if (id) {
        TextFieldsController.deleteFieldWithConfirm(
          id,
          overlay,
          stage,
          this._currentPage,
          this._pageVisualWidth,
          () => (this._sigBox ? [this._sigBox] : [])
        );
      }
    });

    document.getElementById('btnPropSigCenter')?.addEventListener('click', () => {
      this._pushHistory();
      const nw = this._sigBox?.nw || this._sigWRatio;
      const nh = this._sigBox?.nh || this._sigHRatio;
      this._sigBox = centerBoxAtNormalizedPoint(0.5, 0.82, nw, nh, 0.08, 0.03);
      this._sigSelected = true;
      this._renderSigMarker();
      this._refreshUI();
    });

    document.getElementById('btnPropSigClear')?.addEventListener('click', () => {
      this._pushHistory();
      this._sigBox = null;
      this._sigSelected = false;
      this._renderSigMarker();
      this._refreshUI();
    });
  },

  _bindKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      const editorActive = document.getElementById('step-sign')?.classList.contains('active');
      const modalOpen = document.getElementById('confirmModal')?.classList.contains('is-open');
      if (!editorActive || modalOpen) return;

      const activeTag = document.activeElement?.tagName;
      const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && !isTyping) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          this._undo();
          return;
        }
        if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          this._redo();
          return;
        }
        if (key === 'd') {
          e.preventDefault();
          const stage = document.getElementById('pdfPageStage');
          const overlay = document.getElementById('pdfOverlay');
          TextFieldsController.duplicateSelected(
            overlay,
            stage,
            this._currentPage,
            this._pageVisualWidth,
            () => (this._sigBox ? [this._sigBox] : [])
          );
          return;
        }
      }

      if (isTyping) return;

      const stage = document.getElementById('pdfPageStage');
      const overlay = document.getElementById('pdfOverlay');
      const selectedField = TextFieldsController.getSelectedField();

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedField) {
          e.preventDefault();
          TextFieldsController.deleteFieldWithConfirm(
            selectedField.id,
            overlay,
            stage,
            this._currentPage,
            this._pageVisualWidth,
            () => (this._sigBox ? [this._sigBox] : [])
          );
        } else if (this._sigSelected && this._sigBox) {
          e.preventDefault();
          this._pushHistory();
          this._sigBox = null;
          this._sigSelected = false;
          this._renderSigMarker();
          this._refreshUI();
        }
        return;
      }

      const step = e.shiftKey ? 0.02 : 0.005;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        if (selectedField) {
          e.preventDefault();
          TextFieldsController.nudgeSelected(dx, dy, overlay, stage);
        } else if (this._sigSelected && this._sigBox) {
          e.preventDefault();
          this._pushHistory();
          this._sigBox = clampNormalizedBox(
            { nx: this._sigBox.nx + dx, ny: this._sigBox.ny + dy, nw: this._sigBox.nw, nh: this._sigBox.nh },
            0.08,
            0.03
          );
          this._renderSigMarker();
          this._renderPropertiesPanel();
        }
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        this._changeZoom(this._zoom + 0.2);
      } else if (e.key === '-') {
        e.preventDefault();
        this._changeZoom(this._zoom - 0.2);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        this._goToPage(this._currentPage - 1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        this._goToPage(this._currentPage + 1);
      }
    });
  },

  _placeSignatureAtNormalized(rx, ry) {
    this._pushHistory();
    TextFieldsController.deselectAll();
    const curW = this._sigBox?.nw || this._sigWRatio;
    const curH = this._sigBox?.nh || this._sigHRatio;
    this._sigBox = centerBoxAtNormalizedPoint(rx, ry, curW, curH, 0.08, 0.03);
    this._sigSelected = true;
    AppState.markDirty();
    this._renderSigMarker();
    this._refreshUI();
  },

  _setMode(mode) {
    this._mode = mode;
    this._updateModeUI();
  },

  _updateModeUI() {
    const btnSign = document.getElementById('btnModeSign');
    const btnText = document.getElementById('btnModeText');
    const stage = document.getElementById('pdfPageStage');

    btnSign?.classList.toggle('active', this._mode === 'sign');
    btnText?.classList.toggle('active', this._mode === 'text');
    if (stage) stage.dataset.mode = this._mode;
    this._updateNextActionBanner();
  },

  _updateNextActionBanner() {
    const el = document.getElementById('nextActionText');
    if (!el) return;

    const signer = AppState.currentSigner();
    const allSigned = AppState.allSigned();

    if (allSigned) {
      el.textContent = 'Todos os signatários assinaram! Adicione/edite campos de texto ou clique em "Revisar documento".';
      return;
    }

    if (this._mode === 'text') {
      el.textContent = 'Clique no PDF (ou arraste "Campo de texto") para adicionar um campo e digitar diretamente.';
      return;
    }

    if (!CanvasController.getDataURL()) {
      el.textContent = `Desenhe a assinatura de ${signer?.name || 'signatário'} no painel esquerdo e posicione no PDF.`;
    } else if (!this._sigBox) {
      el.textContent = 'Clique no PDF (ou arraste "Assinatura") para escolher exatamente onde assinar.';
    } else {
      el.textContent = `Ajuste a caixa da assinatura se desejar e clique em "Aplicar assinatura de ${signer?.name || ''}".`;
    }
  },

  _changeZoom(nextZoom) {
    this._zoom = Math.max(0.5, Math.min(2.5, Math.round(nextZoom * 100) / 100));
    this._updateZoomUI();
    this._renderPdfPage();
  },

  _updateZoomUI() {
    const label = document.getElementById('zoomLabel');
    if (label) label.textContent = `${Math.round(this._zoom * 100)}%`;
  },

  _goToPage(pageNum) {
    const target = Math.max(1, Math.min(pageNum || 1, AppState.pageCount || 1));
    if (target === this._currentPage) {
      const pageInput = document.getElementById('sigPage');
      if (pageInput) pageInput.value = target;
      return;
    }
    this._currentPage = target;
    this._sigBox = null;
    this._sigSelected = false;
    TextFieldsController.deselectAll();
    this._renderSigMarker();
    this._syncPageControls();
    this._renderPdfPage();
    this._refreshUI();
  },

  _syncPageControls() {
    const pageInput = document.getElementById('sigPage');
    const totalEl = document.getElementById('totalPagesLabel');
    const prevBtn = document.getElementById('btnPrevPage');
    const nextBtn = document.getElementById('btnNextPage');

    if (pageInput) {
      pageInput.max = AppState.pageCount || 1;
      pageInput.value = this._currentPage;
    }
    if (totalEl) totalEl.textContent = `/ ${AppState.pageCount || 1}`;
    if (prevBtn) prevBtn.disabled = this._currentPage <= 1;
    if (nextBtn) nextBtn.disabled = this._currentPage >= (AppState.pageCount || 1);
  },

  _renderCurrentSigner() {
    const signer = AppState.currentSigner();
    if (!signer) return;

    renderSignStep(
      signer,
      AppState.signers,
      AppState.pageCount,
      AppState.signerIsSigned(signer.id),
      (idx) => {
        AppState.currentSignerIndex = idx;
        this._renderCurrentSigner();
      }
    );

    CanvasController.init('sigCanvas', {
      onDraw: () => {
        this._updateMarkerPreview();
        this._updateNextActionBanner();
      },
      onClear: () => {
        this._updateMarkerPreview();
        this._updateNextActionBanner();
      },
    });

    const badge = document.getElementById('sigMarkerBadge');
    if (badge) badge.textContent = `Assinatura: ${signer.name}`;

    this._sigBox = null;
    this._sigSelected = false;
    this._syncPageControls();
    this._renderSigMarker();
    this._refreshUI();

    setTimeout(() => this._renderPdfPage(), 60);
  },

  _updateMarkerPreview() {
    const imgEl = document.getElementById('sigMarkerPreviewImg');
    if (!imgEl) return;
    const dataUrl = CanvasController.getDataURL();
    if (dataUrl) {
      imgEl.src = dataUrl;
      imgEl.style.display = 'block';
    } else {
      imgEl.removeAttribute('src');
      imgEl.style.display = 'none';
    }
  },

  _renderSigMarker() {
    const marker = document.getElementById('sigMarker');
    if (!marker) return;

    if (!this._sigBox) {
      marker.style.display = 'none';
      marker.classList.remove('selected');
      return;
    }

    marker.style.display = 'block';
    marker.classList.toggle('selected', this._sigSelected);
    applyBoxStyle(marker, this._sigBox);
    this._updateMarkerPreview();
  },

  _renderAppliedSignatures() {
    const overlay = document.getElementById('pdfOverlay');
    if (!overlay) return;
    overlay.querySelectorAll('.applied-sig-box').forEach(el => el.remove());

    const onPage = AppState.signatures.filter(s => s.page === this._currentPage && s.imgData);
    for (const sig of onPage) {
      const box = document.createElement('div');
      box.className = 'applied-sig-box';
      applyBoxStyle(box, clampNormalizedBox(sig, 0.04, 0.02));
      const img = document.createElement('img');
      img.src = sig.imgData;
      img.alt = 'Assinatura aplicada';
      box.appendChild(img);
      overlay.appendChild(box);
    }
  },

  _renderPagePills() {
    const container = document.getElementById('pagePills');
    if (!container) return;
    container.innerHTML = '';

    for (let p = 1; p <= (AppState.pageCount || 1); p++) {
      const tfCount = AppState.textFields.filter(f => f.page === p).length;
      const sigCount = AppState.signatures.filter(s => s.page === p).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `page-pill${p === this._currentPage ? ' active' : ''}`;
      btn.innerHTML = `
        <span>Página ${p}</span>
        <span class="page-pill-meta">${tfCount} texto · ${sigCount} ass.</span>
      `;
      btn.addEventListener('click', () => this._goToPage(p));
      container.appendChild(btn);
    }
  },

  _renderPropertiesPanel() {
    const emptyEl = document.getElementById('propertiesEmpty');
    const tfPropsEl = document.getElementById('textFieldProps');
    const sigPropsEl = document.getElementById('signatureProps');
    const badgeEl = document.getElementById('selectedTypeBadge');

    const selectedField = TextFieldsController.getSelectedField();

    if (selectedField) {
      emptyEl.style.display = 'none';
      tfPropsEl.style.display = 'flex';
      sigPropsEl.style.display = 'none';
      badgeEl.style.display = 'inline-flex';
      badgeEl.textContent = 'Campo de texto';

      const propText = document.getElementById('propTextInput');
      if (propText && propText.value !== (selectedField.text || '')) {
        propText.value = selectedField.text || '';
      }
      const fontLabel = document.getElementById('propFontSize');
      if (fontLabel) fontLabel.textContent = `${selectedField.fontSize}pt`;

      const posInfo = document.getElementById('propPosInfo');
      if (posInfo) {
        posInfo.textContent = `Pág. ${selectedField.page} · X ${Math.round(selectedField.nx * 100)}% · Y ${Math.round(selectedField.ny * 100)}% · L ${Math.round(selectedField.nw * 100)}%`;
      }

      const curColor = (selectedField.color || '#111111').toLowerCase();
      document.querySelectorAll('#propColorSwatches .swatch-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.color.toLowerCase() === curColor);
      });
      const custom = document.getElementById('propColorCustom');
      if (custom) custom.value = curColor;
    } else if (this._sigSelected && this._sigBox) {
      emptyEl.style.display = 'none';
      tfPropsEl.style.display = 'none';
      sigPropsEl.style.display = 'flex';
      badgeEl.style.display = 'inline-flex';
      badgeEl.textContent = 'Assinatura';

      const signerEl = document.getElementById('propSigSigner');
      if (signerEl) signerEl.textContent = AppState.currentSigner()?.name || '—';

      const sigPos = document.getElementById('propSigPosInfo');
      if (sigPos) {
        sigPos.textContent = `Pág. ${this._currentPage} · X ${Math.round(this._sigBox.nx * 100)}% · Y ${Math.round(this._sigBox.ny * 100)}% · L ${Math.round(this._sigBox.nw * 100)}%`;
      }
    } else {
      emptyEl.style.display = 'block';
      tfPropsEl.style.display = 'none';
      sigPropsEl.style.display = 'none';
      badgeEl.style.display = 'none';
    }

    this._renderPageFieldsList();
  },

  _renderPageFieldsList() {
    const listEl = document.getElementById('fieldsList');
    const countBadge = document.getElementById('pageFieldsCountBadge');
    if (!listEl) return;

    const pageFields = AppState.textFields.filter(f => f.page === this._currentPage);
    if (countBadge) countBadge.textContent = String(pageFields.length);

    listEl.innerHTML = '';
    if (pageFields.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Nenhum campo de texto nesta página.';
      listEl.appendChild(empty);
      return;
    }

    const selectedId = TextFieldsController.getSelectedId();
    pageFields.forEach((f, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `field-list-item${f.id === selectedId ? ' selected' : ''}`;
      const label = f.text?.trim() ? f.text.trim() : `Campo ${idx + 1} (vazio)`;
      btn.innerHTML = `<span class="field-list-preview"></span><span>${f.fontSize}pt</span>`;
      btn.querySelector('.field-list-preview').textContent = label;
      btn.addEventListener('click', () => {
        TextFieldsController.selectField(f.id);
      });
      listEl.appendChild(btn);
    });
  },

  _refreshUI() {
    updateProgress(AppState.signers, AppState.textFields.length);
    this._renderPagePills();
    this._renderPropertiesPanel();
    this._updateNextActionBanner();
    this._updateHistoryUI();
  },

  async _ensurePdfLoaded() {
    if (!window.pdfjsLib || !AppState.pdfUrl) return null;
    if (this._pdfDoc && this._pdfDocUrl === AppState.pdfUrl) return this._pdfDoc;
    this._pdfDoc = await pdfjsLib.getDocument(AppState.pdfUrl).promise;
    this._pdfDocUrl = AppState.pdfUrl;
    return this._pdfDoc;
  },

  async _renderPdfPage() {
    const previewWrap = document.getElementById('pdfPreview');
    const stage = document.getElementById('pdfPageStage');
    const canvas = document.getElementById('pdfPageCanvas');
    const overlay = document.getElementById('pdfOverlay');
    if (!previewWrap || !stage || !canvas || !overlay) return;

    const pdf = await this._ensurePdfLoaded();
    if (!pdf) return;

    try {
      const page = await pdf.getPage(this._currentPage);
      const bg = document.getElementById('pdfLoadingEmpty');
      if (bg) bg.style.display = 'none';

      const baseVp = page.getViewport({ scale: 1 });
      this._pageVisualWidth = baseVp.width;
      this._pageVisualHeight = baseVp.height;

      const availableW = Math.max(240, previewWrap.clientWidth - 38);
      const fitScale = availableW / baseVp.width;
      const cssScale = fitScale * this._zoom;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const cssW = Math.round(baseVp.width * cssScale);
      const cssH = Math.round(baseVp.height * cssScale);

      stage.style.width = `${cssW}px`;
      stage.style.height = `${cssH}px`;
      stage.style.display = 'block';

      const renderVp = page.getViewport({ scale: cssScale * dpr });
      canvas.width = Math.round(renderVp.width);
      canvas.height = Math.round(renderVp.height);

      await page.render({
        canvasContext: canvas.getContext('2d'),
        viewport: renderVp,
      }).promise;

      this._renderAppliedSignatures();
      TextFieldsController.renderPageFields(
        overlay,
        stage,
        this._currentPage,
        this._pageVisualWidth,
        () => (this._sigBox ? [this._sigBox] : [])
      );
      this._renderSigMarker();
    } catch (err) {
      console.error('[PDF.js] Erro ao renderizar:', err);
      showToast('Não foi possível renderizar esta página do PDF.', 'error');
    }
  },

  async _apply() {
    const signer = AppState.currentSigner();
    if (!signer) return;

    const imgData = CanvasController.getDataURL();
    if (!imgData) {
      showToast('Desenhe a assinatura no quadro antes de aplicar.', 'error');
      return;
    }

    const box = this._sigBox || clampNormalizedBox({
      nx: 0.5 - this._sigWRatio / 2,
      ny: 0.82 - this._sigHRatio / 2,
      nw: this._sigWRatio,
      nh: this._sigHRatio,
    });

    setLoading(true, `Aplicando assinatura de ${signer.name}...`);
    try {
      await SignatureService.applySignature(AppState.docId, {
        signerId: String(signer.id),
        imgData,
        page: this._currentPage,
        nx: box.nx,
        ny: box.ny,
        nw: box.nw,
        nh: box.nh,
      });

      const s = AppState.signers.find(item => item.id === signer.id);
      if (s) s.status = 'signed';

      AppState.signatures = AppState.signatures.filter(item => String(item.signerId) !== String(signer.id));
      AppState.signatures.push({
        signerId: String(signer.id),
        imgData,
        page: this._currentPage,
        nx: box.nx,
        ny: box.ny,
        nw: box.nw,
        nh: box.nh,
      });
      AppState.markDirty();

      showToast(`Assinatura de "${signer.name}" aplicada!`, 'success');
      this._renderAppliedSignatures();

      const nextIndex = AppState.signers.findIndex(
        (item, i) => i > AppState.currentSignerIndex && item.status !== 'signed'
      );
      if (nextIndex !== -1) {
        AppState.currentSignerIndex = nextIndex;
        this._renderCurrentSigner();
      } else {
        this._sigBox = null;
        this._sigSelected = false;
        this._renderSigMarker();
        renderSignStep(
          signer,
          AppState.signers,
          AppState.pageCount,
          true,
          (idx) => {
            AppState.currentSignerIndex = idx;
            this._renderCurrentSigner();
          }
        );
        this._refreshUI();
        showToast('Todos assinaram! Você já pode revisar e gerar o PDF final.', 'success');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  },

  async _openReview() {
    setLoading(true, 'Salvando campos para revisão...');
    try {
      await TextFieldsController.syncNow();
      this._renderReviewStep();
      showStep('review');
    } catch (err) {
      showToast(`Erro ao salvar campos: ${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  },

  _renderReviewStep() {
    const docSummary = document.getElementById('reviewDocSummary');
    if (docSummary) {
      docSummary.textContent = `${AppState.filename || 'Documento.pdf'} · ${AppState.pageCount} página(s)`;
    }

    const signersUl = document.getElementById('reviewSignersList');
    if (signersUl) {
      signersUl.innerHTML = '';
      AppState.signers.forEach(s => {
        const sig = AppState.signatures.find(item => String(item.signerId) === String(s.id));
        const li = document.createElement('li');
        const nameSpan = document.createElement('span');
        nameSpan.textContent = s.email ? `${s.name} (${s.email})` : s.name;
        const badge = document.createElement('span');
        if (s.status === 'signed' && sig) {
          badge.className = 'badge badge--spruce';
          badge.textContent = `Assinado · Pág. ${sig.page}`;
        } else {
          badge.className = 'badge badge--amber';
          badge.textContent = 'Pendente';
        }
        li.appendChild(nameSpan);
        li.appendChild(badge);
        signersUl.appendChild(li);
      });
    }

    const fieldsUl = document.getElementById('reviewFieldsList');
    if (fieldsUl) {
      fieldsUl.innerHTML = '';
      if (AppState.textFields.length === 0) {
        const li = document.createElement('li');
        li.textContent = 'Nenhum campo de texto adicionado.';
        fieldsUl.appendChild(li);
      } else {
        AppState.textFields.forEach((f, idx) => {
          const li = document.createElement('li');
          const txt = document.createElement('span');
          txt.textContent = f.text?.trim() ? f.text.trim().slice(0, 60) : `Campo ${idx + 1} (em branco)`;
          const pg = document.createElement('span');
          pg.className = 'badge badge--spruce';
          pg.textContent = `Pág. ${f.page}`;
          li.appendChild(txt);
          li.appendChild(pg);
          fieldsUl.appendChild(li);
        });
      }
    }

    const warningsEl = document.getElementById('reviewWarnings');
    if (warningsEl) {
      const pendingSigners = AppState.signers.filter(s => s.status !== 'signed');
      const emptyFields = AppState.textFields.filter(f => !f.text || !f.text.trim());
      const msgs = [];
      if (pendingSigners.length > 0) {
        msgs.push(`${pendingSigners.length} signatário(s) ainda não aplicaram assinatura.`);
      }
      if (emptyFields.length > 0) {
        msgs.push(`${emptyFields.length} campo(s) de texto estão em branco e não aparecerão no PDF.`);
      }

      if (msgs.length > 0) {
        warningsEl.textContent = `Atenção: ${msgs.join(' ')} Volte ao editor se quiser ajustar antes de gerar.`;
        warningsEl.style.display = 'flex';
      } else {
        warningsEl.style.display = 'none';
      }
    }

    const hasAnything = AppState.signatures.length > 0 || AppState.textFields.some(f => f.text && f.text.trim());
    const btnFin = document.getElementById('btnFinalizeDoc');
    if (btnFin) btnFin.disabled = !hasAnything;
  },

  async _finalize() {
    const ok = await confirmAction({
      title: 'Gerar PDF final',
      message: 'Essa ação grava permanentemente as assinaturas e os textos no PDF e encerra a edição deste documento. Deseja continuar?',
      confirmLabel: 'Confirmar e gerar PDF',
    });
    if (!ok) return;

    setLoading(true, 'Gerando PDF final com assinaturas e campos...');
    try {
      await TextFieldsController.syncNow();
      const data = await SignatureService.finalize(AppState.docId, AppState.textFields);
      AppState.status = 'finalized';
      AppState.dirty = false;
      showStep('done');

      const link = document.getElementById('downloadLink');
      if (link) {
        link.href = DocumentService.getDownloadUrl(data.downloadUrl);
        link.download = data.filename;
      }

      document.getElementById('doneHash').textContent = data.hash || '—';
      document.getElementById('doneSize').textContent = `${data.sizeKb} KB`;
      document.getElementById('donePages').textContent = `${data.pageCount} página(s)`;

      showToast('PDF finalizado e pronto para download!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  },
};

export default SignController;
