/**
 * View: UI
 * Funções puras de renderização, acessibilidade, modais de confirmação e feedback.
 */

const STEP_ORDER = ['upload', 'signers', 'sign', 'review', 'done'];
const STEP_LABELS = {
  upload: 'Documento',
  signers: 'Signatários',
  sign: 'Editar e Assinar',
  review: 'Revisar',
  done: 'Baixar',
};

// ─── Steps ────────────────────────────────────────────────────────────────────

export function showStep(step) {
  document.querySelectorAll('.step-panel').forEach(p => {
    p.classList.remove('active');
    p.setAttribute('aria-hidden', 'true');
  });

  const panel = document.getElementById(`step-${step}`);
  if (panel) {
    panel.classList.add('active');
    panel.setAttribute('aria-hidden', 'false');
  }

  document.dispatchEvent(new CustomEvent('stepChanged', { detail: step }));

  const idx = STEP_ORDER.indexOf(step);
  STEP_ORDER.forEach((s, i) => {
    const el = document.querySelector(`.stepper-item[data-step="${s}"]`);
    if (!el) return;
    el.classList.remove('active', 'done');
    el.removeAttribute('aria-current');
    const numEl = el.querySelector('.step-num');
    if (i < idx) {
      el.classList.add('done');
      if (numEl) numEl.textContent = '✓';
    } else {
      if (numEl) numEl.textContent = String(i + 1);
    }
    if (i === idx) {
      el.classList.add('active');
      el.setAttribute('aria-current', 'step');
    }
  });

  const countEl = document.getElementById('mobileStepCount');
  const titleEl = document.getElementById('mobileStepTitle');
  if (countEl && idx >= 0) countEl.textContent = `Passo ${idx + 1} de ${STEP_ORDER.length}`;
  if (titleEl) titleEl.textContent = STEP_LABELS[step] || '';
}

// ─── Loading ──────────────────────────────────────────────────────────────────

export function setLoading(active, msg = 'Aguarde...') {
  const overlay = document.getElementById('loadingOverlay');
  const text = document.getElementById('loadingText');
  if (!overlay) return;
  overlay.classList.toggle('is-active', active);
  overlay.setAttribute('aria-hidden', active ? 'false' : 'true');
  if (text) text.textContent = msg;
}

// ─── Inline Alerts ────────────────────────────────────────────────────────────

export function setInlineAlert(id, message = '', type = 'error') {
  const el = document.getElementById(id);
  if (!el) return;
  if (!message) {
    el.style.display = 'none';
    el.textContent = '';
    return;
  }
  el.className = `inline-alert inline-alert--${type}`;
  el.textContent = message;
  el.style.display = 'flex';
}

// ─── Toast ────────────────────────────────────────────────────────────────────

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const icons = { success: '✓', error: '✕', info: 'ℹ' };
  const iconEl = document.createElement('span');
  iconEl.setAttribute('aria-hidden', 'true');
  iconEl.textContent = icons[type] || 'ℹ';
  const msgEl = document.createElement('span');
  msgEl.textContent = message;

  toast.appendChild(iconEl);
  toast.appendChild(msgEl);
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 220ms ease';
    setTimeout(() => toast.remove(), 230);
  }, 3600);
}

// ─── Confirmation Dialog (with Focus Trap) ────────────────────────────────────

export function confirmAction({
  title = 'Confirmar ação',
  message = 'Tem certeza que deseja continuar?',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
} = {}) {
  const modal = document.getElementById('confirmModal');
  const titleEl = document.getElementById('confirmModalTitle');
  const bodyEl = document.getElementById('confirmModalBody');
  const btnOk = document.getElementById('confirmModalOk');
  const btnCancel = document.getElementById('confirmModalCancel');

  if (!modal || !btnOk || !btnCancel) {
    return Promise.resolve(window.confirm(message));
  }

  const prevFocused = document.activeElement;
  titleEl.textContent = title;
  bodyEl.textContent = message;
  btnOk.textContent = confirmLabel;
  btnCancel.textContent = cancelLabel;
  btnOk.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  btnCancel.focus();

  return new Promise((resolve) => {
    const cleanup = (result) => {
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      btnOk.removeEventListener('click', onOk);
      btnCancel.removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKeyDown);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
      resolve(result);
    };

    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onBackdrop = (e) => {
      if (e.target === modal) cleanup(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup(false);
        return;
      }
      if (e.key === 'Tab') {
        const focusables = [btnCancel, btnOk].filter(el => !el.disabled);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    btnOk.addEventListener('click', onOk);
    btnCancel.addEventListener('click', onCancel);
    modal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKeyDown);
  });
}

// ─── Signers List ─────────────────────────────────────────────────────────────

export function renderSignersList(signers, { onRemove, onChange }) {
  const container = document.getElementById('signersList');
  if (!container) return;
  container.innerHTML = '';

  signers.forEach((s, i) => {
    const row = document.createElement('div');
    row.className = 'signer-row';

    const nameId = `signer-name-${s.id}`;
    const emailId = `signer-email-${s.id}`;

    row.innerHTML = `
      <div class="signer-row-head">
        <div class="signer-index" aria-hidden="true">${i + 1}</div>
        <button
          type="button"
          class="btn-remove"
          data-id="${s.id}"
          aria-label="Remover signatário ${i + 1}"
          title="Remover signatário"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div>
        <label class="field-label" for="${nameId}">Nome completo *</label>
        <input
          id="${nameId}"
          class="input signer-name"
          type="text"
          placeholder="Ex.: Maria Oliveira"
          required
          data-id="${s.id}"
          data-field="name"
        />
      </div>
      <div>
        <label class="field-label" for="${emailId}">E-mail (opcional)</label>
        <input
          id="${emailId}"
          class="input signer-email"
          type="email"
          placeholder="nome@empresa.com.br"
          data-id="${s.id}"
          data-field="email"
        />
      </div>
    `;

    const nameInput = row.querySelector('.signer-name');
    const emailInput = row.querySelector('.signer-email');
    nameInput.value = s.name || '';
    emailInput.value = s.email || '';

    nameInput.addEventListener('input', () => onChange(s.id, 'name', nameInput.value));
    emailInput.addEventListener('input', () => onChange(s.id, 'email', emailInput.value));
    row.querySelector('.btn-remove').addEventListener('click', () => onRemove(s.id));

    container.appendChild(row);
  });
}

// ─── Sign / Editor Step ───────────────────────────────────────────────────────

export function renderSignStep(signer, allSigners, pageCount, alreadySigned, onSelectSigner) {
  const tabs = document.getElementById('signerTabs');
  if (tabs) {
    tabs.innerHTML = '';
    allSigners.forEach((s, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `signer-tab${s.status === 'signed' ? ' done' : ''}${s.id === signer.id ? ' current' : ''}`;
      btn.setAttribute('aria-pressed', s.id === signer.id ? 'true' : 'false');
      btn.innerHTML = `
        <span class="tab-num">${i + 1}</span>
        <span class="tab-name"></span>
        <span class="tab-status">${s.status === 'signed' ? 'Assinado ✓' : 'Pendente'}</span>
      `;
      btn.querySelector('.tab-name').textContent = s.name;
      btn.addEventListener('click', () => {
        if (onSelectSigner) onSelectSigner(i);
      });
      tabs.appendChild(btn);
    });
  }

  const pageInput = document.getElementById('sigPage');
  if (pageInput) {
    pageInput.max = pageCount;
  }

  const btnApply = document.getElementById('btnApplySignature');
  if (btnApply) {
    btnApply.textContent = alreadySigned
      ? `Atualizar assinatura`
      : `Aplicar assinatura`;
    btnApply.setAttribute(
      'aria-label',
      alreadySigned
        ? `Atualizar assinatura de ${signer.name}`
        : `Aplicar assinatura de ${signer.name}`
    );
  }

  const modalSigner = document.getElementById('signatureModalSigner');
  if (modalSigner) {
    modalSigner.textContent = `Assinatura de ${signer.name} · Use o dedo, stylus ou mouse`;
  }
}

// ─── Progress Bar ─────────────────────────────────────────────────────────────

export function updateProgress(signers, textFieldsCount = 0) {
  const signed = signers.filter(s => s.status === 'signed').length;
  const total = signers.length;
  const pct = total > 0 ? Math.round((signed / total) * 100) : 0;

  const bar = document.getElementById('progressBar');
  const label = document.getElementById('progressLabel');
  if (bar) bar.style.width = `${pct}%`;
  if (label) {
    const fieldsTxt = textFieldsCount === 1 ? '1 campo' : `${textFieldsCount} campos`;
    label.textContent = `${signed}/${total} assinaturas · ${fieldsTxt}`;
  }
}
