const path = require('path');

function parseAllowedOrigin(raw) {
  if (!raw || raw.trim() === '*') return '*';
  const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
  return parts.length === 1 ? parts[0] : parts;
}

module.exports = {
  PORT: Number(process.env.PORT) || 3001,
  ALLOWED_ORIGIN: parseAllowedOrigin(process.env.ALLOWED_ORIGIN),

  STORAGE_ROOT: process.env.STORAGE_ROOT
    ? path.resolve(process.env.STORAGE_ROOT)
    : path.join(__dirname, '../../storage'),

  RATE_LIMIT: {
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX) || 500,
  },

  UPLOAD: {
    MAX_SIZE_MB: Number(process.env.MAX_UPLOAD_MB) || 20,
  },
};
