const path = require('path');
const fs = require('fs');
const Session = require('../models/Session');
const { applySignaturesToPDF } = require('../utils/pdfSigner');
const { sanitizeTextFields } = require('./documentController');
const sendSignedDocumentEmail = require('../middleware/mailer');

// ─── Helpers ──────────────────────────────────────────────────────────────────

function validateBase64Image(imgData) {
  return typeof imgData === 'string' && imgData.startsWith('data:image/');
}

// ─── POST /api/signatures/:docId/signers ──────────────────────────────────────

async function addSigners(req, res, next) {
  try {
    const session = await Session.findById(req.params.docId);
    if (!session) return res.status(404).json({ error: 'Documento não encontrado. Faça o upload primeiro.' });

    const { signers } = req.body;
    if (!Array.isArray(signers) || signers.length === 0) {
      return res.status(400).json({ error: 'Envie um array "signers" com pelo menos um item.' });
    }

    const validated = signers.map((s, i) => {
      if (!s.name || typeof s.name !== 'string') {
        throw Object.assign(
          new Error(`Signatário ${i + 1}: campo "name" obrigatório.`),
          { status: 400 }
        );
      }
      return {
        id: s.id || String(Date.now() + i),
        name: s.name.trim(),
        email: s.email?.trim() || null,
        status: s.status || 'pending',
      };
    });

    session.signers = validated;
    await Session.save(session.docId, session);

    res.json({ signers: session.signers });
  } catch (err) {
    next(err);
  }
}

// ─── POST /api/signatures/:docId/apply ───────────────────────────────────────

async function applySignature(req, res, next) {
  try {
    const session = await Session.findById(req.params.docId);
    if (!session) return res.status(404).json({ error: 'Documento não encontrado. Faça o upload primeiro.' });

    if (session.status === 'finalized') {
      return res.status(400).json({ error: 'Documento já finalizado.' });
    }

    const { signerId, imgData, page, nx, ny, nw, nh } = req.body;

    if (!signerId) return res.status(400).json({ error: 'Campo "signerId" obrigatório.' });
    if (!validateBase64Image(imgData)) return res.status(400).json({ error: 'Campo "imgData" inválido. Envie uma imagem base64 válida (data:image/...).' });
    if (!page || Number(page) < 1 || Number(page) > session.pageCount) {
      return res.status(400).json({ error: 'Campo "page" inválido.' });
    }
    if (nx == null || ny == null) return res.status(400).json({ error: 'Campos "nx" e "ny" obrigatórios.' });

    const signer = session.signers.find(s => String(s.id) === String(signerId));
    if (!signer) return res.status(404).json({ error: `Signatário "${signerId}" não encontrado. Cadastre-o primeiro em /signers.` });

    // Remove assinatura anterior do mesmo signatário (permite re-assinar)
    session.signatures = session.signatures.filter(s => String(s.signerId) !== String(signerId));

    session.signatures.push({
      signerId: String(signerId),
      imgData,
      page: Number(page),
      nx: Number(nx),
      ny: Number(ny),
      nw: nw != null ? Number(nw) : 0.28,
      nh: nh != null ? Number(nh) : 0.06,
      appliedAt: new Date().toISOString(),
    });

    signer.status = 'signed';
    session.status = 'pending';
    await Session.save(session.docId, session);

    console.log(`[apply] docId=${session.docId} signatário="${signer.name}" pág=${page} nx=${Number(nx).toFixed(3)} ny=${Number(ny).toFixed(3)}`);

    res.json({
      message: `Assinatura de "${signer.name}" registrada.`,
      signaturesCount: session.signatures.length,
      signers: session.signers,
    });
  } catch (err) {
    next(err);
  }
}

// ─── POST /api/signatures/:docId/finalize ────────────────────────────────────

async function finalize(req, res, next) {
  try {
    const session = await Session.findById(req.params.docId);
    if (!session) return res.status(404).json({ error: 'Documento não encontrado. Faça o upload primeiro.' });

    // Se já finalizado, devolve o resultado anterior
    if (session.status === 'finalized') {
      return res.json({
        message: 'Documento já finalizado.',
        downloadUrl: `/downloads/${path.basename(session.signedPath)}`,
        filename: path.basename(session.signedPath),
        hash: session.hash,
      });
    }

    // Permite enviar textFields diretamente no finalize se fornecidos
    const incomingFields = req.body?.textFields ?? req.body?.fields;
    if (Array.isArray(incomingFields)) {
      session.textFields = sanitizeTextFields(incomingFields, session.pageCount);
    }

    const hasTextFields = Array.isArray(session.textFields) && session.textFields.some(f => f.text && f.text.trim());
    if (session.signatures.length === 0 && !hasTextFields) {
      return res.status(400).json({ error: 'Nenhuma assinatura ou campo de texto preenchido.' });
    }

    // Monta nome do arquivo com base nos signatários
    const signedNames = session.signers
      .filter(s => s.status === 'signed')
      .map(s => s.name.trim().replace(/\s+/g, '-'))
      .join('_');

    const customName = signedNames
      ? signedNames.substring(0, 100)
      : session.originalName;

    const outPath = Session.signedPath(session.docId, customName);

    const result = await applySignaturesToPDF(
      session.uploadPath,
      session.signatures,
      session.signers,
      outPath,
      session.textFields || [],
    );

    session.status = 'finalized';
    session.signedPath = result.outputPath;
    session.hash = result.hash;
    session.finalizedAt = new Date().toISOString();
    await Session.save(session.docId, session);

    const filename = path.basename(result.outputPath);
    console.log(`[finalize] docId=${session.docId} hash=${result.hash.slice(0, 12)}... tamanho=${result.sizeKb}KB`);

    // ─── Disparo de e-mails ────────────────────────────────────────────────
    if (process.env.MAIL_HOST && process.env.MAIL_USER && process.env.MAIL_PASS) {
      try {
        const pdfBuffer = fs.readFileSync(result.outputPath);
        const signatariosComEmail = session.signers.filter(s => s.email);

        if (signatariosComEmail.length > 0) {
          await Promise.all(
            signatariosComEmail.map(signer =>
              sendSignedDocumentEmail({
                toEmail: signer.email,
                toName: signer.name,
                documentName: session.originalName,
                pdfBuffer,
                fileName: filename,
              })
            )
          );
          console.log(`[email] ${signatariosComEmail.length} e-mail(s) enviado(s) para docId=${session.docId}`);
        }
      } catch (emailErr) {
        console.error('[ERRO] Falha ao enviar cópias por e-mail:', emailErr);
      }
    }

    res.json({
      message: 'Documento finalizado com sucesso.',
      downloadUrl: `/downloads/${filename}`,
      filename,
      hash: result.hash,
      sizeKb: result.sizeKb,
      pageCount: result.pageCount,
      signedAt: session.finalizedAt,
    });
  } catch (err) {
    next(err);
  }
}

// ─── GET /api/signatures/:docId/status ───────────────────────────────────────

async function getStatus(req, res, next) {
  try {
    const session = await Session.findById(req.params.docId);
    if (!session) return res.status(404).json({ error: 'Documento não encontrado. Faça o upload primeiro.' });

    const pending = session.signers.filter(s => s.status === 'pending').map(s => s.name);
    const signed = session.signers.filter(s => s.status === 'signed').map(s => s.name);

    res.json({
      docId: session.docId,
      filename: session.originalName,
      status: session.status,
      progress: `${signed.length}/${session.signers.length}`,
      signed,
      pending,
      textFieldsCount: (session.textFields || []).length,
      hash: session.hash || null,
      downloadUrl: session.signedPath
        ? `/downloads/${path.basename(session.signedPath)}`
        : null,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { addSigners, applySignature, finalize, getStatus };
