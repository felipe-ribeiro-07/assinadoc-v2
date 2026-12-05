const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { PDFDocument, degrees } = require('pdf-lib');

const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'assinedoc-test-'));
process.env.STORAGE_ROOT = tmpStorage;

const { app } = require('../src/server');
const { ensureDirectories } = require('../src/models/Session');
const {
  getVisualPageInfo,
  normalizedBoxToPdfPlacement,
  normalizedBoxOffsetToPdfPoint,
} = require('../src/utils/pdfCoordinates');

async function testCoordinateMath() {
  const doc = await PDFDocument.create();
  const p0 = doc.addPage([600, 800]);
  const p90 = doc.addPage([600, 800]);
  p90.setRotation(degrees(90));
  const p180 = doc.addPage([600, 800]);
  p180.setRotation(degrees(180));
  const p270 = doc.addPage([600, 800]);
  p270.setRotation(degrees(270));
  const pCrop = doc.addPage([600, 800]);
  pCrop.setCropBox(50, 100, 400, 500);

  // Page 0: top-left (0.1, 0.2), size (0.3, 0.1) => vis=(60, 160, 180, 80) => pdfXY=(60, 560)
  const r0 = normalizedBoxToPdfPlacement(p0, { nx: 0.1, ny: 0.2, nw: 0.3, nh: 0.1 });
  assert.strictEqual(Math.round(r0.x), 60);
  assert.strictEqual(Math.round(r0.y), 560);
  assert.strictEqual(Math.round(r0.width), 180);
  assert.strictEqual(Math.round(r0.height), 80);

  // Page 90: visual 800x600
  const info90 = getVisualPageInfo(p90);
  assert.strictEqual(info90.visualWidth, 800);
  assert.strictEqual(info90.visualHeight, 600);
  const r90 = normalizedBoxToPdfPlacement(p90, { nx: 0.1, ny: 0.2, nw: 0.3, nh: 0.1 });
  assert.strictEqual(Math.round(r90.x), 180);
  assert.strictEqual(Math.round(r90.y), 80);
  assert.strictEqual(Math.round(r90.width), 240);
  assert.strictEqual(Math.round(r90.height), 60);

  // Page 180
  const r180 = normalizedBoxToPdfPlacement(p180, { nx: 0.1, ny: 0.2, nw: 0.3, nh: 0.1 });
  assert.strictEqual(Math.round(r180.x), 540);
  assert.strictEqual(Math.round(r180.y), 240);

  // Page 270
  const r270 = normalizedBoxToPdfPlacement(p270, { nx: 0.1, ny: 0.2, nw: 0.3, nh: 0.1 });
  assert.strictEqual(Math.round(r270.x), 420);
  assert.strictEqual(Math.round(r270.y), 720);

  // CropBox
  const rCrop = normalizedBoxToPdfPlacement(pCrop, { nx: 0.1, ny: 0.2, nw: 0.3, nh: 0.1 });
  assert.strictEqual(Math.round(rCrop.x), 90);
  assert.strictEqual(Math.round(rCrop.y), 450);

  // Shared offset point helper (used for text baseline)
  const t0 = normalizedBoxOffsetToPdfPoint(p0, { nx: 0.1, ny: 0.2, nw: 0.3, nh: 0.1 }, 4, 12);
  assert.strictEqual(Math.round(t0.x), 64);
  assert.strictEqual(Math.round(t0.y), 800 - 160 - 12);

  console.log('[PASS] Coordinate math across 0/90/180/270 rotations and CropBox');
}

async function testApiFlow() {
  ensureDirectories();
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.strictEqual(healthRes.status, 200);
    const health = await healthRes.json();
    assert.strictEqual(health.status, 'ok');

    // 2. Create 2-page sample PDF (page 2 rotated 90 deg)
    const srcPdf = await PDFDocument.create();
    srcPdf.addPage([595, 842]);
    const page2 = srcPdf.addPage([595, 842]);
    page2.setRotation(degrees(90));
    const pdfBuffer = Buffer.from(await srcPdf.save());

    const form = new FormData();
    form.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), 'contrato.pdf');

    const uploadRes = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      body: form,
    });
    assert.strictEqual(uploadRes.status, 201);
    const uploaded = await uploadRes.json();
    assert.strictEqual(uploaded.pageCount, 2);
    assert.strictEqual(uploaded.dimensions[1].width, 842);
    assert.strictEqual(uploaded.dimensions[1].height, 595);

    // 3. Add 2 signers
    const signersRes = await fetch(`${baseUrl}/api/signatures/${uploaded.docId}/signers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signers: [
          { id: '1', name: 'Maria Silva', email: '' },
          { id: '2', name: 'Joao Souza', email: '' },
        ],
      }),
    });
    assert.strictEqual(signersRes.status, 200);

    // 4. Save fillable text fields across page 1 and page 2
    const fieldsRes = await fetch(`${baseUrl}/api/documents/${uploaded.docId}/fields`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        textFields: [
          {
            id: 'tf1',
            page: 1,
            nx: 0.1,
            ny: 0.15,
            nw: 0.4,
            nh: 0.06,
            text: 'Maria Silva\nCPF 123.456.789-00',
            fontSize: 12,
            color: '#111111',
          },
          {
            id: 'tf2',
            page: 2,
            nx: 0.5,
            ny: 0.25,
            nw: 0.3,
            nh: 0.05,
            text: 'Ibiuna, 05/12/2026',
            fontSize: 14,
            color: '#1e3a8a',
          },
        ],
      }),
    });
    assert.strictEqual(fieldsRes.status, 200);
    const fieldsData = await fieldsRes.json();
    assert.strictEqual(fieldsData.textFields.length, 2);

    // 5. Apply signatures on page 1 and page 2
    const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAE0lEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
    for (const [idx, signerId] of ['1', '2'].entries()) {
      const applyRes = await fetch(`${baseUrl}/api/signatures/${uploaded.docId}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signerId,
          imgData: pngDataUrl,
          page: idx + 1,
          nx: 0.2,
          ny: 0.7,
          nw: 0.28,
          nh: 0.075,
        }),
      });
      assert.strictEqual(applyRes.status, 200);
    }

    // 6. Finalize and download
    const finRes = await fetch(`${baseUrl}/api/signatures/${uploaded.docId}/finalize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.strictEqual(finRes.status, 200);
    const finalized = await finRes.json();
    assert.ok(finalized.downloadUrl.startsWith('/downloads/'));
    assert.strictEqual(finalized.pageCount, 2);

    const dlRes = await fetch(`${baseUrl}${finalized.downloadUrl}`);
    assert.strictEqual(dlRes.status, 200);
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    const outDoc = await PDFDocument.load(dlBuf);
    assert.strictEqual(outDoc.getPageCount(), 2);

    console.log('[PASS] Full API workflow (upload, signers, multi-page text fields, multi-signer apply, finalize, download)');
  } finally {
    server.close();
  }
}

(async () => {
  try {
    await testCoordinateMath();
    await testApiFlow();
  } finally {
    fs.rmSync(tmpStorage, { recursive: true, force: true });
  }
})();
