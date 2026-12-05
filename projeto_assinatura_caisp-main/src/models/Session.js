/**
 * Model: Session
 *
 * Representa o estado persistido de um documento em andamento.
 * Utiliza arquivos JSON no disco como mecanismo de persistência.
 */

const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const config = require('../config');

const DIRS = {
  uploads:  path.join(config.STORAGE_ROOT, 'uploads'),
  signed:   path.join(config.STORAGE_ROOT, 'signed'),
  sessions: path.join(config.STORAGE_ROOT, 'sessions'),
};

function ensureDirectories() {
  Object.values(DIRS).forEach(dir => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      console.log(`[storage] Pasta criada: ${dir}`);
    }
  });
}

function uploadPath(docId, filename) {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(DIRS.uploads, `${docId}_${safe}`);
}

function signedPath(docId, filename) {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.pdf$/i, '');
  return path.join(DIRS.signed, `${safe}_${docId.slice(0, 8)}.pdf`);
}

function sessionPath(docId) {
  return path.join(DIRS.sessions, `${docId}.json`);
}

function create(data) {
  const docId = uuidv4();
  const session = {
    docId,
    originalName: data.originalName,
    uploadPath: data.uploadPath,
    uploadedAt: new Date().toISOString(),
    pageCount: data.pageCount,
    dimensions: data.dimensions,
    signers: [],
    signatures: [],
    textFields: [],
    status: 'pending',
    signedPath: null,
    hash: null,
    finalizedAt: null,
  };
  save(docId, session);
  return session;
}

function save(docId, data) {
  fs.writeFileSync(sessionPath(docId), JSON.stringify(data, null, 2), 'utf-8');
}

function findById(docId) {
  const p = sessionPath(docId);
  if (!fs.existsSync(p)) return null;
  const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
  if (!Array.isArray(parsed.textFields)) parsed.textFields = [];
  return parsed;
}

function deleteTemp(docId) {
  const session = findById(docId);
  if (session?.uploadPath && fs.existsSync(session.uploadPath)) {
    fs.unlinkSync(session.uploadPath);
  }
  const sp = sessionPath(docId);
  if (fs.existsSync(sp)) fs.unlinkSync(sp);
}

function listSigned() {
  if (!fs.existsSync(DIRS.signed)) return [];
  return fs.readdirSync(DIRS.signed)
    .filter(f => f.endsWith('.pdf'))
    .map(f => {
      const stat = fs.statSync(path.join(DIRS.signed, f));
      return {
        filename: f,
        sizeKb: Math.round(stat.size / 1024),
        createdAt: stat.birthtime.toISOString(),
        downloadUrl: `/downloads/${f}`,
      };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

module.exports = {
  DIRS,
  ensureDirectories,
  uploadPath,
  signedPath,
  create,
  save,
  findById,
  deleteTemp,
  listSigned,
};
