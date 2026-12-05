const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
const fs = require('fs');
const crypto = require('crypto');
const {
  getVisualPageInfo,
  visualPointToPdfPoint,
  normalizedBoxToVisualRect,
  normalizedBoxToPdfPlacement,
  normalizedBoxOffsetToPdfPoint,
} = require('./pdfCoordinates');

const FIELD_PADDING_X_PT = 4;
const FIELD_PADDING_Y_PT = 3;
const FIELD_LINE_HEIGHT_RATIO = 1.2;

function parseHexColor(hex) {
  if (typeof hex !== 'string') return rgb(0.07, 0.07, 0.07);
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return rgb(0.07, 0.07, 0.07);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

/**
 * Wraps text into lines that fit within maxWidth using font metrics,
 * preserving explicit newlines and breaking long words if necessary.
 */
function wrapTextLines(text, font, fontSize, maxWidth) {
  const paragraphs = String(text).replace(/\r\n/g, '\n').split('\n');
  const lines = [];

  for (const para of paragraphs) {
    if (para === '') {
      lines.push('');
      continue;
    }

    const words = para.split(/(\s+)/);
    let currentLine = '';

    for (const token of words) {
      const candidate = currentLine + token;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine.trimEnd()) {
          lines.push(currentLine.trimEnd());
          currentLine = token.trimStart();
        } else {
          // Single token wider than maxWidth: break character by character
          let chunk = '';
          for (const ch of token) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          currentLine = chunk;
        }
      }
    }

    if (currentLine !== '') {
      lines.push(currentLine.trimEnd());
    }
  }

  return lines;
}

async function applySignaturesToPDF(pdfPath, signatures, signers, outputPath, textFields = []) {
  const existingBytes = fs.readFileSync(pdfPath);
  const pdfDoc = await PDFDocument.load(existingBytes);
  const pages = pdfDoc.getPages();
  const pageCount = pages.length;
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // ── 1. Campos de texto preenchíveis ────────────────────────────────────────
  for (const field of textFields || []) {
    if (!field || typeof field.text !== 'string' || field.text.trim() === '') continue;

    const pageIndex = (Number(field.page) || 1) - 1;
    if (pageIndex < 0 || pageIndex >= pageCount) continue;

    const page = pages[pageIndex];
    const rect = normalizedBoxToVisualRect(page, field);

    const fontSize = Math.max(6, Math.min(Number(field.fontSize) || 12, 72));
    const lineHeight = fontSize * FIELD_LINE_HEIGHT_RATIO;
    const maxWidth = Math.max(4, rect.visW - FIELD_PADDING_X_PT * 2);
    const availableHeight = Math.max(lineHeight, rect.visH - FIELD_PADDING_Y_PT);

    const fullHeight = font.heightAtSize(fontSize, { descender: true });
    const capHeight = font.heightAtSize(fontSize, { descender: false });
    const halfLeading = Math.max(0, (lineHeight - fullHeight) / 2);
    const firstLineBaselineOffset = FIELD_PADDING_Y_PT + halfLeading + capHeight;

    const lines = wrapTextLines(field.text, font, fontSize, maxWidth);
    const color = parseHexColor(field.color);

    for (let i = 0; i < lines.length; i++) {
      if ((i + 1) * lineHeight > availableHeight + lineHeight * 0.25) break;
      const lineText = lines[i];
      if (!lineText) continue;

      const baselineOffsetY = firstLineBaselineOffset + i * lineHeight;
      const anchor = normalizedBoxOffsetToPdfPoint(
        page,
        field,
        FIELD_PADDING_X_PT,
        baselineOffsetY
      );

      page.drawText(lineText, {
        x: anchor.x,
        y: anchor.y,
        size: fontSize,
        font,
        color,
        rotate: anchor.rotate,
      });
    }

    console.log(
      `[pdfSigner:text] pág=${field.page}`,
      `| visXY=(${rect.visX.toFixed(1)}, ${rect.visY.toFixed(1)})`,
      `| visWH=(${rect.visW.toFixed(1)}, ${rect.visH.toFixed(1)})`,
      `| fontSize=${fontSize} rot=${rect.rotation}`
    );
  }

  // ── 2. Assinaturas ─────────────────────────────────────────────────────────
  for (const sig of signatures || []) {
    const pageIndex = (Number(sig.page) || 1) - 1;
    if (pageIndex < 0 || pageIndex >= pageCount) continue;

    const page = pages[pageIndex];
    const placement = normalizedBoxToPdfPlacement(page, sig);

    if (sig.imgData) {
      const base64 = sig.imgData.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      const imgBytes = Buffer.from(base64, 'base64');
      const pdfImage = sig.imgData.includes('image/png')
        ? await pdfDoc.embedPng(imgBytes)
        : await pdfDoc.embedJpg(imgBytes);

      page.drawImage(pdfImage, {
        x: placement.x,
        y: placement.y,
        width: placement.width,
        height: placement.height,
        rotate: placement.rotate,
      });

      console.log(
        `[pdfSigner:sig] pág=${sig.page}`,
        `| pdfXY=(${placement.x.toFixed(1)}, ${placement.y.toFixed(1)})`,
        `| visXY=(${placement.visX.toFixed(1)}, ${placement.visY.toFixed(1)})`,
        `| visWH=(${placement.visW.toFixed(1)}, ${placement.visH.toFixed(1)})`,
        `| visualPage=(${placement.visualWidth.toFixed(1)}, ${placement.visualHeight.toFixed(1)}) rot=${placement.rotation}`
      );
    }
  }

  // ── 3. Rodapé de auditoria ─────────────────────────────────────────────────
  const lastPage = pages[pageCount - 1];
  const lastInfo = getVisualPageInfo(lastPage);
  const timestamp = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const signerNames = (signers || [])
    .filter(s => s.status === 'signed')
    .map(s => s.name)
    .join(', ');

  const auditText = signerNames
    ? `Assinado eletronicamente em ${timestamp} | Signatários: ${signerNames}`
    : `Documento preenchido eletronicamente em ${timestamp}`;

  const footerAnchor = visualPointToPdfPoint(
    lastInfo.box,
    lastInfo.rotation,
    10,
    lastInfo.visualHeight - 10
  );
  const { degrees } = require('pdf-lib');

  lastPage.drawText(auditText, {
    x: footerAnchor.x,
    y: footerAnchor.y,
    size: 7,
    font,
    color: rgb(0.5, 0.5, 0.5),
    maxWidth: Math.max(50, lastInfo.visualWidth - 20),
    rotate: degrees(lastInfo.rotation),
  });

  // ── 4. Metadados ───────────────────────────────────────────────────────────
  pdfDoc.setTitle(pdfDoc.getTitle() || 'Documento Assinado');
  pdfDoc.setSubject('Assinado eletronicamente via AssineDoc');
  pdfDoc.setCreationDate(new Date());
  pdfDoc.setModificationDate(new Date());
  pdfDoc.setKeywords(['assinatura', 'eletrônica', 'AssineDoc']);

  // ── 5. Salva ───────────────────────────────────────────────────────────────
  const pdfBytes = await pdfDoc.save();
  fs.writeFileSync(outputPath, pdfBytes);

  const hash = crypto.createHash('sha256').update(pdfBytes).digest('hex');
  return { outputPath, hash, pageCount, sizeKb: Math.round(pdfBytes.length / 1024) };
}

async function getPDFInfo(pdfPath) {
  const bytes = fs.readFileSync(pdfPath);
  const pdfDoc = await PDFDocument.load(bytes);
  const pages = pdfDoc.getPages();
  return {
    pageCount: pages.length,
    dimensions: pages.map((p, i) => {
      const { visualWidth, visualHeight, rotation } = getVisualPageInfo(p);
      return {
        page: i + 1,
        width: Math.round(visualWidth),
        height: Math.round(visualHeight),
        rotation,
      };
    }),
  };
}

module.exports = {
  applySignaturesToPDF,
  getPDFInfo,
  FIELD_PADDING_X_PT,
  FIELD_PADDING_Y_PT,
  FIELD_LINE_HEIGHT_RATIO,
};
