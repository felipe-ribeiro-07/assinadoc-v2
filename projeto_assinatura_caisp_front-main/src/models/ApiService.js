/**
 * Model: ApiService
 * Centraliza a comunicação com o backend AssineDoc.
 */

function getBaseUrl() {
  if (typeof window !== 'undefined' && window.__API_BASE__ !== undefined) {
    return window.__API_BASE__;
  }
  return 'http://localhost:3001';
}

async function request(method, path, body = null, isFormData = false) {
  const opts = { method, headers: {} };

  if (body && !isFormData) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  } else if (body) {
    opts.body = body; // FormData
  }

  const res = await fetch(`${getBaseUrl()}${path}`, opts);
  const data = await res.json();

  if (!res.ok) {
    const err = new Error(data.error || `Erro ${res.status}`);
    err.status = res.status;
    throw err;
  }

  return data;
}

// ─── DocumentService ──────────────────────────────────────────────────────────

const DocumentService = {
  async checkHealth() {
    return request('GET', '/health');
  },

  async upload(file) {
    const form = new FormData();
    form.append('file', file);
    return request('POST', '/api/documents/upload', form, true);
  },

  async getById(docId) {
    return request('GET', `/api/documents/${docId}`);
  },

  async updateFields(docId, textFields) {
    return request('PUT', `/api/documents/${docId}/fields`, { textFields });
  },

  async listSigned() {
    return request('GET', '/api/documents');
  },

  async remove(docId) {
    return request('DELETE', `/api/documents/${docId}`);
  },

  getDownloadUrl(downloadUrl) {
    return `${getBaseUrl()}${downloadUrl}`;
  },
};

// ─── SignatureService ─────────────────────────────────────────────────────────

const SignatureService = {
  async addSigners(docId, signers) {
    return request('POST', `/api/signatures/${docId}/signers`, { signers });
  },

  async applySignature(docId, payload) {
    return request('POST', `/api/signatures/${docId}/apply`, payload);
  },

  async finalize(docId, textFields = null) {
    const body = Array.isArray(textFields) ? { textFields } : {};
    return request('POST', `/api/signatures/${docId}/finalize`, body);
  },

  async getStatus(docId) {
    return request('GET', `/api/signatures/${docId}/status`);
  },
};

export { DocumentService, SignatureService };
