/**
 * Controller: Upload
 * Gerencia o passo 1: envio do PDF com acessibilidade por teclado e validação clara.
 */

import { DocumentService } from '../models/ApiService.js';
import AppState from '../models/AppState.js';
import { showToast, showStep, setLoading, setInlineAlert } from '../views/UI.js';

const UploadController = {
  _selectedFile: null,

  init() {
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('fileInput');
    const btnUpload = document.getElementById('btnUpload');
    const btnClear = document.getElementById('btnClearFile');

    dropzone?.addEventListener('click', () => fileInput.click());
    dropzone?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });

    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });

    dropzone?.addEventListener('dragleave', () => {
      dropzone.classList.remove('drag-over');
    });

    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      const file = e.dataTransfer.files[0];
      if (file) this._handleFile(file);
    });

    fileInput?.addEventListener('change', () => {
      if (fileInput.files[0]) this._handleFile(fileInput.files[0]);
    });

    btnClear?.addEventListener('click', () => this.clearSelection());
    btnUpload?.addEventListener('click', () => this._submit());
  },

  clearSelection() {
    this._selectedFile = null;
    if (AppState.pdfUrl) {
      URL.revokeObjectURL(AppState.pdfUrl);
      AppState.pdfUrl = null;
    }

    const fileInput = document.getElementById('fileInput');
    const dropzone = document.getElementById('dropzone');
    const bar = document.getElementById('selectedFileBar');
    const label = document.getElementById('dropzoneLabel');
    const btnUpload = document.getElementById('btnUpload');

    if (fileInput) fileInput.value = '';
    if (dropzone) dropzone.classList.remove('has-file');
    if (bar) bar.style.display = 'none';
    if (label) label.textContent = 'Arraste o PDF aqui ou clique para selecionar';
    if (btnUpload) btnUpload.disabled = true;
    setInlineAlert('uploadAlert', '');
  },

  _handleFile(file) {
    setInlineAlert('uploadAlert', '');

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setInlineAlert(
        'uploadAlert',
        'Formato inválido: envie apenas arquivos .pdf. Converta imagens ou documentos Word para PDF antes de enviar.',
        'error'
      );
      showToast('Apenas arquivos PDF são aceitos.', 'error');
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setInlineAlert(
        'uploadAlert',
        `O arquivo tem ${sizeMb} MB, acima do limite de 20 MB. Comprima o PDF e tente novamente.`,
        'error'
      );
      showToast('Arquivo muito grande. Máximo: 20 MB.', 'error');
      return;
    }

    this._selectedFile = file;
    if (AppState.pdfUrl) {
      URL.revokeObjectURL(AppState.pdfUrl);
    }
    AppState.pdfUrl = URL.createObjectURL(file);

    const dropzone = document.getElementById('dropzone');
    const bar = document.getElementById('selectedFileBar');
    const nameEl = document.getElementById('selectedFileName');
    const sizeEl = document.getElementById('selectedFileSize');
    const label = document.getElementById('dropzoneLabel');
    const btnUpload = document.getElementById('btnUpload');

    if (dropzone) dropzone.classList.add('has-file');
    if (label) label.textContent = `Arquivo pronto: ${file.name}`;
    if (nameEl) nameEl.textContent = file.name;
    if (sizeEl) sizeEl.textContent = `${Math.max(1, Math.round(file.size / 1024))} KB`;
    if (bar) bar.style.display = 'flex';
    if (btnUpload) btnUpload.disabled = false;
  },

  async _submit() {
    if (!this._selectedFile) return;

    setInlineAlert('uploadAlert', '');
    setLoading(true, 'Enviando e analisando o PDF...');
    try {
      const data = await DocumentService.upload(this._selectedFile);
      AppState.docId = data.docId;
      AppState.filename = data.filename;
      AppState.pageCount = data.pageCount;
      AppState.dimensions = data.dimensions;
      AppState.status = 'signing';
      AppState.dirty = true;

      showToast(`"${data.filename}" enviado (${data.pageCount} pág.)!`, 'success');
      showStep('signers');
    } catch (err) {
      setInlineAlert(
        'uploadAlert',
        `Não foi possível enviar o arquivo: ${err.message}. Verifique se o servidor está ativo e tente novamente.`,
        'error'
      );
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  },
};

export default UploadController;
