/**
 * Controller: Document
 *
 * Responsável pelas operações sobre documentos PDF:
 * upload, leitura de metadados, campos de texto, listagem e remoção de temporários.
 */

const fs = require('fs');
const Session = require('../models/Session');
const { getPDFInfo } = require('../utils/pdfSigner');

function sanitizeTextFields(fields, pageCount) {
  if (!Array.isArray(fields)) {
    throw Object.assign(new Error('Envie um array "textFields" válido.'), { status: 400 });
  }

  return fields.map((f, idx) => {
    const page = Number(f.page);
    if (!Number.isFinite(page) || page < 1 || (pageCount && page > pageCount)) {
      throw Object.assign(new Error(`Campo de texto ${idx + 1}: página inválida.`), { status: 400 });
    }
    if (f.nx == null || f.ny == null || f.nw == null || f.nh == null) {
      throw Object.assign(new Error(`Campo de texto ${idx + 1}: coordenadas inválidas.`), { status: 400 });
    }
    return {
      id: String(f.id || `tf_${Date.now()}_${idx}`),
      page,
      nx: Number(f.nx),
      ny: Number(f.ny),
      nw: Number(f.nw),
      nh: Number(f.nh),
      text: typeof f.text === 'string' ? f.text : '',
      fontSize: Math.max(6, Math.min(Number(f.fontSize) || 12, 72)),
      color: typeof f.color === 'string' ? f.color : '#111111',
    };
  });
}

// POST /api/documents/upload
async function upload(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
    }

    const info = await getPDFInfo(req.file.path);

    const session = await Session.create({
      originalName: req.file.originalname,
      uploadPath: req.file.path,
      pageCount: info.pageCount,
      dimensions: info.dimensions,
    });

    // Renomeia arquivo para o path definitivo com docId
    const finalPath = Session.uploadPath(session.docId, req.file.originalname);
    fs.renameSync(req.file.path, finalPath);
    session.uploadPath = finalPath;
    await Session.save(session.docId, session);

    console.log(`[upload] docId=${session.docId} arquivo="${req.file.originalname}" páginas=${info.pageCount}`);

    res.status(201).json({
      docId: session.docId,
      filename: req.file.originalname,
      pageCount: info.pageCount,
      dimensions: info.dimensions,
      message: 'Documento recebido. Use o docId para as próximas operações.',
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/documents/:docId
async function getById(req, res, next) {
  try {
    const session = await Session.findById(req.params.docId);
    if (!session) return res.status(404).json({ error: 'Documento não encontrado.' });

    // Não expõe o caminho absoluto no disco
    const { uploadPath: _u, ...safe } = session;
    res.json(safe);
  } catch (err) {
    next(err);
  }
}

// PUT /api/documents/:docId/fields
async function updateFields(req, res, next) {
  try {
    const session = await Session.findById(req.params.docId);
    if (!session) return res.status(404).json({ error: 'Documento não encontrado.' });

    if (session.status === 'finalized') {
      return res.status(400).json({ error: 'Documento já finalizado.' });
    }

    const rawFields = req.body.textFields ?? req.body.fields ?? [];
    session.textFields = sanitizeTextFields(rawFields, session.pageCount);
    await Session.save(session.docId, session);

    res.json({
      message: 'Campos de texto atualizados.',
      textFields: session.textFields,
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/documents
function list(req, res) {
  res.json({ files: Session.listSigned() });
}

// DELETE /api/documents/:docId
async function remove(req, res, next) {
  try {
    const session = await Session.findById(req.params.docId);
    if (!session) return res.status(404).json({ error: 'Documento não encontrado.' });

    await Session.deleteTemp(req.params.docId);
    res.json({ message: 'Arquivos temporários removidos.' });
  } catch (err) {
    next(err);
  }
}

module.exports = { upload, getById, updateFields, list, remove, sanitizeTextFields };
