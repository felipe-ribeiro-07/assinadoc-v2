/**
 * Controller: Signers
 * Gerencia o passo 2: cadastro de signatários com validação clara e confirmação ao remover.
 */

import { SignatureService } from '../models/ApiService.js';
import AppState from '../models/AppState.js';
import {
  showToast,
  showStep,
  setLoading,
  setInlineAlert,
  confirmAction,
  renderSignersList,
} from '../views/UI.js';

const SignersController = {
  _signers: [],

  init() {
    document.getElementById('btnAddSigner')?.addEventListener('click', () => this._addRow());
    document.getElementById('btnConfirmSigners')?.addEventListener('click', () => this._submit());
    document.getElementById('btnBackToUpload')?.addEventListener('click', () => showStep('upload'));
    this.reset();
  },

  reset() {
    this._signers = [{ id: Date.now(), name: '', email: '' }];
    setInlineAlert('signersAlert', '');
    this._render();
  },

  _render() {
    renderSignersList(this._signers, {
      onRemove: (id) => this._removeRow(id),
      onChange: (id, field, val) => this._updateRow(id, field, val),
    });
  },

  _addRow() {
    this._signers.push({ id: Date.now() + Math.floor(Math.random() * 1000), name: '', email: '' });
    setInlineAlert('signersAlert', '');
    this._render();
    const inputs = document.querySelectorAll('#signersList .signer-name');
    inputs[inputs.length - 1]?.focus();
  },

  async _removeRow(id) {
    if (this._signers.length === 1) {
      setInlineAlert('signersAlert', 'É necessário manter pelo menos um signatário.', 'warning');
      return;
    }

    const target = this._signers.find(s => s.id === id);
    if (target && (target.name.trim() || target.email.trim())) {
      const ok = await confirmAction({
        title: 'Remover signatário',
        message: `Deseja remover "${target.name.trim() || 'este signatário'}" da lista?`,
        confirmLabel: 'Remover',
        danger: true,
      });
      if (!ok) return;
    }

    this._signers = this._signers.filter(s => s.id !== id);
    setInlineAlert('signersAlert', '');
    this._render();
  },

  _updateRow(id, field, val) {
    const s = this._signers.find(item => item.id === id);
    if (s) s[field] = val;
    setInlineAlert('signersAlert', '');
  },

  async _submit() {
    const valid = this._signers.filter(s => s.name.trim());
    if (valid.length === 0) {
      setInlineAlert(
        'signersAlert',
        'Informe o nome completo de pelo menos um signatário para continuar.',
        'error'
      );
      document.querySelector('#signersList .signer-name')?.focus();
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const badEmail = valid.find(s => s.email.trim() && !emailRegex.test(s.email.trim()));
    if (badEmail) {
      setInlineAlert(
        'signersAlert',
        `O e-mail "${badEmail.email.trim()}" parece inválido. Corrija-o ou deixe o campo em branco.`,
        'error'
      );
      return;
    }

    setInlineAlert('signersAlert', '');
    setLoading(true, 'Salvando signatários...');
    try {
      const data = await SignatureService.addSigners(
        AppState.docId,
        valid.map(s => ({ id: String(s.id), name: s.name.trim(), email: s.email.trim() || null }))
      );

      AppState.signers = data.signers;
      AppState.currentSignerIndex = 0;
      AppState.markDirty();
      showToast('Signatários salvos! Agora edite e assine o documento.', 'success');
      showStep('sign');
    } catch (err) {
      setInlineAlert('signersAlert', err.message, 'error');
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  },
};

export default SignersController;
