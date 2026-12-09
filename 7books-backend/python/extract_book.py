#!/usr/bin/env python3
"""
7books extractor
================
PDF  ->  structured, reflowable book  (book.json + cover.jpg + img-XXXX.*)

Replaces the old PDF -> DOCX -> docx-preview detour. Instead of freezing every
page in place we rebuild the *document*: headings, paragraphs (with real
indentation), lists, quotes, verse, code, tables and figures. The reader and the
PDF exporter both render from this one JSON file, so typography can change
without ever touching the content.

Usage:
    python3 extract_book.py <input.pdf> <outdir> [--title T] [--ocr-lang eng]
                            [--no-ocr] [--max-pages N]

Protocol (stdout, one per line):
    PROGRESS {"stage": "...", "p": 0.42}
    RESULT   {...summary...}
    ERROR    <message>
"""
import argparse
import collections
import gc
import json
import os
import re
import shutil
import statistics
import sys
import time
import warnings

warnings.filterwarnings("ignore")

try:
    import pymupdf as fitz
except ImportError:  # older PyMuPDF
    import fitz

# ---- resource profile ------------------------------------------------------
# On small hosts (Render free: 512 MB RAM, 0.1 CPU) the server sets LOW_RESOURCE=1. We then
# trade a little fidelity for a lot less memory/time: lower OCR dpi, a cap on OCR pages, smaller
# figure renders, and we skip table/figure detection on drawing-heavy pages.
LOW = os.environ.get("LOW_RESOURCE", "") in ("1", "true", "yes")
OCR_DPI = int(os.environ.get("OCR_DPI") or (200 if LOW else 300))
MAX_OCR_PAGES = int(os.environ.get("MAX_OCR_PAGES") or (80 if LOW else 100000))
MAX_DRAW_TABLES = 500 if LOW else 2500    # skip find_tables above this many vector ops
MAX_DRAW_FIGS = 400 if LOW else 2500      # skip cluster_drawings above this many


# If the heavy layout add-on is installed anyway, PyMuPDF routes find_tables() through an ML model
# (hundreds of MB). On small hosts we skip table detection rather than risk being OOM-killed.
try:
    import importlib.util as _ilu
    HAS_LAYOUT = _ilu.find_spec("pymupdf_layout") is not None or _ilu.find_spec("onnxruntime") is not None
except Exception:
    HAS_LAYOUT = False
if HAS_LAYOUT and LOW:
    MAX_DRAW_TABLES = -1
    sys.stderr.write("[extract] pymupdf-layout/onnxruntime detected: skipping table detection (low-resource mode)\n")


def relax(pi):
    """Give memory back to the OS every few pages (MuPDF keeps a cache; Python keeps garbage)."""
    if pi % 15 == 14:
        try:
            fitz.TOOLS.store_shrink(100)
        except Exception:
            pass
        gc.collect()


TERMINAL = tuple('.?!:;"\u201d\u2019)]\u00bb\u2026')
BULLET_RE = re.compile(r"^\s*([\u00a2\u2022\u25cf\u25aa\u25a0\u25e6\u25cb\u00b7\u2023\u2043\u25ab\u2219\u25fc\u25aa*\-\u2013\u2014])\s+(?=\S)")
NUM_RE = re.compile(r"^\s*(\(?\d{1,3}[.)]|\(\d{1,3}\))\s+(?=\S)")
ALPHA_RE = re.compile(r"^\s*(\(?[a-z][.)]|\([a-z]\)|\(?[ivxl]{1,5}[.)])\s+(?=\S)")
LEADER_RE = re.compile(r"^(.*?\S)\s*(?:[.\u00b7\u2026]\s*){3,}\s*([0-9]{1,4}|[ivxlcIVXLC]{1,7})\s*$")
CAPTION_RE = re.compile(r"^\s*(fig(?:ure)?\.?|table|plate|chart|image|photo|source|illustration)\s*[\dIVX]*", re.I)
PAGENUM_RE = re.compile(r"^\s*[-\u2013\u2014\s]*(page\s*)?(\d{1,5}|[ivxlc]{1,7})([-\u2013\u2014\s]*(of\s*\d+)?)\s*$", re.I)
MONO_NAME_RE = re.compile(r"mono|courier|consol|menlo|typewriter|lucidacon|code|fixed", re.I)
BOLD_NAME_RE = re.compile(r"bold|black|heavy|semibold|demi", re.I)
ITAL_NAME_RE = re.compile(r"italic|oblique|ital\b", re.I)
LIGATURES = {"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl", "\ufb05": "st", "\ufb06": "st"}
JUNK_RE = re.compile("[\u00ad\u200b\u200c\u200d\u2060\ufeff\x00-\x08\x0b\x0c\x0e-\x1f]")

B, I, SUP, MONO = 1, 2, 4, 8  # run flags


def emit(kind, payload):
    sys.stdout.write(kind + " " + (payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)) + "\n")
    sys.stdout.flush()


_last_prog = {"t": 0.0, "stage": None}


def progress(stage, p):
    # Throttled: at most ~3 messages/second unless the stage changes (keeps the server quiet).
    now = time.time()
    if stage == _last_prog["stage"] and p < 1 and now - _last_prog["t"] < 0.35:
        return
    _last_prog["t"], _last_prog["stage"] = now, stage
    emit("PROGRESS", {"stage": stage, "p": round(min(max(p, 0), 1), 3)})


# ----------------------------------------------------------------------------
# Small helpers
# ----------------------------------------------------------------------------
def clean_text(s):
    for k, v in LIGATURES.items():
        s = s.replace(k, v)
    s = s.replace("\u00a0", " ").replace("\u2009", " ").replace("\u202f", " ")
    s = s.replace("\u00ad", "\u0001")  # soft hyphen marker, resolved while joining lines
    s = JUNK_RE.sub("", s)
    return s


def norm_key(s):
    s = re.sub(r"\d+", "0", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def norm_title(s):
    return re.sub(r"[^a-z0-9\u0900-\u0dff]+", " ", s.lower()).strip()


def is_garbled(text):
    if len(text) < 30:
        return False
    bad = sum(1 for ch in text if ch == "\ufffd" or "\ue000" <= ch <= "\uf8ff")
    return bad / len(text) > 0.08 or text.count("(cid:") > 3


def mode_round(values, step=2.0):
    if not values:
        return None
    c = collections.Counter(round(v / step) * step for v in values)
    return c.most_common(1)[0][0]


def percentile(values, q):
    if not values:
        return 0
    v = sorted(values)
    return v[min(len(v) - 1, int(len(v) * q))]


class Line:
    __slots__ = ("x0", "y0", "x1", "y1", "size", "bold", "italic", "mono", "runs", "text", "ocr", "col", "page", "kind", "chars", "align")

    def __init__(self, **kw):
        self.kind = "line"
        self.col = 0
        self.align = None
        for k, v in kw.items():
            setattr(self, k, v)

    @property
    def w(self):
        return self.x1 - self.x0

    @property
    def h(self):
        return self.y1 - self.y0


# ----------------------------------------------------------------------------
# Pass A: raw lines
# ----------------------------------------------------------------------------
def span_flags(span, dom_size, base_y):
    f = 0
    name = span.get("font", "")
    fl = span.get("flags", 0)
    if fl & 16 or BOLD_NAME_RE.search(name):
        f |= B
    if fl & 2 or ITAL_NAME_RE.search(name):
        f |= I
    if fl & 8 or MONO_NAME_RE.search(name):
        f |= MONO
    if fl & 1:
        f |= SUP
    elif span["size"] < dom_size * 0.78 and span["origin"][1] < base_y - 0.22 * dom_size and len(span["text"].strip()) <= 4:
        f |= SUP
    return f


def page_lines(page, textpage=None, ocr=False):
    flags = fitz.TEXT_PRESERVE_LIGATURES | fitz.TEXT_PRESERVE_WHITESPACE | fitz.TEXT_MEDIABOX_CLIP
    d = page.get_text("dict", flags=flags, textpage=textpage) if textpage else page.get_text("dict", flags=flags)
    out = []
    for blk in d.get("blocks", []):
        if blk.get("type") != 0:
            continue
        for ln in blk.get("lines", []):
            dx, dy = ln.get("dir", (1, 0))
            if abs(dy) > 0.2 or dx < 0.9:  # rotated text: watermarks, margin stamps
                continue
            spans = [s for s in ln["spans"] if s["text"] != ""]
            raw = "".join(s["text"] for s in spans)
            if not raw.strip():
                continue
            weights = collections.Counter()
            for s in spans:
                weights[round(s["size"], 1)] += len(s["text"].strip())
            dom = weights.most_common(1)[0][0] if weights else spans[0]["size"]
            base_y = next((s["origin"][1] for s in spans if abs(s["size"] - dom) < 0.6), spans[0]["origin"][1])
            runs, nb, ni, nm, total = [], 0, 0, 0, 0
            for s in spans:
                t = clean_text(s["text"])
                if not t:
                    continue
                f = 0 if ocr else span_flags(s, dom, base_y)  # OCR font flags are meaningless
                n = len(t.strip())
                total += n
                nb += n if f & B else 0
                ni += n if f & I else 0
                nm += n if f & MONO else 0
                runs.append([t, f])
            if not runs or total == 0:
                continue
            x0, y0, x1, y1 = ln["bbox"]
            out.append(Line(x0=x0, y0=y0, x1=x1, y1=y1, size=dom, bold=nb / total, italic=ni / total,
                            mono=nm / total, runs=runs, text="".join(r[0] for r in runs), ocr=ocr, chars=total))
    return out


def ocr_available():
    if not shutil.which("tesseract"):
        return False
    try:
        return bool(fitz.get_tessdata())
    except Exception:
        return bool(os.environ.get("TESSDATA_PREFIX"))


def page_image_coverage(page):
    area = page.rect.get_area() or 1
    best = 0.0
    try:
        for info in page.get_image_info():
            r = fitz.Rect(info["bbox"]) & page.rect
            best = max(best, r.get_area() / area)
    except Exception:
        pass
    return best


# ----------------------------------------------------------------------------
# Header / footer / page-number removal
# ----------------------------------------------------------------------------
def strip_running_text(pages_lines, page_sizes):
    n = len(pages_lines)
    zone = collections.defaultdict(set)  # key -> set(pages)
    for pi, lines in enumerate(pages_lines):
        h = page_sizes[pi][1]
        for ln in lines:
            if ln.y1 < h * 0.10 or ln.y0 > h * 0.90:
                zone[norm_key(ln.text)].add(pi)
    repeated = set()
    if n >= 4:
        thr = max(3, int(n * 0.22))
        repeated = {k for k, v in zone.items() if len(v) >= thr and len(k) > 0}
    removed = 0
    for pi, lines in enumerate(pages_lines):
        h = page_sizes[pi][1]
        keep = []
        for ln in lines:
            in_zone = ln.y1 < h * 0.10 or ln.y0 > h * 0.90
            if in_zone and (norm_key(ln.text) in repeated or PAGENUM_RE.match(ln.text.strip())):
                removed += 1
                continue
            keep.append(ln)
        pages_lines[pi] = keep
    return removed


# ----------------------------------------------------------------------------
# Columns & reading order
# ----------------------------------------------------------------------------
def detect_split(lines, pw):
    narrow = [l for l in lines if l.w < 0.62 * pw and len(l.text.strip()) > 8]
    if len(narrow) < 12:
        return None
    n = int(pw) + 2
    bins = [0] * n
    for l in narrow:
        for x in range(max(0, int(l.x0)), min(n - 1, int(l.x1) + 1)):
            bins[x] += 1
    lo, hi = int(pw * 0.3), int(pw * 0.7)
    tol = max(1, int(0.03 * len(narrow)))  # a few full-width lines (titles) may straddle the gutter
    best, start = None, None
    for x in range(lo, hi + 1):
        if bins[x] <= tol:
            start = x if start is None else start
        elif start is not None:
            if best is None or x - start > best[1] - best[0]:
                best = (start, x)
            start = None
    if start is not None and (best is None or hi - start > best[1] - best[0]):
        best = (start, hi)
    if not best or best[1] - best[0] < 8:
        return None
    left = [l for l in narrow if l.x1 <= best[0] + 3]
    right = [l for l in narrow if l.x0 >= best[1] - 3]
    if len(left) < 6 or len(right) < 6:
        return None
    return (best[0] + best[1]) / 2


def order_items(items, split):
    """Assign columns and return items in reading order."""
    if split is None:
        for it in items:
            it.col = 0
        return sorted(items, key=lambda i: (i.y0, i.x0))
    for it in items:
        if it.x0 < split - 6 and it.x1 > split + 6:
            it.col = 2  # full width
        else:
            it.col = 0 if (it.x0 + it.x1) / 2 < split else 1
    fulls = sorted([i for i in items if i.col == 2], key=lambda i: i.y0)
    fy = [f.y0 for f in fulls]

    def band(it):
        yc = (it.y0 + it.y1) / 2
        return sum(1 for y in fy if y < yc)

    def key(it):
        if it.col == 2:
            return (fy.index(it.y0) if it.y0 in fy else 0, 2, it.y0)
        return (band(it), it.col, it.y0)

    return sorted(items, key=key)


def _join_lines(left, right):
    """Merge two same-row line fragments into `left` (left is the one with smaller x0)."""
    gap = " " if not left.text.endswith(" ") and not right.text.startswith(" ") else ""
    runs = [list(r) for r in left.runs] + [[gap, left.runs[-1][1]]] + [list(r) for r in right.runs]
    tot = left.chars + right.chars
    left.bold = (left.bold * left.chars + right.bold * right.chars) / tot
    left.italic = (left.italic * left.chars + right.italic * right.chars) / tot
    left.mono = (left.mono * left.chars + right.mono * right.chars) / tot
    left.chars = tot
    left.runs = runs
    left.text = "".join(r[0] for r in runs)
    left.x1 = max(left.x1, right.x1)
    left.y0, left.y1 = min(left.y0, right.y0), max(left.y1, right.y1)
    left.size = max(left.size, right.size) if abs(left.size - right.size) < 0.6 else (left.size if left.chars >= right.chars else right.size)


def merge_rows(items):
    """Merge fragments that sit on the same baseline (bullet markers, split spans)."""
    out = []
    for it in items:
        if isinstance(it, Line):
            target = None
            for p in reversed(out[-4:]):
                if not isinstance(p, Line) or p.col != it.col:
                    continue
                ov = min(p.y1, it.y1) - max(p.y0, it.y0)
                if ov < 0.5 * min(p.h, it.h):
                    continue
                gap = (it.x0 - p.x1) if it.x0 >= p.x0 else (p.x0 - it.x1)
                if -2 <= gap <= 3.5 * max(p.size, it.size):
                    target = p
                    break
            if target is not None:
                if it.x0 < target.x0:
                    _join_lines(it, target)
                    out[out.index(target)] = it
                else:
                    _join_lines(target, it)
                continue
        out.append(it)
    return out


def mark_alignment(ordered, bounds, body, pitch):
    """Centered/right alignment per line. A line only counts as centered when
    its neighbours do not share its left edge (so indented block quotes that are
    merely *positioned* mid-column are not mistaken for centered text)."""
    lines = [(i, it) for i, it in enumerate(ordered) if isinstance(it, Line)]
    for k, (i, ln) in enumerate(lines):
        colL, colR = bounds.get(ln.col, bounds[0])
        al = line_align(ln, colL, colR, body)
        if al == "c":
            for nk in (k - 1, k + 1):
                if 0 <= nk < len(lines):
                    nb = lines[nk][1]
                    if nb.col == ln.col and abs(nb.size - ln.size) < 1.0 and abs(nb.y0 - ln.y0) < 2.2 * pitch and abs(nb.x0 - ln.x0) < 2.5:
                        al = None
        ln.align = al


# ----------------------------------------------------------------------------
# Figures & tables
# ----------------------------------------------------------------------------
class Fig:
    kind = "fig"

    def __init__(self, rect, src, w, h):
        self.x0, self.y0, self.x1, self.y1 = rect.x0, rect.y0, rect.x1, rect.y1
        self.src, self.w, self.h = src, w, h
        self.col = 0


class Tbl:
    kind = "tbl"

    def __init__(self, rect, rows):
        self.x0, self.y0, self.x1, self.y1 = rect.x0, rect.y0, rect.x1, rect.y1
        self.rows = rows
        self.col = 0


def save_clip(page, rect, outdir, name_base, png=False, max_w=1500):
    rect = rect & page.rect
    if rect.is_empty:
        return None
    if LOW:
        max_w = min(max_w, 1100)
    dpi = max(96 if LOW else 110, min(160 if LOW else 200, int(72 * max_w / max(rect.width, 1))))
    pix = page.get_pixmap(clip=rect, dpi=dpi, alpha=False)
    ext = "png" if png else "jpg"
    fn = f"{name_base}.{ext}"
    pix.save(os.path.join(outdir, fn)) if png else pix.save(os.path.join(outdir, fn), jpg_quality=82)
    return fn, pix.width, pix.height


def cover_colors(path):
    """Dominant + average colour of the cover, used for the reader's 'Book' theme."""
    try:
        from PIL import Image, ImageStat
        im = Image.open(path).convert("RGB")
        im.thumbnail((120, 170))
        q = im.quantize(6, method=Image.Quantize.MEDIANCUT)
        pal = q.getpalette()[:18]
        cols = sorted(q.getcolors(), reverse=True)

        def sat(c):
            mx, mn = max(c), min(c)
            return 0 if mx == 0 else (mx - mn) / mx

        cands = [tuple(pal[i * 3:i * 3 + 3]) for _, i in cols]
        pick = next((c for c in cands if sat(c) > 0.2 and 45 < sum(c) / 3 < 220), cands[0])
        avg = tuple(int(v) for v in ImageStat.Stat(im).mean)
        hx = lambda c: "#%02x%02x%02x" % c
        return {"dom": hx(pick), "avg": hx(avg)}
    except Exception:
        return None


def rect_overlap_frac(a, b):
    inter = a & b
    if inter.is_empty:
        return 0.0
    return inter.get_area() / max(min(a.get_area(), b.get_area()), 1)


def find_tables(page, lines):
    rects, tabs = [], []
    try:
        finder = page.find_tables()
    except Exception:
        return tabs
    for t in finder.tables:
        try:
            rows = t.extract()
        except Exception:
            continue
        rows = [[re.sub(r"\s+", " ", clean_text(c or "")).replace("\u0001", "").strip() for c in r] for r in rows]
        rows = [r for r in rows if any(c for c in r)]
        if len(rows) < 2 or max(len(r) for r in rows) < 2:
            continue
        cells = [c for r in rows for c in r]
        if sum(1 for c in cells if c) / max(len(cells), 1) < 0.4:
            continue
        tabs.append(Tbl(fitz.Rect(t.bbox), rows))
    return tabs


def find_figures(page, doc_state, tables, lines, text_lines_count, allow_vector=True):
    figs_rects = []
    pr = page.rect
    parea = pr.get_area() or 1
    try:
        for info in page.get_image_info():
            r = fitz.Rect(info["bbox"]) & pr
            frac = r.get_area() / parea
            if r.is_empty or frac < 0.012 or r.width < 36 or r.height < 36:
                continue
            if frac > 0.80 and text_lines_count >= 4:  # background / watermark plate
                continue
            figs_rects.append([r, False])
    except Exception:
        pass
    try:
        n_draw = len(page.get_cdrawings())
    except Exception:
        n_draw = 0
    if allow_vector and n_draw >= 3:
        try:
            for r in page.cluster_drawings():
                r = fitz.Rect(r) & pr
                frac = r.get_area() / parea
                if r.width < 70 or r.height < 55 or frac < 0.02 or frac > 0.7:
                    continue
                if any(rect_overlap_frac(r, t) > 0.5 for t in tables):
                    continue
                inside = sum(1 for l in lines if rect_overlap_frac(fitz.Rect(l.x0, l.y0, l.x1, l.y1), r) > 0.6)
                if inside >= 6:  # a callout / shaded box full of real text
                    continue
                figs_rects.append([r, True])
        except Exception:
            pass
    # merge overlaps
    merged = []
    for r, vec in sorted(figs_rects, key=lambda x: x[0].y0):
        for m in merged:
            if rect_overlap_frac(r, m[0]) > 0.35:
                m[0] = m[0] | r
                m[1] = m[1] or vec
                break
        else:
            merged.append([fitz.Rect(r), vec])
    return merged


# ----------------------------------------------------------------------------
# Line classification helpers
# ----------------------------------------------------------------------------
def line_is_mono(ln):
    return ln.mono > 0.85


def line_align(ln, cl, cr, body):
    cw = cr - cl
    if cw <= 0:
        return None
    mid = (ln.x0 + ln.x1) / 2
    if abs(mid - (cl + cr) / 2) < 0.025 * cw + 3 and ln.x0 - cl > 1.5 * body and ln.w < cw - 3 * body:
        return "c"
    if abs(ln.x1 - cr) < 3 and ln.x0 - cl > 5 * body and ln.w < 0.8 * cw:
        return "r"
    return None


def join_runs(lines):
    """Join line runs into paragraph runs, resolving hyphenation."""
    runs = []

    def push(t, f):
        if not t:
            return
        if runs and runs[-1][1] == f:
            runs[-1][0] += t
        else:
            runs.append([t, f])

    for li, ln in enumerate(lines):
        lr = [list(r) for r in ln.runs]
        # strip leading space of line start (keep for pre handled elsewhere)
        while lr and not lr[0][0].strip():
            lr.pop(0)
        if lr:
            lr[0][0] = lr[0][0].lstrip()
        while lr and not lr[-1][0].strip():
            lr.pop()
        if lr:
            lr[-1][0] = lr[-1][0].rstrip()
        if not lr:
            continue
        if runs:
            prev_text = runs[-1][0]
            first = lr[0][0]
            if prev_text.endswith("\u0001"):
                runs[-1][0] = prev_text[:-1]
            elif prev_text.endswith("-") and len(prev_text) > 1 and prev_text[-2].isalpha() and first[:1].islower():
                runs[-1][0] = prev_text[:-1]
            else:
                push(" ", runs[-1][1])
        for t, f in lr:
            push(t, f)
    out = []
    for t, f in runs:
        t = t.replace("\u0001", "")
        t = re.sub(r"[ \t]{2,}", " ", t)
        if t:
            out.append([t, f])
    # merge again after cleanup
    merged = []
    for t, f in out:
        if merged and merged[-1][1] == f:
            merged[-1][0] += t
        else:
            merged.append([t, f])
    return merged


def runs_text(runs):
    return "".join(r[0] for r in runs)


def flag_fraction(runs, flag):
    total = sum(len(r[0].strip()) for r in runs) or 1
    return sum(len(r[0].strip()) for r in runs if r[1] & flag) / total


def finalize_runs(runs, kind, heading=False):
    if not runs:
        return runs
    text = runs_text(runs)
    words = len(text.split())
    bold_f, ital_f = flag_fraction(runs, B), flag_fraction(runs, I)
    drop = 0
    if bold_f >= 0.85 and words >= 25:
        drop |= B
    if ital_f >= 0.85 and kind == "q":
        drop |= I
    if drop:
        runs = [[t, f & ~drop] for t, f in runs]
    merged = []
    for t, f in runs:
        if merged and merged[-1][1] == f:
            merged[-1][0] += t
        else:
            merged.append([t, f])
    merged[0][0] = merged[0][0].lstrip()
    merged[-1][0] = merged[-1][0].rstrip()
    return [m for m in merged if m[0]]


# ----------------------------------------------------------------------------
# Main extraction
# ----------------------------------------------------------------------------
def extract(pdf_path, outdir, title_hint="", ocr_lang="eng", allow_ocr=True, max_pages=0):
    os.makedirs(outdir, exist_ok=True)
    doc = fitz.open(pdf_path)
    if doc.needs_pass:
        raise RuntimeError("PASSWORD_PROTECTED: this PDF is password protected")
    n_pages = len(doc)
    if max_pages and n_pages > max_pages:
        n_pages = max_pages
    if n_pages == 0:
        raise RuntimeError("EMPTY: this PDF has no pages")

    warnings_out = []
    can_ocr = allow_ocr and ocr_available()
    ocr_pages, imaged_pages = 0, 0
    page_sizes, pages_lines, page_mode = [], [], []

    # ---------------- Pass A: raw lines ----------------
    for pi in range(n_pages):
        page = doc[pi]
        page_sizes.append((page.rect.width, page.rect.height))
        lines = page_lines(page)
        text_len = sum(l.chars for l in lines)
        sample = " ".join(l.text for l in lines[:40])
        coverage = page_image_coverage(page)
        need_ocr = (text_len < 25 and coverage > 0.35) or (text_len >= 25 and is_garbled(sample) and coverage > 0.2)
        mode = "text"
        if need_ocr:
            if can_ocr and ocr_pages < MAX_OCR_PAGES:
                try:
                    tp = page.get_textpage_ocr(flags=fitz.TEXT_PRESERVE_LIGATURES, language=ocr_lang, dpi=OCR_DPI, full=True)
                    lines = page_lines(page, textpage=tp, ocr=True)
                    mode = "ocr"
                    ocr_pages += 1
                except Exception as e:  # tesseract hiccup
                    warnings_out.append(f"OCR failed on page {pi + 1}: {str(e)[:80]}")
                    lines, mode = [], "image"
            else:
                lines, mode = [], "image"
        pages_lines.append(lines)
        page_mode.append(mode)
        progress("reading", 0.02 + 0.45 * (pi + 1) / n_pages)
        relax(pi)

    if any(m == "image" for m in page_mode):
        imaged_pages = sum(1 for m in page_mode if m == "image")
        if not can_ocr:
            warnings_out.append(f"{imaged_pages} scanned page(s) were kept as images because OCR (Tesseract) is not available on the server.")
        elif ocr_pages >= MAX_OCR_PAGES:
            warnings_out.append(f"Only the first {MAX_OCR_PAGES} scanned pages were read with OCR to fit this server; {imaged_pages} later page(s) were kept as images.")

    # ---------------- Pass B: doc-level statistics ----------------
    progress("analysing", 0.5)
    strip_running_text(pages_lines, page_sizes)

    size_chars = collections.Counter()
    for lines in pages_lines:
        for l in lines:
            if len(l.text.split()) >= 4:
                size_chars[round(l.size * 2) / 2] += l.chars
    if not size_chars:
        for lines in pages_lines:
            for l in lines:
                size_chars[round(l.size * 2) / 2] += l.chars
    body = size_chars.most_common(1)[0][0] if size_chars else 11.0
    body = max(body, 5.0)

    # outline (bookmarks)
    toc = []
    try:
        for lvl, ttl, pg in doc.get_toc(simple=True):
            if ttl and ttl.strip():
                toc.append((int(lvl), norm_title(ttl), int(pg)))
    except Exception:
        pass
    toc_by_page = collections.defaultdict(dict)
    for lvl, ttl, pg in toc:
        if ttl:
            toc_by_page[pg - 1][ttl] = min(lvl, 3)

    # heading size clusters (short, larger-than-body lines)
    head_sizes = collections.Counter()
    first_page_words = sum(len(l.text.split()) for l in pages_lines[0]) if pages_lines else 0
    for pi, lines in enumerate(pages_lines):
        if pi == 0 and first_page_words < 60 and n_pages > 1:
            continue  # cover/title page doesn't define heading levels
        for l in lines:
            words = len(l.text.split())
            if l.size >= body + max(1.2, 0.12 * body) and words <= 18 and not l.mono > 0.5:
                head_sizes[round(l.size * 2) / 2] += 1
    min_count = 1 if n_pages <= 6 else 2
    cands = sorted([s for s, c in head_sizes.items() if c >= min_count], reverse=True)
    clusters = []
    for s in cands:
        if clusters and clusters[-1][-1] - s < 0.9:
            clusters[-1].append(s)
        else:
            clusters.append([s])
    clusters = clusters[:3]

    def size_level(sz):
        if not clusters or sz < body + max(1.2, 0.12 * body):
            return None
        for lvl, cl in enumerate(clusters, 1):
            if sz >= cl[-1] - 0.75:
                return lvl
        return min(len(clusters) + 1, 3)

    body_lines = [l for lines in pages_lines for l in lines if abs(l.size - body) < 0.6 and len(l.text.split()) >= 6]
    body_bold = (sum(l.bold for l in body_lines) / len(body_lines)) if body_lines else 0.0

    # justified?
    wide, just = 0, 0
    for lines in pages_lines:
        xs1 = [l.x1 for l in lines if abs(l.size - body) < 0.8]
        if len(xs1) < 8:
            continue
        r = percentile(xs1, 0.9)
        for l in lines:
            if abs(l.size - body) < 0.8 and l.w > 0.6 * (r - min(x.x0 for x in lines)):
                wide += 1
                if abs(l.x1 - r) < 2.5:
                    just += 1
    justified = wide >= 30 and just / max(wide, 1) >= 0.5

    # ---------------- Pass C: per-page assembly ----------------
    blocks = []
    cover = {"t": "cover", "img": None, "lines": []}
    state = {"img_n": 0}
    cover_page_used = False
    cur = None
    pending_drop = ""
    last_page_for_cur = -1

    def flush():
        nonlocal cur
        if cur is None:
            return
        b = build_block(cur, body, justified)
        if b:
            blocks.append(b)
        cur = None

    def start(kind, ln, page_i, colL, colR, **extra):
        nonlocal cur
        flush()
        cur = {"kind": kind, "lines": [ln], "page": page_i + 1, "colL": colL, "colR": colR, **extra}

    for pi in range(n_pages):
        page = doc[pi]
        pw, ph = page_sizes[pi]
        lines = pages_lines[pi]
        mode = page_mode[pi]

        # --- page-level image fallback ---
        if mode == "image":
            flush()
            fn = save_clip(page, page.rect, outdir, f"page-{pi + 1:04d}", max_w=1300)
            if fn:
                blocks.append({"t": "img", "src": fn[0], "w": fn[1], "h": fn[2], "pg": pi + 1, "full": True})
            progress("structuring", 0.5 + 0.45 * (pi + 1) / n_pages)
            continue

        # --- tables / figures ---
        items = list(lines)
        tables, figs = [], []
        try:
            n_draw = len(page.get_cdrawings())
        except Exception:
            n_draw = 0
        if mode == "text" and 6 <= n_draw <= MAX_DRAW_TABLES:
            try:
                tables = find_tables(page, lines)
            except Exception:  # incl. MemoryError — skip tables on this page, keep going
                tables = []
        figure_rects = []
        if mode != "ocr":
            try:
                figure_rects = find_figures(page, state, [fitz.Rect(t.x0, t.y0, t.x1, t.y1) for t in tables], lines, len(lines),
                                            allow_vector=n_draw <= MAX_DRAW_FIGS)
            except Exception:
                figure_rects = []
        if mode != "ocr":
            for r, vec in figure_rects:
                if pi == 0 and r.get_area() / (pw * ph) > 0.5:
                    continue  # cover art handled below
                if state["img_n"] >= 400:
                    break
                state["img_n"] += 1
                res = save_clip(page, r, outdir, f"img-{state['img_n']:04d}", png=vec)
                if res:
                    f = Fig(r, res[0], res[1], res[2])
                    figs.append(f)
        # drop text that lives inside tables / figure labels
        def inside(l, rects, thr=0.6):
            lr = fitz.Rect(l.x0, l.y0, l.x1, l.y1)
            return any(rect_overlap_frac(lr, rr) > thr for rr in rects)

        trects = [fitz.Rect(t.x0, t.y0, t.x1, t.y1) for t in tables]
        frects = [fitz.Rect(f.x0, f.y0, f.x1, f.y1) for f in figs]
        items = [l for l in lines if not inside(l, trects) and not inside(l, frects)]

        # --- cover detection (page 0) ---
        if pi == 0:
            words0 = sum(len(l.text.split()) for l in lines)
            cov0 = page_image_coverage(page)
            cover_like = (cov0 > 0.5 and words0 < 60) or (words0 < 45 and n_pages > 1)
            try:
                if cover_like:
                    res = save_clip(page, page.rect, outdir, "cover", max_w=900)
                    if res:
                        cover["img"] = res[0]
                        cover["w"], cover["h"] = res[1], res[2]
                        cover["colors"] = cover_colors(os.path.join(outdir, res[0]))
                        cover["art"] = cov0 > 0.5
                if cover_like and words0 < 60 and lines:
                    cover["lines"] = [{"x": re.sub(r"\s+", " ", l.text.replace("\u0001", "")).strip(), "s": round(l.size, 1)}
                                      for l in sorted(lines, key=lambda l: (l.y0, l.x0))]
                    if cov0 <= 0.5:
                        cover["img"] = cover["img"]  # keep thumbnail, reader renders typographic cover
                    cover_page_used = True
                    progress("structuring", 0.5 + 0.45 / n_pages)
                    continue
                if cover_like and cov0 > 0.5:
                    cover_page_used = True
                    progress("structuring", 0.5 + 0.45 / n_pages)
                    continue
            except Exception:
                pass

        allitems = items + tables + figs
        split = detect_split(items, pw) if mode == "text" else None
        if mode == "ocr":
            split = detect_split(items, pw)
        ordered = merge_rows(order_items(allitems, split))

        # margins per column
        col_lines = collections.defaultdict(list)
        for it in ordered:
            if isinstance(it, Line) and abs(it.size - body) < 0.9 and len(it.text.split()) >= 3:
                col_lines[it.col].append(it)
        all_x0 = [l.x0 for l in items] or [0]
        bounds = {}
        for c in (0, 1, 2):
            ls = col_lines.get(c) or (col_lines.get(0) if c == 2 else None) or []
            if c == 2 and split is not None:
                left = min([l.x0 for l in (col_lines.get(0) or [])] or [min(all_x0)])
                right = max([l.x1 for l in (col_lines.get(1) or col_lines.get(0) or [])] or [pw])
            else:
                left = mode_round([l.x0 for l in ls], 2.0) if ls else min(all_x0)
                if ls:
                    # use the smallest frequent x0 so hanging paragraphs don't shift the margin
                    cnt = collections.Counter(round(l.x0 / 2) * 2 for l in ls)
                    frequent = [x for x, n in cnt.items() if n >= max(2, 0.15 * len(ls))]
                    left = min(frequent) if frequent else left
                right = percentile([l.x1 for l in ls], 0.92) if ls else pw
            bounds[c] = (left, right)
        pitches = []
        prev_l = None
        for it in ordered:
            if isinstance(it, Line) and prev_l is not None and it.col == prev_l.col and abs(it.size - prev_l.size) < 0.6 and abs(it.size - body) < 0.9:
                p = it.y0 - prev_l.y0
                if 0.8 * it.size < p < 2.4 * it.size:
                    pitches.append(p)
            prev_l = it if isinstance(it, Line) else None
        pitch = statistics.median(pitches) if pitches else body * 1.3

        mark_alignment(ordered, bounds, body, pitch)
        prev_item = None
        first_in_col = True
        last_col = None
        for it in ordered:
            colL, colR = bounds.get(it.col, bounds[0])
            if last_col is not None and it.col != last_col:
                first_in_col = True
            last_col = it.col

            # ---- figure ----
            if it.kind == "fig":
                flush()
                blocks.append({"t": "img", "src": it.src, "w": it.w, "h": it.h, "pg": pi + 1})
                prev_item = it
                first_in_col = False
                continue
            # ---- table ----
            if it.kind == "tbl":
                flush()
                blocks.append({"t": "tbl", "rows": it.rows, "hd": True, "pg": pi + 1})
                prev_item = it
                first_in_col = False
                continue

            ln = it
            text = ln.text.strip()
            if not text:
                continue
            words = len(text.split())
            toc_titles = toc_by_page.get(pi, {})
            nt = norm_title(text)

            # drop caps: a single huge letter
            if len(text) <= 2 and ln.size > 1.8 * body and text.isalpha():
                pending_drop = text
                continue
            if pending_drop:
                ln.runs.insert(0, [pending_drop, 0])
                ln.text = pending_drop + ln.text
                text = ln.text.strip()
                pending_drop = ""

            # ---- table-of-contents line with dot leaders ----
            mlead = LEADER_RE.match(text)
            if mlead and re.search(r"(?:[.\u00b7\u2026]\s*){3,}", text):
                flush()
                blocks.append({"t": "ti", "x": mlead.group(1).strip(), "pg": pi + 1})
                prev_item = ln
                first_in_col = False
                continue

            # ---- heading? ----
            lvl = None
            if toc_titles:
                if nt in toc_titles:
                    lvl = toc_titles[nt]
                elif len(nt) >= 5 and words <= 14 and any(t.startswith(nt) for t in toc_titles):
                    lvl = next(l for t, l in toc_titles.items() if t.startswith(nt))
            if lvl is None and not line_is_mono(ln):
                sl = size_level(ln.size)
                if sl and words <= 18 and not text.endswith(",") and not (text.endswith(".") and words > 8):
                    lvl = sl
            if lvl is None and not line_is_mono(ln) and words <= 10 and len(text) >= 3:
                gap_before = ln.y0 - (prev_item.y1 if prev_item is not None else -999)
                iso = first_in_col or gap_before > 0.55 * ln.size + (pitch - ln.size)
                if ln.bold >= 0.9 and body_bold < 0.5 and iso and not text.endswith((".", ",", ";")):
                    lvl = min(len(clusters) + 1, 3) if clusters else 2
                elif text.isupper() and sum(c.isalpha() for c in text) >= 4 and iso and ln.size >= body - 0.3 and not NUM_RE.match(text):
                    lvl = min(len(clusters) + 1, 3) if clusters else 2

            if lvl is not None and not LEADER_RE.match(text):
                al = ln.align
                # merge multi-line heading
                if cur and cur["kind"] == "h" and cur["lvl"] == lvl and ln.y0 - cur["lines"][-1].y1 < 0.9 * ln.size and abs(ln.size - cur["lines"][-1].size) < 1.0 and cur["page"] == pi + 1:
                    cur["lines"].append(ln)
                else:
                    start("h", ln, pi, colL, colR, lvl=lvl, align=al)
                prev_item = ln
                first_in_col = False
                continue

            # ---- code / mono ----
            if line_is_mono(ln):
                if cur and cur["kind"] == "pre" and cur["page"] == pi + 1 and ln.y0 - cur["lines"][-1].y1 < 1.2 * ln.size:
                    cur["lines"].append(ln)
                else:
                    start("pre", ln, pi, colL, colR)
                prev_item = ln
                first_in_col = False
                continue

            # ---- list item ----
            m = BULLET_RE.match(ln.text) or NUM_RE.match(ln.text) or (ALPHA_RE.match(ln.text) if ln.x0 - colL > 0.6 * body else None)
            if m and not (m.group(1) in "-\u2013\u2014*" and ln.x0 - colL < 0.3 * body and words < 3):
                marker = m.group(1)
                ordered_li = not BULLET_RE.match(ln.text)
                strip_marker(ln, m.end())
                start("li", ln, pi, colL, colR, marker=marker, ordered=ordered_li, mx=ln.x0)
                prev_item = ln
                first_in_col = False
                continue

            # ---- continuing a list item (hanging indent)? ----
            if cur and cur["kind"] == "li" and cur["page"] == pi + 1 and ln.col == cur["lines"][-1].col:
                first = cur["lines"][0]
                gap = ln.y0 - cur["lines"][-1].y1
                if ln.x0 >= first.x0 - 1.0 and gap < 0.9 * ln.size and ln.x0 - colL > 0.5 * body:
                    cur["lines"].append(ln)
                    prev_item = ln
                    continue

            # ---- paragraph / verse ----
            align = ln.align
            new_par = True
            if cur and cur["kind"] == "p":
                last = cur["lines"][-1]
                same_page = cur["page"] == pi + 1
                same_col = same_page and ln.col == last.col
                if same_col:
                    gap_pitch = ln.y0 - last.y0
                    new_par = False
                    if gap_pitch > pitch * 1.38 or gap_pitch < 0:
                        new_par = True
                    elif ln.x0 - colL > 0.7 * body and last.x0 - colL <= 0.7 * body and cur.get("align") is None:
                        new_par = True
                    elif last.x0 - ln.x0 > 0.7 * body and last.text.rstrip().endswith(TERMINAL) and ln.x0 - colL < 0.7 * body and last.x0 - colL > 0.7 * body:
                        new_par = True
                    elif last.x1 < ((max(l.x1 for l in cur["lines"]) if len(cur["lines"]) >= 2 else colR) - 3.0 * body) and last.text.rstrip().endswith(TERMINAL) and (ln.text[:1].isupper() or ln.text[:1] in "\"\u201c\u2018'"):
                        new_par = True
                    elif (align or None) != cur.get("align"):
                        new_par = True
                    elif abs(ln.size - last.size) > 1.2:
                        new_par = True
                else:
                    # continuation across a column / page break
                    last_text = last.text.rstrip()
                    unfinished = not last_text.endswith(TERMINAL) or last_text.endswith("-")
                    no_indent = ln.x0 - colL <= 0.7 * body
                    if no_indent and (unfinished or ln.text[:1].islower()) and abs(ln.size - last.size) < 1.2 and (align or None) == cur.get("align"):
                        new_par = False
            if new_par:
                start("p", ln, pi, colL, colR, align=align)
            else:
                cur["lines"].append(ln)
                if cur.get("align") is None and align:
                    pass
            prev_item = ln
            first_in_col = False

        flush()  # paragraphs never continue across a page unless handled above → keep open instead
        # NOTE: continuation across pages is handled by merge_blocks() below
        progress("structuring", 0.5 + 0.45 * (pi + 1) / n_pages)
        relax(pi)

    flush()
    progress("finishing", 0.96)

    blocks = merge_blocks(blocks, body)
    blocks = finalize_blocks(blocks, body, justified)

    # title / author
    meta = doc.metadata or {}
    title = (meta.get("title") or "").strip()
    cover_lines = [l for l in cover["lines"] if len(l["x"]) > 1]
    cover_title, cover_author = "", ""
    if cover_lines:
        mx = max(l["s"] for l in cover_lines)
        parts = [l["x"] for l in cover_lines if mx - l["s"] <= 2.5]
        cover_title = " ".join(parts)
        rest = [l for l in cover_lines if mx - l["s"] > 2.5 and 3 < len(l["x"]) < 60 and not re.search(r"\d{3,}", l["x"])]
        if rest:
            cover_author = max(rest, key=lambda l: l["s"])["x"]
    bad_title = (not title or len(title) < 3 or
                 re.search(r"\.(docx?|pdf|indd|tex|pptx?)$|^untitled|^microsoft word|^\(anonymous\)|^unknown", title, re.I))
    if bad_title:
        title = cover_title
        if not title:
            first_h = next((b for b in blocks if b["t"] == "h"), None)
            title = first_h["x"] if first_h else ""
    if not title:
        title = title_hint or "Untitled book"
    if title.isupper() and len(title) > 3:
        small = {"of", "the", "a", "an", "and", "in", "on", "to", "for", "at", "by"}
        words_ = title.lower().split()
        title = " ".join(w if (i and w in small) else w.capitalize() for i, w in enumerate(words_))
    author = (meta.get("author") or "").strip()
    if re.match(r"^\(?(anonymous|unknown|admin|user|author)\)?$", author, re.I):
        author = ""
    if not author:
        author = cover_author
    author = author if len(author) < 80 else ""

    all_text = " ".join(runs_text(b["r"]) if "r" in b else b.get("x", "") for b in blocks[:400])
    lang = detect_lang(all_text)
    words = len(all_text.split()) if len(blocks) <= 400 else sum(len((runs_text(b["r"]) if "r" in b else b.get("x", "")).split()) for b in blocks)

    # chapter-break suggestion
    h1 = [i for i, b in enumerate(blocks) if b["t"] == "h" and b["l"] == 1]
    suggest = False
    if 2 <= len(h1) <= 60:
        spans = [(h1[i + 1] if i + 1 < len(h1) else len(blocks)) - h1[i] for i in range(len(h1))]
        suggest = statistics.median(spans) >= 8

    paras = [b for b in blocks if b["t"] == "p" and b.get("_n", 0) >= 2]
    indented = (sum(1 for b in paras if b.get("fi")) / len(paras) >= 0.45) if len(paras) >= 6 else False

    for b in blocks:
        for k in [k for k in b if k.startswith("_")]:
            del b[k]

    book = {
        "v": 2,
        "title": title[:200],
        "author": author,
        "lang": lang,
        "pages": n_pages,
        "words": words,
        "cover": cover,
        "ocr": {"used": ocr_pages > 0, "pages": ocr_pages, "available": can_ocr, "lang": ocr_lang, "imagePages": imaged_pages},
        "style": {"justified": justified, "indentedParas": indented, "chapterBreaks": suggest, "bodyPt": body},
        "warnings": warnings_out,
        "blocks": blocks,
    }
    with open(os.path.join(outdir, "book.json"), "w", encoding="utf-8") as f:
        json.dump(book, f, ensure_ascii=False, separators=(",", ":"))
    return {
        "title": book["title"], "author": author, "lang": lang, "pages": n_pages, "words": words,
        "blocks": len(blocks), "cover": cover["img"], "ocr": book["ocr"], "style": book["style"], "warnings": warnings_out,
        "headings": sum(1 for b in blocks if b["t"] == "h"),
    }


def strip_marker(ln, upto):
    """Remove the list marker (first `upto` chars) from a line's runs."""
    n = upto
    new_runs = []
    for t, f in ln.runs:
        if n >= len(t):
            n -= len(t)
            continue
        new_runs.append([t[n:], f])
        n = 0
    ln.runs = new_runs
    ln.text = "".join(r[0] for r in new_runs)


def build_block(cur, body, justified):
    kind = cur["kind"]
    lines = cur["lines"]
    first = lines[0]
    colL, colR = cur["colL"], cur["colR"]
    if kind == "h":
        text = " ".join(l.text.strip() for l in lines)
        text = re.sub(r"\s+", " ", text.replace("\u0001", "")).strip()
        if not text:
            return None
        b = {"t": "h", "l": cur["lvl"], "x": text, "pg": cur["page"]}
        if cur.get("align") == "c":
            b["a"] = "c"
        return b
    if kind == "pre":
        left = min(l.x0 for l in lines)
        cw = max(l.size for l in lines) * 0.6
        rows = []
        for l in lines:
            txt = "".join(r[0] for r in l.runs).replace("\u0001", "").rstrip()
            lead = len(txt) - len(txt.lstrip(" "))
            extra = int(round((l.x0 - left) / cw)) if cw else 0
            rows.append(" " * (max(0, extra) + lead) + txt.lstrip(" "))
        return {"t": "pre", "x": "\n".join(rows).strip("\n"), "pg": cur["page"]}
    runs = join_runs(lines)
    if not runs_text(runs).strip():
        return None
    size = statistics.mean(l.size for l in lines)
    n = len(lines)
    block_left = min(l.x0 for l in lines[1:]) if n > 1 else first.x0
    b = {
        "t": "li" if kind == "li" else "p",
        "r": runs, "pg": cur["page"],
        "_n": n, "_dx0": first.x0 - colL, "_dxl": block_left - colL, "_size": size,
        "_rin": (colR - max(l.x1 for l in lines[:-1])) if n > 1 else 0,
        "_ital": flag_fraction(runs, I), "_body": body, "_w": [round(l.w) for l in lines], "_colw": colR - colL,
        "_ends": [l.text.rstrip().endswith(TERMINAL) for l in lines], "_x1": [l.x1 for l in lines],
    }
    if kind == "p" and n >= 2:
        widths = [l.w for l in lines]
        colw = max(colR - colL, 1)
        ragged = n >= 3 and statistics.median(widths) < 0.6 * colw and (max(widths) - min(widths)) > 0.12 * colw \
            and not any(l.text.rstrip().endswith("-") for l in lines)
        if (cur.get("align") == "c" and n >= 2) or ragged:
            verse = {"t": "v", "x": "\n".join(re.sub(r"\s+", " ", l.text.replace("\u0001", "")).strip() for l in lines), "pg": cur["page"]}
            if cur.get("align") == "c":
                verse["a"] = "c"
            return verse
    if kind == "li":
        b["o"] = bool(cur.get("ordered"))
        b["m"] = cur.get("marker") if b["o"] else ""
        b["_mx"] = cur["mx"]
    if cur.get("align") in ("c", "r"):
        b["a"] = cur["align"]
    return b


def merge_blocks(blocks, body):
    """Join paragraphs that were split by a page break but are really one."""
    out = []
    for b in blocks:
        if out and b["t"] == "p" and out[-1]["t"] == "p" and b.get("pg") != out[-1].get("pg") and b.get("_dx0", 0) <= 0.7 * body and not b.get("a") and not out[-1].get("a"):
            prev_text = runs_text(out[-1]["r"]).rstrip()
            nxt = runs_text(b["r"]).lstrip()
            unfinished = (not prev_text.endswith(TERMINAL)) or prev_text.endswith("-")
            if (unfinished or nxt[:1].islower()) and abs(b["_size"] - out[-1]["_size"]) < 1.2:
                pr = out[-1]["r"]
                if prev_text.endswith("-") and len(prev_text) > 1 and prev_text[-2].isalpha() and nxt[:1].islower():
                    pr[-1][0] = pr[-1][0].rstrip()[:-1]
                else:
                    pr.append([" ", pr[-1][1]])
                pr.extend(b["r"])
                out[-1]["_n"] += b["_n"]
                out[-1]["_w"] += b["_w"]
                continue
        out.append(b)
    return out


def finalize_blocks(blocks, body, justified):
    unit = 1.5 * body
    # paragraph / quote / verse / indent decisions
    multi = [b for b in blocks if b["t"] == "p" and b["_n"] >= 2]
    first_indent_style = False
    if len(multi) >= 6:
        fi_count = sum(1 for b in multi if (b["_dx0"] - b["_dxl"]) >= 0.7 * body)
        first_indent_style = fi_count / len(multi) >= 0.4
    out = []
    for b in blocks:
        t = b["t"]
        if t == "p":
            n = b["_n"]
            dxl, dx0 = b["_dxl"], b["_dx0"]
            lvl = int(round(dxl / unit)) if dxl >= 0.9 * body else 0
            fi = False
            if n > 1:
                fi = (dx0 - dxl) >= 0.7 * body
            elif dx0 >= 0.9 * body:
                if first_indent_style and dx0 < 2.4 * body and not (b.get("a")):
                    fi, lvl = True, 0
                else:
                    lvl = int(round(dx0 / unit)) or 1
            lvl = max(0, min(lvl, 3))
            text = runs_text(b["r"])
            m = LEADER_RE.match(text.strip())
            if m and re.search(r"(?:[.\u00b7\u2026]\s*){3,}", text):
                out.append({"t": "ti", "x": m.group(1).strip(), "pg": b["pg"]})
                continue
            if CAPTION_RE.match(text) and len(text) < 220 and out and out[-1]["t"] == "img" and "cap" not in out[-1] and b["pg"] == out[-1].get("pg"):
                out[-1]["cap"] = text.strip()
                continue
            quote = lvl >= 1 and (b["_rin"] >= 1.2 * body or b["_ital"] >= 0.7)
            blk = {"t": "q" if quote else "p", "r": finalize_runs(b["r"], "q" if quote else "p"), "pg": b["pg"], "_n": n}
            if lvl and not quote:
                blk["i"] = lvl
            if quote and lvl > 2:
                blk["i"] = lvl - 2
            if fi:
                blk["fi"] = 1
            if b.get("a"):
                blk["a"] = b["a"]
            if not blk["r"]:
                continue
            out.append(blk)
        elif t == "li":
            blk = {"t": "li", "r": finalize_runs(b["r"], "li"), "o": b["o"], "pg": b["pg"], "_mx": b["_mx"]}
            if b["o"]:
                blk["m"] = b["m"]
            if blk["r"]:
                out.append(blk)
        else:
            out.append(b)
    # list nesting levels: relative to the smallest marker x in a run of list items
    i = 0
    while i < len(out):
        if out[i]["t"] != "li":
            i += 1
            continue
        j = i
        while j < len(out) and out[j]["t"] == "li":
            j += 1
        base = min(out[k]["_mx"] for k in range(i, j))
        ds = sorted({round(out[k]["_mx"] - base) for k in range(i, j)})
        groups = []
        for d in ds:  # cluster marker x positions (OCR jitter tolerant)
            if groups and d - groups[-1][-1] <= 6:
                groups[-1].append(d)
            else:
                groups.append([d])
        for k in range(i, j):
            d = out[k]["_mx"] - base
            lvl = next((n for n, g in enumerate(groups) if g[0] - 4 <= d <= g[-1] + 4), 0)
            if lvl:
                out[k]["i"] = min(lvl, 3)
        i = j
    for b in out:
        b.pop("_mx", None)
    # the printed table of contents has page numbers that mean nothing once the book
    # reflows; the reader and exporter generate a live one from the headings instead.
    cleaned = []
    for k, b in enumerate(out):
        if b["t"] == "ti":
            continue
        if b["t"] == "h" and re.match(r"^(table of )?contents?$", b["x"].strip(), re.I) and k + 1 < len(out) and out[k + 1]["t"] == "ti":
            continue
        cleaned.append(b)
    out = cleaned
    return out


def detect_lang(text):
    sample = text[:6000]
    if not sample:
        return "en"
    letters = [c for c in sample if c.isalpha()]
    if not letters:
        return "en"
    dev = sum(1 for c in letters if "\u0900" <= c <= "\u097f")
    tel = sum(1 for c in letters if "\u0c00" <= c <= "\u0c7f")
    tam = sum(1 for c in letters if "\u0b80" <= c <= "\u0bff")
    ara = sum(1 for c in letters if "\u0600" <= c <= "\u06ff")
    n = len(letters)
    for code, v in (("hi", dev), ("te", tel), ("ta", tam), ("ar", ara)):
        if v / n > 0.3:
            return code
    low = " " + sample.lower() + " "
    scores = {
        "en": sum(low.count(w) for w in (" the ", " and ", " of ", " to ", " was ")),
        "es": sum(low.count(w) for w in (" el ", " la ", " de ", " que ", " los ")),
        "fr": sum(low.count(w) for w in (" le ", " les ", " des ", " est ", " une ")),
        "de": sum(low.count(w) for w in (" der ", " die ", " und ", " das ", " nicht ")),
    }
    best = max(scores, key=scores.get)
    return best if scores[best] > 4 else "en"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("outdir")
    ap.add_argument("--title", default="")
    ap.add_argument("--ocr-lang", default="eng")
    ap.add_argument("--no-ocr", action="store_true")
    ap.add_argument("--max-pages", type=int, default=0)
    a = ap.parse_args()
    try:
        progress("opening", 0.01)
        res = extract(a.pdf, a.outdir, a.title, a.ocr_lang, not a.no_ocr, a.max_pages)
        progress("done", 1.0)
        emit("RESULT", res)
    except Exception as e:  # noqa
        emit("ERROR", str(e)[:300])
        sys.exit(1)


if __name__ == "__main__":
    main()
