/**
 * One place that decides how the backend is configured — same code, three situations:
 *
 *   • Laptop      →  values come from  .env.local  (then .env)  in this folder
 *   • Render      →  values come from the service's Environment tab (real process env)
 *   • Anything else → plain process env
 *
 * Precedence: real environment variables  >  .env.local  >  .env
 * (dotenv never overrides a variable that already exists, so Render's dashboard always wins.)
 *
 * Variable names are matched forgivingly: JWT_SECRET, jwtSecret, JWTsecret … and
 * MONGO_URI, MONGODB_URI, mongodbURI, MONGO_URL … all work, so a slightly different
 * spelling in a dashboard doesn't silently break logins or the database.
 */
const path = require('path');
const dotenv = require('dotenv');

const ROOT = path.join(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env.local'), quiet: true });
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const norm = (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
function pick(...names) {
  const wanted = names.map(norm);
  for (const [k, v] of Object.entries(process.env)) {
    if (v && String(v).trim() && wanted.includes(norm(k))) return String(v).trim();
  }
  return undefined;
}

const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);

const JWT_SECRET = pick('JWT_SECRET', 'JWT_SECRET_KEY', 'JWT_KEY', 'TOKEN_SECRET');
const MONGO_URI = pick('MONGO_URI', 'MONGODB_URI', 'MONGO_URL', 'MONGODB_URL', 'DATABASE_URL', 'DB_URI');
const PORT = Number(pick('PORT') || 5001);
const UPLOADS_DIR = path.resolve(pick('UPLOADS_DIR') || path.join(ROOT, 'uploads'));

// Extra browser origins allowed by CORS (comma separated), e.g. a custom domain.
const extraOrigins = (pick('CORS_ORIGINS', 'FRONTEND_URL', 'FRONTEND_URLS') || '')
  .split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);

// Canonical names for the rest of the code base (routes/auth.js, scripts/seed.js …)
if (JWT_SECRET) process.env.JWT_SECRET = JWT_SECRET;
if (MONGO_URI) process.env.MONGO_URI = MONGO_URI;

const problems = [];
if (!MONGO_URI && isProd) problems.push('MONGO_URI (your MongoDB connection string) is not set');
if (!JWT_SECRET && isProd) problems.push('JWT_SECRET (any long random string) is not set');

let secret = JWT_SECRET;
if (!secret && !isProd) {
  secret = 'dev-only-secret-change-me';
  process.env.JWT_SECRET = secret;
  console.warn('⚠️  JWT_SECRET not set — using an insecure development secret. Put a real one in .env.local');
}

// Environment for Python child processes. On macOS, Homebrew libraries (Pango for WeasyPrint)
// live outside the default search path and macOS strips DYLD_* variables across /bin/sh,
// so we set it right here, on the spawn itself.
const PY_ENV = { ...process.env };
if (process.platform === 'darwin') {
  const fs = require('fs');
  const libs = ['/opt/homebrew/lib', '/usr/local/lib'].filter((p) => fs.existsSync(p));
  PY_ENV.DYLD_FALLBACK_LIBRARY_PATH = [...libs, process.env.DYLD_FALLBACK_LIBRARY_PATH].filter(Boolean).join(':');
}

// Small hosts (Render free: 512 MB RAM / 0.1 CPU) → conservative conversion settings.
// Defaults to ON in production; override with LOW_RESOURCE=0|1.
const lr = pick('LOW_RESOURCE');
const lowResource = lr ? /^(1|true|yes)$/i.test(lr) : isProd;

// Environment for the Python conversion/export children.
const PY_JOB_ENV = {
  ...PY_ENV,
  PYTHONUNBUFFERED: '1',
  OMP_THREAD_LIMIT: '1', // Tesseract: one thread (more just thrashes a tiny CPU)
  OMP_NUM_THREADS: '1',
  LOW_RESOURCE: lowResource ? '1' : '0',
};

module.exports = {
  PY_ENV,
  PY_JOB_ENV,
  lowResource,
  isProd,
  mode: isProd ? 'production' : 'development',
  PORT,
  MONGO_URI,
  JWT_SECRET: secret,
  UPLOADS_DIR,
  extraOrigins,
  problems,
};
