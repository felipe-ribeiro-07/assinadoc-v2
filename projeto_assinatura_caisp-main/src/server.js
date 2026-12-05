require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const config = require('./config');
const { ensureDirectories, DIRS } = require('./models/Session');
const documentRoutes = require('./routes/documents');
const signatureRoutes = require('./routes/signatures');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Garante que as pastas de armazenamento existem
ensureDirectories();

// ─── Segurança ────────────────────────────────────────────────────────────────
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

app.use(cors({
  origin: config.ALLOWED_ORIGIN,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type'],
}));

app.use('/api/', rateLimit({
  windowMs: config.RATE_LIMIT.windowMs,
  max: config.RATE_LIMIT.max,
  message: { error: 'Muitas requisições. Tente novamente em 15 minutos.' },
}));

// ─── Middlewares ──────────────────────────────────────────────────────────────
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));

// ─── Rotas ────────────────────────────────────────────────────────────────────
app.use('/api/documents', documentRoutes);
app.use('/api/signatures', signatureRoutes);

// Servir PDFs finalizados para download
app.use('/downloads', express.static(DIRS.signed, {
  setHeaders: (res) => res.setHeader('Content-Disposition', 'attachment'),
}));

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    storage: 'disk',
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime()) + 's',
  });
});

// ─── 404 ──────────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: `Rota não encontrada: ${req.method} ${req.path}` });
});

// ─── Erros globais ────────────────────────────────────────────────────────────
app.use(errorHandler);

function start() {
  ensureDirectories();
  app.listen(config.PORT, () => {
    console.log(`\n🖊  AssineDoc backend rodando em http://localhost:${config.PORT}`);
    console.log(`📁  PDFs salvos em: ${DIRS.signed}`);
    console.log(`📋  Health check: http://localhost:${config.PORT}/health\n`);
  });
}

if (require.main === module) {
  start();
}

module.exports = { app, start };
