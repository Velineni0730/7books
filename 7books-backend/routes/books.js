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

const MAX_JOBS = Number(process.env.MAX_CONVERSIONS || 2);
let running = 0;
const queue = [];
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

function friendlyError(msg = '') {
  if (/PASSWORD_PROTECTED/.test(msg)) return 'This PDF is password-protected. Remove the password and try again.';
  if (/EMPTY/.test(msg)) return 'This PDF has no pages.';
  if (/PYTHON_MISSING/.test(msg)) return 'Python 3 was not found on the server (install it, or set PYTHON in .env).';
  if (/No module named/.test(msg) || /ModuleNotFound/.test(msg)) return 'Server is missing a Python package. Run: pip install -r requirements.txt';
  return msg.replace(/^[A-Z_]+:\s*/, '').slice(0, 200) || 'Conversion failed';
}

function runExtraction(bookId, { keepTitle = false } = {}) {
  return async () => {
    const book = await Book.findById(bookId);
    if (!book || !book.originalPdf || !fs.existsSync(book.originalPdf)) {
      if (book) await Book.updateOne({ _id: bookId }, { $set: { status: 'failed', error: 'The original PDF is no longer on the server.' } });
      return;
    }
    const outDir = bookDir(book.assetKey);
    fs.mkdirSync(outDir, { recursive: true });
    const args = [path.join(PY_DIR, 'extract_book.py'), book.originalPdf, outDir, '--title', book.title, '--ocr-lang', book.ocrLang || 'eng'];
    await Book.updateOne({ _id: bookId }, { $set: { status: 'processing', stage: 'opening', progress: 0.01, error: null } });

    await new Promise((resolve) => {
      let buf = '';
      let result = null;
      let errMsg = null;
      let last = 0;
      let done = false;
      let timer = null;

      const fail = async (msg) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        await Book.updateOne({ _id: bookId }, { $set: { status: 'failed', error: friendlyError(msg) } });
        resolve();
      };

      let child;
      try { child = spawn(PYTHON, args, { cwd: ROOT, env: config.PY_ENV }); } catch (e) { fail(e.message); return; }
      timer = setTimeout(() => { errMsg = 'Conversion took too long and was stopped.'; child.kill('SIGKILL'); }, 30 * 60 * 1000);

      const handleLine = async (line) => {
        const i = line.indexOf(' ');
        const kind = i > 0 ? line.slice(0, i) : line;
        const rest = i > 0 ? line.slice(i + 1) : '';
        if (kind === 'PROGRESS') {
          const now = Date.now();
          if (now - last < 700) return;
          last = now;
          try {
            const p = JSON.parse(rest);
            await Book.updateOne({ _id: bookId }, { $set: { stage: p.stage, progress: p.p } });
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
        while ((nl = buf.indexOf('\n')) >= 0) {
          handleLine(buf.slice(0, nl).trim());
          buf = buf.slice(nl + 1);
        }
      });
      child.stderr.on('data', (d) => { if (process.env.DEBUG_PY) console.error(d.toString()); });
      child.on('error', (e) => fail(e.code === 'ENOENT' ? 'PYTHON_MISSING' : e.message));
      child.on('close', async (code) => {
        if (done) return;
        if (buf.trim()) await handleLine(buf.trim());
        if (code !== 0 || !result) { await fail(errMsg || 'Conversion failed'); return; }
        done = true;
        clearTimeout(timer);
        const set = {
          status: 'ready', stage: 'done', progress: 1, error: null,
          author: result.author || '', language: result.lang || 'en',
          totalPages: result.pages || 0, wordCount: result.words || 0,
          coverImage: result.cover || null, ocr: result.ocr || null, docStyle: result.style || null,
          warnings: result.warnings || []
        };
        if (!keepTitle && result.title && result.title !== 'Untitled book') set.title = result.title;
        await Book.updateOne({ _id: bookId }, { $set: set });
        resolve();
      });
    });
  };
}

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
    enqueue(runExtraction(book._id, { keepTitle: Boolean(userTitle) }));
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

router.get('/:id/status', optionalAuth, async (req, res) => {
  const ctx = await loadBook(req, res);
  if (!ctx) return;
  const b = ctx.book;
  res.json({ status: b.status, stage: b.stage, progress: b.progress, error: b.error, title: b.title });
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
      enqueue(runExtraction(book._id, { keepTitle: true }));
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
    book.status = 'processing'; book.stage = 'queued'; book.progress = 0; book.error = null;
    await book.save();
    enqueue(runExtraction(book._id, { keepTitle: true }));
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
    const child = spawn(PYTHON, [path.join(PY_DIR, 'export_pdf.py'), bookDir(book.assetKey), out], { cwd: ROOT, env: config.PY_ENV });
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
