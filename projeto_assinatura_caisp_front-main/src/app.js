/**
 * App: Entry Point
 * Inicializa controllers, saúde da API, guarda de alterações não salvas e atalhos globais.
 */

import AppState from './models/AppState.js';
import { DocumentService } from './models/ApiService.js';
import UploadController from './controllers/UploadController.js';
import SignersController from './controllers/SignersController.js';
import SignController from './controllers/SignController.js';
import { showStep, showToast, confirmAction } from './views/UI.js';

async function checkApiHealth() {
  const dot = document.querySelector('.health-dot');
  const txt = document.getElementById('apiStatusText');
  if (!dot) return;

  try {
    await DocumentService.checkHealth();
    dot.classList.remove('offline');
    if (txt) txt.textContent = 'API conectada';
  } catch {
    dot.classList.add('offline');
    if (txt) txt.textContent = 'API indisponível';
  }
}

function init() {
  UploadController.init();
  SignersController.init();
  checkApiHealth();

  window._showStep = showStep;
  document.addEventListener('stepChanged', (e) => {
    if (e.detail === 'sign') {
      SignController.init();
    }
  });

  // Warn user before leaving with unsaved changes
  window.addEventListener('beforeunload', (e) => {
    if (AppState.dirty && AppState.status !== 'finalized') {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Copy SHA-256 hash button
  document.getElementById('btnCopyHash')?.addEventListener('click', async () => {
    const hash = document.getElementById('doneHash')?.textContent?.trim();
    if (!hash || hash === '—') return;
    try {
      await navigator.clipboard.writeText(hash);
      showToast('Hash SHA-256 copiado para a área de transferência.', 'success');
    } catch {
      showToast('Não foi possível copiar automaticamente.', 'error');
    }
  });

  // Start new document with confirmation if unsaved
  document.getElementById('btnNewDoc')?.addEventListener('click', async () => {
    if (AppState.dirty && AppState.status !== 'finalized') {
      const ok = await confirmAction({
        title: 'Iniciar novo documento',
        message: 'Há alterações não finalizadas. Deseja descartar o documento atual e começar outro?',
        confirmLabel: 'Descartar e começar novo',
        danger: true,
      });
      if (!ok) return;
    }

    AppState.reset();
    UploadController.clearSelection();
    SignersController.reset();
    showStep('upload');
  });

  showStep('upload');
}

document.addEventListener('DOMContentLoaded', init);
