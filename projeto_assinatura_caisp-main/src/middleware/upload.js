const multer = require('multer');
const { DIRS } = require('../models/Session');
const config = require('../config');

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, DIRS.uploads);
  },
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `tmp_${Date.now()}_${safe}`);
  },
});

function fileFilter(req, file, cb) {
  if (file.mimetype !== 'application/pdf') {
    return cb(Object.assign(new Error('Apenas arquivos PDF são aceitos.'), { status: 400 }));
  }
  cb(null, true);
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: config.UPLOAD.MAX_SIZE_MB * 1024 * 1024 },
});

function handleUploadError(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: `Arquivo muito grande. Máximo: ${config.UPLOAD.MAX_SIZE_MB}MB.` });
    }
    return res.status(400).json({ error: err.message });
  }
  next(err);
}

module.exports = { upload, handleUploadError };
