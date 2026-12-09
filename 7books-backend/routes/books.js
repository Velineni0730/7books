const express = require('express');
const router = express.Router();
const multer = require('multer');
const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { spawn } = require('child_process');

const Book = require('../models/Book');
const { auth, optionalAuth } = require('../middleware/auth');
const config = require('../config/env');

const ROOT = path.join(__dirname, '..');
const UPLOADS = config.UPLOADS_DIR; // set UPLOADS_DIR to a persistent disk in production
const BOOKS_DIR = path.join(UPLOADS, 'books');     // served statically (images/covers, unguessable folder names)
const PRIVATE_DIR = path.join(UPLOADS, 'private'); // original PDFs — never served
const TMP_DIR = path.join(UPLOADS, 'tmp');
const PY_DIR = path.join(ROOT, 'python');
const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
[BOOKS_DIR, PRIVATE_DIR, TMP_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

const bookDir = (key) => path.join(BOOKS_DIR, key);
const OCR_LANGS = new Set(['eng', 'hin', 'tel', 'tam', 'spa', 'fra', 'deu', 'por', 'ita', 'ara']);

// ───────────────────────── helpers ─────────────────────────

function cleanTitle(name) {
  return String(name || 'Untitled book')
    .replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 200) || 'Untitled book';
}

function toClient(book, ownerId) {
  const key = book.assetKey;
  return {
    _id: book._id,
    title: book.title,
    author: book.author,
    language: book.language,
    status: book.status,
    stage: book.stage,
    progress: book.progress,
    error: book.error,
    totalPages: book.totalPages,
    wordCount: book.wordCount,
    ocr: book.ocr,
    docStyle: book.docStyle,
    warnings: book.warnings,
    lastBlock: book.lastBlock,
    progressPct: book.progressPct,
    preferences: book.preferences || {},
    isDefault: book.isDefault,
    owner: Boolean(ownerId && book.userId && String(book.userId) === ownerId),
    assetBase: key ? `uploads/books/${key}` : null,
    coverUrl: key && book.coverImage ? `uploads/books/${key}/${book.coverImage}` : null,
    createdAt: book.createdAt,
    updatedAt: book.updatedAt
  };
}

// Loads a book and checks access. Owners can do everything; anyone can read default (sample) books.
async function loadBook(req, res, { write = false } = {}) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) { res.status(404).json({ error: 'Book not found' }); return null; }
  const book = await Book.findById(id);
  if (!book) { res.status(404).json({ error: 'Book not found' }); return null; }
  const owner = Boolean(req.userId && book.userId && String(book.userId) === req.userId);
  if (!(owner || (!write && book.isDefault))) {
    res.status(req.userId ? 403 : 401).json({ error: 'Not authorized' });
    return null;
  }
  return { book, owner };
}

// ───────────────────────── extraction jobs ─────────────────────────
//
// Built to be gentle on small hosts:
//  • jobs run one at a time on low-resource hosts (MAX_CONVERSIONS to change)
//  • live progress is kept in memory and handed to the browser through ONE long-poll request
//    (GET /:id/status?wait=25) instead of a request per second; the DB is written only on
//    stage changes / every few seconds
//  • a killed child (out-of-memory) or a restart can no longer leave a book "processing" forever

const MAX_JOBS = Number(process.env.MAX_CONVERSIONS || (config.lowResource ? 1 : 2));
const MAX_QUEUE = Number(process.env.MAX_QUEUE || 12);
const CONVERT_TIMEOUT_MS = Number(process.env.CONVERSION_TIMEOUT_MIN || 45) * 60 * 1000;
const MAX_PAGES = Number(process.env.MAX_PAGES || 0);
let running = 0;
const queue = [];
const jobs = new Map(); // bookId -> { userId, title, status, stage, progress, error, listeners:Set<fn> }

const snapshot = (j) => ({ status: j.status, stage: j.stage, progress: j.progress, error: j.error || null, title: j.title });
function publish(id, patch) {
  const j = jobs.get(id);
  if (!j) return;
  Object.assign(j, patch);
  const snap = snapshot(j);
  for (const fn of [...j.listeners]) fn(snap);
}

function enqueue(job) {
  queue.push(job);
  pump();
}
function pump() {
  while (running < MAX_JOBS && queue.length) {
    const job = queue.shift();
    running += 1;
    job().catch((e) => console.error('job error', e)).finally(() => { running -= 1; pump(); });
  }
}
const busy = () => queue.length >= MAX_QUEUE;

function startJob(book, opts) {
  if (busy()) return false;
  jobs.set(String(book._id), { userId: String(book.userId || ''), title: book.title, status: 'processing', stage: 'queued', progress: 0, error: null, listeners: new Set() });
  enqueue(runExtraction(book._id, opts));
  return true;
}

function friendlyError(msg = '') {
  if (/PASSWORD_PROTECTED/.test(msg)) return 'This PDF is password-protected. Remove the password and try again.';
  if (/EMPTY/.test(msg)) return 'This PDF has no pages.';
  if (/PYTHON_MISSING/.test(msg)) return 'Python 3 was not found on the server (install it, or set PYTHON in .env).';
  if (/OUT_OF_MEMORY/.test(msg)) return 'The server ran out of memory while converting this book. Try a smaller PDF (or split it into parts), or run the backend on a larger instance.';
  if (/TIMEOUT/.test(msg)) return 'Converting this book took too long and was stopped. Try a smaller PDF, or a larger server instance.';
  if (/No module named/.test(msg) || /ModuleNotFound/.test(msg)) return 'Server is missing a Python package. Run: pip install -r requirements.txt';
  return msg.replace(/^[A-Z_]+:\s*/, '').slice(0, 200) || 'Conversion failed';
}

function runExtraction(bookId, { keepTitle = false } = {}) {
  return async () => {
    const id = String(bookId);
    const book = await Book.findById(bookId);
    if (!book || !book.originalPdf || !fs.existsSync(book.originalPdf)) {
      const error = 'The original PDF is no longer on the server. Please upload it again.';
      if (book) await Book.updateOne({ _id: bookId }, { $set: { status: 'failed', error } });
      publish(id, { status: 'failed', error });
      setTimeout(() => jobs.delete(id), 60000);
      return;
    }
    const outDir = bookDir(book.assetKey);
    fs.mkdirSync(outDir, { recursive: true });
    const args = [path.join(PY_DIR, 'extract_book.py'), book.originalPdf, outDir, '--title', book.title, '--ocr-lang', book.ocrLang || 'eng'];
    if (MAX_PAGES > 0) args.push('--max-pages', String(MAX_PAGES));
    await Book.updateOne({ _id: bookId }, { $set: { status: 'processing', stage: 'opening', progress: 0.01, error: null } });
    publish(id, { stage: 'opening', progress: 0.01 });
    const startedAt = Date.now();

    await new Promise((resolve) => {
      let buf = '';
      let result = null;
      let errMsg = null;
      let stderrTail = '';
      let done = false;
      let timer = null;
      let lastDbAt = 0;
      let lastDbStage = '';

      const finish = (patch, dbSet) => {
        done = true;
        clearTimeout(timer);
        Book.updateOne({ _id: bookId }, { $set: dbSet })
          .catch((e) => console.error('[convert] db update failed', e.message))
          .finally(() => {
            publish(id, patch);
            setTimeout(() => jobs.delete(id), 90000); // let late pollers read the final state
            resolve();
          });
      };
      const fail = (msg) => {
        if (done) return;
        const error = friendlyError(msg);
        finish({ status: 'failed', error }, { status: 'failed', error });
      };

      let child;
      try { child = spawn(PYTHON, args, { cwd: ROOT, env: config.PY_JOB_ENV }); } catch (e) { fail(e.message); return; }
      timer = setTimeout(() => { errMsg = 'TIMEOUT'; child.kill('SIGKILL'); }, CONVERT_TIMEOUT_MS);

      const handleLine = (line) => {
        const i = line.indexOf(' ');
        const kind = i > 0 ? line.slice(0, i) : line;
        const rest = i > 0 ? line.slice(i + 1) : '';
        if (kind === 'PROGRESS') {
          try {
            const p = JSON.parse(rest);
            publish(id, { stage: p.stage, progress: p.p }); // memory only → long-poll listeners
            const now = Date.now();
            if (p.stage !== lastDbStage || now - lastDbAt > 10000) { // DB: stage changes / every 10 s
              lastDbStage = p.stage; lastDbAt = now;
              Book.updateOne({ _id: bookId }, { $set: { stage: p.stage, progress: p.p } }).catch(() => {});
            }
          } catch { /* ignore */ }
        } else if (kind === 'RESULT') {
          try { result = JSON.parse(rest); } catch { /* ignore */ }
        } else if (kind === 'ERROR') {
          errMsg = rest;
        }
      };

      child.stdout.on('data', (d) => {
        buf += d.toString();
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) { handleLine(buf.slice(0, nl).trim()); buf = buf.slice(nl + 1); }
      });
      child.stderr.on('data', (d) => {
        stderrTail = (stderrTail + d.toString()).slice(-2000);
        if (process.env.DEBUG_PY) console.error(d.toString());
      });
      child.on('error', (e) => fail(e.code === 'ENOENT' ? 'PYTHON_MISSING' : e.message));
      child.on('close', (code, signal) => {
        if (done) return;
        if (buf.trim()) handleLine(buf.trim());
        if (code !== 0 || !result) {
          // Always leave a trail in the host's log (Render → Logs) so failures are diagnosable.
          console.error('[convert] failed', { book: id, code, signal, seconds: Math.round((Date.now() - startedAt) / 1000), error: errMsg, stderr: stderrTail.slice(-500) });
          const killed = signal === 'SIGKILL' || signal === 'SIGTERM' || /MemoryError|Cannot allocate memory/.test(stderrTail);
          return fail(errMsg || (killed ? 'OUT_OF_MEMORY' : 'Conversion failed'));
        }
        console.log('[convert] ok', { book: id, pages: result.pages, seconds: Math.round((Date.now() - startedAt) / 1000) });
        const set = {
          status: 'ready', stage: 'done', progress: 1, error: null,
          author: result.author || '', language: result.lang || 'en',
          totalPages: result.pages || 0, wordCount: result.words || 0,
          coverImage: result.cover || null, ocr: result.ocr || null, docStyle: result.style || null,
          warnings: result.warnings || []
        };
        if (!keepTitle && result.title && result.title !== 'Untitled book') set.title = result.title;
        finish({ status: 'ready', stage: 'done', progress: 1, title: set.title || book.title }, set);
      });
    });
  };
}

// Books left "processing" by a crash/restart: resume them if the PDF is still on disk, otherwise say so.
router.recoverStaleJobs = async function recoverStaleJobs() {
  try {
    const stuck = await Book.find({ status: 'processing' }).sort({ createdAt: 1 });
    for (const b of stuck) {
      if (jobs.has(String(b._id))) continue;
      if (b.originalPdf && fs.existsSync(b.originalPdf)) {
        if (startJob(b, { keepTitle: true })) console.log('[recover] re-queued', String(b._id));
      } else {
        await Book.updateOne({ _id: b._id }, { $set: { status: 'failed', error: 'The server restarted while this book was converting. Please upload it again.' } });
        console.log('[recover] marked failed (file gone)', String(b._id));
      }
    }
  } catch (e) {
    console.error('[recover] failed:', e.message);
  }
};

// ───────────────────────── upload ─────────────────────────

const upload = multer({
  dest: TMP_DIR,
  limits: { fileSize: 150 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = /pdf/i.test(file.mimetype) || /\.pdf$/i.test(file.originalname);
    cb(ok ? null : new Error('Only PDF files are allowed'), ok);
  }
});

router.post('/upload-pdf', auth, (req, res, next) => {
  upload.single('pdfFile')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That PDF is larger than 150 MB.' : err.message });
    next();
  });
}, async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'No PDF uploaded' });
  try {
    const fd = fs.openSync(file.path, 'r');
    const head = Buffer.alloc(5);
    fs.readSync(fd, head, 0, 5, 0);
    fs.closeSync(fd);
    if (head.toString() !== '%PDF-') {
      fs.unlinkSync(file.path);
      return res.status(400).json({ error: 'That file does not look like a valid PDF.' });
    }

    if (busy()) {
      fs.unlinkSync(file.path);
      return res.status(503).json({ error: 'The server is busy converting other books. Please try again in a few minutes.' });
    }
    const assetKey = uuidv4();
    const originalPdf = path.join(PRIVATE_DIR, `${assetKey}.pdf`);
    fs.renameSync(file.path, originalPdf);

    const userTitle = String(req.body.title || '').trim();
    const ocrLang = OCR_LANGS.has(req.body.ocrLang) ? req.body.ocrLang : 'eng';
    const book = new Book({
      userId: req.userId,
      title: userTitle || cleanTitle(file.originalname),
      assetKey, originalPdf, ocrLang,
      status: 'processing', stage: 'queued', progress: 0
    });
    await book.save();
    startJob(book, { keepTitle: Boolean(userTitle) });
    res.status(202).json({ success: true, bookId: book._id, status: 'processing' });
  } catch (err) {
    console.error('upload failed', err);
    try { if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path); } catch { /* */ }
    res.status(500).json({ error: 'Upload failed' });
  }
});

// ───────────────────────── lists ─────────────────────────

router.get('/samples', optionalAuth, async (req, res) => {
  try {
    const books = await Book.find({ isDefault: true }).sort({ createdAt: 1 });
    res.json(books.map((b) => toClient(b, req.userId)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch sample books' });
  }
});

router.get('/my-books', auth, async (req, res) => {
  try {
    const books = await Book.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json(books.map((b) => toClient(b, req.userId)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch books' });
  }
});

// ───────────────────────── one book ─────────────────────────

// Progress of a conversion. With ?wait=25&since=<progress>&stage=<stage> this is a LONG-POLL: the request
// is held open until something changes (or 25 s pass), so a whole conversion costs a handful of requests.
router.get('/:id/status', optionalAuth, async (req, res) => {
  try {
    const id = req.params.id;
    const job = jobs.get(id);
    let snap;
    if (job) {
      if (!(req.userId && job.userId === req.userId)) return res.status(req.userId ? 403 : 401).json({ error: 'Not authorized' });
      snap = snapshot(job);
    } else {
      const ctx = await loadBook(req, res);
      if (!ctx) return;
      const b = ctx.book;
      // "processing" but nobody is working on it and nothing has been written for minutes → the server restarted.
      if (b.status === 'processing' && Date.now() - new Date(b.updatedAt || 0).getTime() > 3 * 60 * 1000) {
        b.status = 'failed';
        b.error = 'The server restarted while this book was converting. Please upload it again.';
        await Book.updateOne({ _id: b._id }, { $set: { status: b.status, error: b.error } });
      }
      snap = { status: b.status, stage: b.stage, progress: b.progress, error: b.error, title: b.title };
    }

    const wait = Math.min(25, Math.max(0, Number(req.query.wait) || 0));
    const hasSince = req.query.since !== undefined;
    const since = Number(req.query.since);
    const stage = req.query.stage;
    const changed = (s) => s.status !== 'processing' || (stage !== undefined && s.stage !== stage) || (Number.isFinite(since) && Math.abs(s.progress - since) >= 0.05);

    if (!wait || !job || !hasSince || snap.status !== 'processing' || changed(snap)) return res.json(snap);

    let finished = false;
    let timer = null;
    const done = (s) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      job.listeners.delete(listener);
      if (!res.headersSent) res.json(s);
    };
    const listener = (s) => { if (changed(s)) done(s); };
    timer = setTimeout(() => done(snapshot(jobs.get(id) || job)), wait * 1000);
    job.listeners.add(listener);
    req.on('close', () => { finished = true; clearTimeout(timer); job.listeners.delete(listener); });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: 'Failed to read status' });
  }
});

router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const ctx = await loadBook(req, res);
    if (!ctx) return;
    res.json(toClient(ctx.book, req.userId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch book' });
  }
});

router.get('/:id/content', optionalAuth, async (req, res) => {
  try {
    const ctx = await loadBook(req, res);
    if (!ctx) return;
    const { book, owner } = ctx;

    // Legacy books from the DOCX era: adopt their stored PDF and convert with the new pipeline.
    if (!book.assetKey && owner && book.pdfUrl && fs.existsSync(path.join(ROOT, book.pdfUrl))) {
      book.assetKey = uuidv4();
      const dest = path.join(PRIVATE_DIR, `${book.assetKey}.pdf`);
      fs.copyFileSync(path.join(ROOT, book.pdfUrl), dest);
      book.originalPdf = dest;
      book.status = 'processing';
      await book.save();
      startJob(book, { keepTitle: true });
      return res.status(202).json({ status: 'processing' });
    }
    if (book.status === 'processing') return res.status(202).json({ status: 'processing' });
    if (book.status === 'failed') return res.status(422).json({ error: book.error || 'Conversion failed' });
    const file = path.join(bookDir(book.assetKey || 'none'), 'book.json');
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'Book content not found' });
    res.set('Cache-Control', 'private, no-cache').type('application/json').sendFile(file);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load book content' });
  }
});

// ───────────────────────── editing ─────────────────────────

const TEXT_TYPES = new Set(['p', 'q', 'li']);
const intIn = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : 0; };
const str = (v, max) => String(v ?? '').slice(0, max);

function sanitizeBlock(b) {
  if (!b || typeof b !== 'object') return null;
  const out = { t: b.t };
  if (b.pg != null) out.pg = intIn(b.pg, 0, 100000);
  if (b.t === 'h') {
    out.l = intIn(b.l, 1, 3) || 2; out.x = str(b.x, 500);
    if (b.a === 'c') out.a = 'c';
    return out.x ? out : null;
  }
  if (TEXT_TYPES.has(b.t)) {
    if (!Array.isArray(b.r)) return null;
    out.r = b.r.slice(0, 600).map((r) => [str(r?.[0], 30000), intIn(r?.[1], 0, 15)]).filter((r) => r[0]);
    if (!out.r.length) return null;
    if (b.i) out.i = intIn(b.i, 0, 3);
    if (b.fi) out.fi = 1;
    if (b.a === 'c' || b.a === 'r') out.a = b.a;
    if (b.t === 'li') { out.o = Boolean(b.o); if (b.m) out.m = str(b.m, 12); }
    return out;
  }
  if (b.t === 'v' || b.t === 'pre') {
    out.x = str(b.x, 30000);
    if (b.a === 'c') out.a = 'c';
    return out.x ? out : null;
  }
  if (b.t === 'ti') { out.x = str(b.x, 300); return out.x ? out : null; }
  if (b.t === 'img') {
    if (!/^[\w.-]{1,80}$/.test(String(b.src))) return null;
    out.src = b.src; out.w = intIn(b.w, 0, 20000); out.h = intIn(b.h, 0, 20000);
    if (b.cap) out.cap = str(b.cap, 400);
    if (b.full) out.full = true;
    return out;
  }
  if (b.t === 'tbl') {
    if (!Array.isArray(b.rows)) return null;
    out.rows = b.rows.slice(0, 300).map((r) => (Array.isArray(r) ? r.slice(0, 40).map((c) => str(c, 500)) : [])).filter((r) => r.length);
    out.hd = b.hd !== false;
    return out.rows.length ? out : null;
  }
  return null;
}

// Replace the book's blocks (structure fixes made in the reader's edit mode).
router.put('/:id/content', auth, async (req, res) => {
  try {
    const ctx = await loadBook(req, res, { write: true });
    if (!ctx) return;
    const { book } = ctx;
    if (!Array.isArray(req.body.blocks) || req.body.blocks.length > 300000) return res.status(400).json({ error: 'blocks must be an array' });
    const file = path.join(bookDir(book.assetKey || 'none'), 'book.json');
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'Book content not found' });
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    doc.blocks = req.body.blocks.map(sanitizeBlock).filter(Boolean);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc));
    fs.renameSync(tmp, file);
    res.json({ success: true, blocks: doc.blocks.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save changes' });
  }
});

router.patch('/:id', auth, async (req, res) => {
  try {
    const ctx = await loadBook(req, res, { write: true });
    if (!ctx) return;
    const { book } = ctx;
    const allowed = ['title', 'author', 'preferences', 'lastBlock', 'progressPct'];
    const keys = Object.keys(req.body);
    if (!keys.every((k) => allowed.includes(k))) return res.status(400).json({ error: 'Invalid updates' });
    if ('title' in req.body) book.title = str(req.body.title, 200).trim() || book.title;
    if ('author' in req.body) book.author = str(req.body.author, 120);
    if ('lastBlock' in req.body) book.lastBlock = intIn(req.body.lastBlock, 0, 1000000);
    if ('progressPct' in req.body) book.progressPct = intIn(req.body.progressPct, 0, 100);
    if ('preferences' in req.body && req.body.preferences && typeof req.body.preferences === 'object') {
      if (JSON.stringify(req.body.preferences).length > 4000) return res.status(400).json({ error: 'Preferences too large' });
      book.preferences = req.body.preferences;
      if (book.markModified) book.markModified('preferences');
    }
    await book.save();
    res.json(toClient(book, req.userId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update book' });
  }
});

// Re-run extraction (e.g. a different OCR language, or after updating the extractor).
router.post('/:id/reprocess', auth, async (req, res) => {
  try {
    const ctx = await loadBook(req, res, { write: true });
    if (!ctx) return;
    const { book } = ctx;
    if (!book.originalPdf || !fs.existsSync(book.originalPdf)) return res.status(409).json({ error: 'Original PDF is not available' });
    if (OCR_LANGS.has(req.body?.ocrLang)) book.ocrLang = req.body.ocrLang;
    if (busy()) return res.status(503).json({ error: 'The server is busy converting other books. Please try again in a few minutes.' });
    book.status = 'processing'; book.stage = 'queued'; book.progress = 0; book.error = null;
    await book.save();
    startJob(book, { keepTitle: true });
    res.status(202).json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to restart conversion' });
  }
});

// ───────────────────────── PDF export ─────────────────────────

function exportOptions(b = {}) {
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const vars = {};
  if (b.vars && typeof b.vars === 'object') {
    for (const [k, v] of Object.entries(b.vars).slice(0, 40)) {
      if (/^--[a-z0-9-]{1,30}$/.test(k) && typeof v === 'string' && v.length < 220) vars[k] = v;
    }
  }
  return {
    pageSize: pick(b.pageSize, ['a5', 'a4', 'letter', '6x9'], 'a5'),
    margins: pick(b.margins, ['compact', 'normal', 'airy'], 'normal'),
    cover: pick(b.cover, ['styled', 'original', 'none'], 'styled'),
    toc: b.toc !== false,
    pageNumbers: b.pageNumbers !== false,
    runningTitle: b.runningTitle !== false,
    fontSizePx: Math.max(12, Math.min(30, Number(b.fontSizePx) || 17)),
    rootClass: String(b.rootClass || '').replace(/[^a-z0-9 -]/g, '').slice(0, 200),
    vars
  };
}

router.post('/:id/export-pdf', optionalAuth, async (req, res) => {
  try {
    const ctx = await loadBook(req, res);
    if (!ctx) return;
    const { book } = ctx;
    if (book.status !== 'ready' || !book.assetKey) return res.status(409).json({ error: 'This book is not ready yet.' });

    const out = path.join(os.tmpdir(), `7books-${uuidv4()}.pdf`);
    const child = spawn(PYTHON, [path.join(PY_DIR, 'export_pdf.py'), bookDir(book.assetKey), out], { cwd: ROOT, env: config.PY_JOB_ENV });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { if (process.env.DEBUG_PY) console.error(d.toString()); });
    child.stdin.on('error', () => { /* child exited early */ });
    child.stdin.end(JSON.stringify(exportOptions(req.body)));
    const timer = setTimeout(() => child.kill('SIGKILL'), 5 * 60 * 1000);
    let replied = false;
    const cleanup = () => fs.unlink(out, () => {});

    child.on('error', (e) => {
      clearTimeout(timer);
      if (replied) return;
      replied = true;
      res.status(500).json({ error: e.code === 'ENOENT' ? 'Python 3 was not found on the server.' : e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (replied) return;
      replied = true;
      if (code === 0 && fs.existsSync(out)) {
        const name = `${(book.title || 'book').replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'book'}.pdf`;
        res.download(out, name, cleanup);
        return;
      }
      cleanup();
      if (/WEASYPRINT_MISSING/.test(stdout)) {
        return res.status(501).json({ error: 'PDF export needs WeasyPrint on the server (pip install weasyprint).' });
      }
      const m = stdout.match(/ERROR (.*)/);
      res.status(500).json({ error: m ? m[1].slice(0, 200) : 'PDF export failed' });
    });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: 'Failed to export PDF' });
  }
});

// ───────────────────────── delete ─────────────────────────

router.delete('/:id', auth, async (req, res) => {
  try {
    const ctx = await loadBook(req, res, { write: true });
    if (!ctx) return;
    const { book } = ctx;
    const rm = (p) => { try { if (p) fs.rmSync(p, { recursive: true, force: true }); } catch { /* */ } };
    if (book.assetKey) rm(bookDir(book.assetKey));
    rm(book.originalPdf);
    if (book.pdfUrl) rm(path.join(ROOT, book.pdfUrl));
    if (book.docxUrl) rm(path.join(ROOT, book.docxUrl));
    await book.deleteOne();
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete book' });
  }
});

module.exports = router;
