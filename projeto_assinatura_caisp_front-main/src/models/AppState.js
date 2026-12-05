/**
 * Model: AppState
 * Estado centralizado da aplicação.
 */

const AppState = {
  docId: null,
  filename: null,
  pageCount: 0,
  dimensions: null,
  pdfUrl: null,
  signers: [],
  currentSignerIndex: 0,
  signatures: [], // { signerId, imgData, page, nx, ny, nw, nh }
  textFields: [], // { id, page, nx, ny, nw, nh, text, fontSize, color }
  status: 'idle', // idle | uploading | signing | finalized
  dirty: false,

  reset() {
    this.docId = null;
    this.filename = null;
    this.pageCount = 0;
    this.dimensions = null;

    if (this.pdfUrl) {
      URL.revokeObjectURL(this.pdfUrl);
    }
    this.pdfUrl = null;

    this.signers = [];
    this.currentSignerIndex = 0;
    this.signatures = [];
    this.textFields = [];
    this.status = 'idle';
    this.dirty = false;
  },

  markDirty() {
    if (this.docId && this.status !== 'finalized') {
      this.dirty = true;
    }
  },

  currentSigner() {
    return this.signers[this.currentSignerIndex] || null;
  },

  allSigned() {
    return this.signers.length > 0 &&
      this.signers.every(s => s.status === 'signed');
  },

  signerIsSigned(signerId) {
    return this.signatures.some(s => String(s.signerId) === String(signerId));
  },
};

export default AppState;
