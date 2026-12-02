# 7books

Turn any PDF into a book you actually want to read.

Upload a PDF → it's **rebuilt as a structured e-book** (headings, paragraphs, lists, quotes, tables, figures — with the
original indentation) → read it in a cosy reading room, restyle it with themes & typography, look words up as you read,
and **download it again as a themed PDF**.

## What's new in this version

| Area | Before | Now |
| --- | --- | --- |
| Conversion | PDF → DOCX (`pdf2docx`) → `docx-preview` clones | PDF → **structured `book.json`** (PyMuPDF) → reflowable reader |
| Scanned PDFs | not supported | **OCR** (Tesseract) — or kept as page images if OCR isn't installed |
| Layout | fixed DOCX pages, CSS stamped on top | CSS-column **paginated book** (spread / single page / scroll) that reflows with your settings |
| Download | `docx2pdf` (needs Microsoft Word — never worked on a server) | **WeasyPrint** themed PDF: your theme, typeface, heading style, cover, contents, bookmarks |
| Dictionary | — | Select a word → glass card with meaning + example ([Free Dictionary API](https://freedictionaryapi.com)) |
| UI | — | Glass UI, Switzer big type, same shell on every page, responsive down to phones |
| Auth | upload route needed a token the Dashboard never sent; book routes were public | Fixed. Owners only for private books; samples stay public |

## Environments: laptop vs production

One codebase, two sets of values. **Files are only for your laptop; production values live in the hosting dashboards.**

| | Laptop | Production |
| --- | --- | --- |
| Frontend (Vite) | `.env.local` in the project root | Vercel → Settings → Environment Variables |
| Backend (Express) | `7books-backend/.env.local` | Render → your service → Environment |

Both `.env.local` files are git-ignored. Copy the `.env.example` next to each one to get started.
Precedence (backend): real environment variables → `.env.local` → `.env`.

### Laptop
```bash
# frontend  (project root)
cp .env.example .env.local          # keep VITE_API_URL empty
npm install && npm run dev          # http://localhost:5173

# backend   (second terminal)
cd 7books-backend
cp .env.example .env.local          # fill JWT_SECRET and MONGO_URI
npm install
pip install -r requirements.txt     # PyMuPDF, WeasyPrint, Pillow
npm run dev                         # http://localhost:5001   → check http://localhost:5001/api/health
```
**Why `VITE_API_URL` is empty locally:** the browser calls relative URLs like `/api/books`, and Vite's dev server
(`vite.config.js`) forwards `/api` and `/uploads` to `http://localhost:5001`. No CORS, nothing to configure.
(Backend on another port? set `DEV_API_TARGET` in `.env.local`.)

### Production
**Backend → Render**

1. New *Web Service* from the repo, **Root Directory** `7books-backend`, **Runtime: Docker**.
   (Docker is what installs Python, PyMuPDF, WeasyPrint and Tesseract — the plain Node runtime can't convert PDFs.)
2. Environment variables (names are matched forgivingly, but use these):

   | Name | Value |
   | --- | --- |
   | `JWT_SECRET` | any long random string |
   | `MONGO_URI` | your Atlas connection string (Atlas → Network Access must allow Render, e.g. `0.0.0.0/0`) |
   | `CORS_ORIGINS` | *optional* — only if you use a custom domain (`*.vercel.app` is already allowed) |
   | `UPLOADS_DIR` | *optional but recommended* — see the note below |

   `PORT` is set by Render. In production the server **refuses to start** if `JWT_SECRET` / `MONGO_URI` are missing or the
   database can't be reached (it never silently falls back to a throw-away in-memory DB).
3. After deploy open `https://<service>.onrender.com/api/health` — you should see `db: "connected"` and
   `tools: { pymupdf, weasyprint, tesseract … }` all present.

> **Uploaded books live on the server's disk.** On Render's free plan that disk is wiped on every redeploy/restart, so
> books would disappear. Add a **Render Disk** (paid), mount it at e.g. `/var/data`, and set `UPLOADS_DIR=/var/data/uploads`.
> (Metadata stays safe in MongoDB either way; only the converted book files and original PDFs are on disk.)

**Frontend → Vercel**

1. Vercel → Project → Settings → Environment Variables:
   `VITE_API_URL = https://<service>.onrender.com` (no trailing slash) for *Production* (and *Preview* if you use it).
2. **Redeploy.** Vite bakes `VITE_*` values in at *build* time, so changing the variable alone does nothing until you rebuild.
3. If it's empty in a production build, the app logs a warning and the login screen says so instead of failing mysteriously.

*Prefer to keep `VITE_API_URL` empty in production?* Then Vercel must forward the calls itself — add these rewrites **above** the
catch-all in `vercel.json` (replace the host):
```json
{ "source": "/api/(.*)",     "destination": "https://<service>.onrender.com/api/$1" },
{ "source": "/uploads/(.*)", "destination": "https://<service>.onrender.com/uploads/$1" }
```
(Uploads of big PDFs through a Vercel rewrite are limited by Vercel's body-size cap, so setting `VITE_API_URL` is the better route.)

**Render free plan note:** the service sleeps when idle; the first request can take ~30 s while it wakes up.

## How a PDF becomes a book  (`7books-backend/python/extract_book.py`)

1. **Read** every page: text with font, size, bold/italic, position. Image-only pages go through OCR.
2. **Clean**: running headers/footers and page numbers are removed; ligatures and soft hyphens repaired.
3. **Order**: two-column pages are detected and read column by column; full-width titles stay in place.
4. **Recognise**: headings (by size clusters, bold/caps lines and the PDF's own bookmarks), lists (bullets, numbers, nesting),
   block quotes, verse, code (monospace, indentation kept), ruled tables, figures + captions, drop caps.
5. **Rebuild** paragraphs across line, column and page breaks (hyphenation resolved) and measure indentation against the real margin.
6. Write `uploads/books/<uuid>/book.json` + `cover.jpg` + figure images. Metadata/progress live in Mongo.

`book.json` is the single source of truth. The reader (`src/components/reader/BookContent.jsx`) and the exporter
(`python/export_pdf.py`) render it with the **same class names and the same stylesheet** (`src/styles/book.css`).

> After editing `src/styles/book.css` run `npm run sync-css` to copy it to the backend.

## Reading room

* Spread / single page / scroll · 7 themes (the *Book* theme takes its colours from the cover) · 6 typefaces · 5 heading styles
* Text size, line spacing, margins, paragraph style (original / book / spaced), alignment, drop caps, chapters-on-new-page
* **Keep original indentation** toggle
* Select a word (or press-and-hold on a phone) for its meaning. Dictionary language is configurable (en, hi, te, ta, es, fr, de, it, pt)
* **Fix structure** (pencil): tap a block to make it H1/H2/H3/paragraph/quote, join paragraphs, delete — saved to the book
* Resume where you left off · contents panel · keyboard: ←/→ turn, `T` contents, `S` customise, `F` focus

## API (new / changed)

| Route | |
| --- | --- |
| `POST /api/books/upload-pdf` | auth · multipart `pdfFile`, optional `title`, `ocrLang` → `202 {bookId}` (conversion runs in the background) |
| `GET /api/books/:id/status` | `{status, stage, progress}` while converting |
| `GET /api/books/:id` · `/content` | metadata · `book.json` |
| `PUT /api/books/:id/content` | save structure fixes |
| `PATCH /api/books/:id` | title, author, preferences, reading position |
| `POST /api/books/:id/reprocess` | re-run extraction (e.g. different OCR language) |
| `POST /api/books/:id/export-pdf` | themed PDF download |
| `GET /api/dictionary/:lang/:word` | cached proxy used if the browser can't call the dictionary API directly |

Books created with the old DOCX pipeline are converted automatically the first time their owner opens them.

## Limits worth knowing

* Reading order for right-to-left scripts isn't reordered; OCR quality depends on scan quality and the installed language pack.
* Complex layouts (magazines, heavy sidebars) are linearised — the *Fix structure* mode exists for those.
* Reader fonts are the Latin subsets; other scripts fall back to system Noto fonts (installed in the Docker image).
* Word meanings come from Wiktionary via freedictionaryapi.com (CC BY-SA 4.0) — attribution is in the footer and on every card.
