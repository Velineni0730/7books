const mongoose = require('mongoose');

/**
 * A book is now a *structured document*, not a converted DOCX.
 * The content itself (headings, paragraphs, lists, images…) lives in
 * uploads/books/<assetKey>/book.json, written by python/extract_book.py.
 * Mongo only keeps metadata, processing state and the reader's preferences.
 */
const bookSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: function () { return !this.isDefault; }
  },
  isDefault: { type: Boolean, default: false },

  title: { type: String, required: true, default: 'Untitled E-Book' },
  author: { type: String, default: '' },
  language: { type: String, default: 'en' },

  // files
  assetKey: { type: String, default: null },      // random folder name (capability URL for images)
  originalPdf: { type: String, default: null },   // private path, never served statically
  coverImage: { type: String, default: null },    // file name inside the asset folder

  // processing
  status: { type: String, enum: ['processing', 'ready', 'failed', 'active'], default: 'processing' },
  stage: { type: String, default: 'queued' },
  progress: { type: Number, default: 0 },
  error: { type: String, default: null },
  ocrLang: { type: String, default: 'eng' },

  // facts about the document
  totalPages: { type: Number, default: 0 },
  wordCount: { type: Number, default: 0 },
  ocr: { type: mongoose.Schema.Types.Mixed, default: null },
  docStyle: { type: mongoose.Schema.Types.Mixed, default: null },
  warnings: [{ type: String }],

  // reader state
  lastBlock: { type: Number, default: 0 },
  progressPct: { type: Number, default: 0 },
  preferences: { type: mongoose.Schema.Types.Mixed, default: {} },

  // legacy (pre-makeover DOCX pipeline) — kept so old books can be re-processed
  pdfUrl: { type: String, default: null },
  docxUrl: { type: String, default: null }
}, { timestamps: true });

module.exports = mongoose.model('Book', bookSchema);
