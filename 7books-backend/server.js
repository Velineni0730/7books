// 7books-backend/server.js
const config = require('./config/env');

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const compression = require('compression');

const app = express();
app.set('trust proxy', 1); // behind Render's proxy

// CORS configuration
const corsOptions = {
  origin: [
    ...config.extraOrigins,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://7books.vercel.app',
    'https://7books-frontend.vercel.app',
    /\.vercel\.app$/
  ],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

app.use(cors(corsOptions));
app.use(compression());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Serve only book assets (covers + figures). Folder names are random UUIDs; original PDFs live in
// uploads/private and are never served.
app.use('/uploads/books', express.static(path.join(config.UPLOADS_DIR, 'books'), {
  index: false,
  dotfiles: 'deny',
  maxAge: '7d',
  setHeaders: (res) => res.set('Cross-Origin-Resource-Policy', 'cross-origin')
}));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/books', require('./routes/books'));
app.use('/api/dictionary', require('./routes/dictionary'));

// Health check — open /api/health after deploying to confirm DB, Python, OCR and PDF export are all available
const { execFile } = require('child_process');
let toolsCache = null;
function tools() {
  if (toolsCache && Date.now() - toolsCache.at < 10 * 60 * 1000) return Promise.resolve(toolsCache.value);
  const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  return new Promise((resolve) => {
    execFile(py, [path.join(__dirname, 'python', 'check_env.py')], { timeout: 20000, env: config.PY_ENV }, (err, out) => {
      let value;
      try { value = err ? { python: false } : { python: true, ...JSON.parse(out.trim().split('\n').pop()) }; } catch { value = { python: false }; }
      toolsCache = { at: Date.now(), value };
      resolve(value);
    });
  });
}
const health = async (req, res) => {
  const dbState = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.json({
    server: 'ok',
    mode: config.mode,
    db: dbState[mongoose.connection.readyState] ?? 'unknown',
    uploadsDir: config.isProd ? undefined : config.UPLOADS_DIR,
    // Python/tool probing only on request (?tools=1) so Render's frequent health checks stay cheap
    tools: req.query.tools ? await tools() : undefined
  });
};
app.get('/health', health);
app.get('/api/health', health);

// MongoDB connection with fallback to in-memory
const MONGO_OPTS = {
  serverSelectionTimeoutMS: 30000,
  socketTimeoutMS: 60000,
  connectTimeoutMS: 30000,
  maxPoolSize: 10,
  retryWrites: true
};

let mongoMemoryServer = null;

async function startServer() {
  try {
    if (config.problems.length) {
      console.error('❌ Missing configuration:\n  - ' + config.problems.join('\n  - ') + '\nSet these in the Environment tab of your host (Render) or in .env.local on your laptop.');
      process.exit(1);
    }
    const uri = config.MONGO_URI || 'mongodb://localhost:27017';

    try {
      await mongoose.connect(uri, MONGO_OPTS);
      console.log(`🔥 MongoDB Connected Successfully (${config.mode})`);
    } catch (err) {
      if (config.isProd) {
        // Never silently swap to a throw-away database in production.
        console.error('❌ Could not connect to MongoDB:', err.message, '\nCheck MONGO_URI and that Atlas allows connections from Render (Network Access → 0.0.0.0/0).');
        process.exit(1);
      }
      console.log('⚠️  Could not connect to real MongoDB, starting in-memory MongoDB (development only)...');
      const { MongoMemoryServer } = require('mongodb-memory-server'); // dev-only fallback
      mongoMemoryServer = await MongoMemoryServer.create();
      const memoryUri = mongoMemoryServer.getUri();
      await mongoose.connect(memoryUri, MONGO_OPTS);
      console.log('🔥 In-memory MongoDB Connected Successfully');
      // Update env for seed script
      process.env.MONGO_URI = memoryUri;
    }
    
    mongoose.connection.on('disconnected', () => console.warn('⚠️  MongoDB disconnected'));
    mongoose.connection.on('error', err => console.error('MongoDB error:', err.message));
    
    require('./routes/books').recoverStaleJobs(); // resume / fail books a restart left half-converted
    const PORT = config.PORT;
    app.listen(PORT, '0.0.0.0', () => console.log(`🚀 Server running on port ${PORT} · ${config.mode} · uploads: ${config.isProd ? 'configured' : config.UPLOADS_DIR}`));
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

startServer();

// Graceful shutdown
process.on('SIGINT', async () => {
  await mongoose.disconnect();
  if (mongoMemoryServer) await mongoMemoryServer.stop();
  process.exit(0);
});