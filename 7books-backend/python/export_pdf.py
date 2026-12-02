#!/usr/bin/env python3
import os, sys
if sys.platform == "darwin" and not os.environ.get("_7BOOKS_REEXEC"):
    # macOS: Homebrew's Pango isn't on the default library path and DYLD_* is stripped by shells,
    # so restart this script once with the path set (needed by WeasyPrint).
    _libs = [p for p in ("/opt/homebrew/lib", "/usr/local/lib") if os.path.isdir(p)]
    if _libs:
        os.environ["DYLD_FALLBACK_LIBRARY_PATH"] = ":".join(_libs + [os.environ.get("DYLD_FALLBACK_LIBRARY_PATH", "")]).strip(":")
        os.environ["_7BOOKS_REEXEC"] = "1"
        os.execv(sys.executable, [sys.executable] + sys.argv)
"""
7books PDF exporter
===================
book.json  +  the reader's theme/typography  ->  a real, themed PDF.

Usage:
    python3 export_pdf.py <bookdir> <out.pdf>      (options JSON on stdin)

Options (all optional):
{
  "pageSize": "a5" | "a4" | "letter" | "6x9",
  "margins":  "compact" | "normal" | "airy",
  "cover":    "styled" | "original" | "none",
  "toc": true, "pageNumbers": true, "runningTitle": true,
  "fontSizePx": 17,
  "rootClass": "hp-modern pm-book al-justify dropcaps keep-indent chapters",
  "vars": {"--paper": "#fdf6e3", "--ink": "#2c1810", "--font": "'Literata', serif", ...}
}

Security: the HTML is generated here from JSON (everything escaped), CSS
variables are whitelisted, and WeasyPrint may only read files inside the book
folder and the bundled fonts folder.
"""
import html
import json
import os
import re
import sys
import warnings
from urllib.parse import unquote, urlparse

warnings.filterwarnings("ignore")

HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.join(HERE, "fonts")

PAGES = {
    "a5": ("148mm", "210mm", 148, 210),
    "a4": ("210mm", "297mm", 210, 297),
    "letter": ("8.5in", "11in", 215.9, 279.4),
    "6x9": ("6in", "9in", 152.4, 228.6),
}
MARGINS = {  # top, outer, bottom, inner (mm)
    "compact": (14, 12, 16, 14),
    "normal": (18, 16, 20, 19),
    "airy": (24, 20, 26, 24),
}
FONTS = {
    "Switzer": [("Switzer-Regular.otf", 400, "normal"), ("Switzer-Medium.otf", 500, "normal"), ("Switzer-Semibold.otf", 600, "normal"),
                ("Switzer-Bold.otf", 700, "normal"), ("Switzer-Extrabold.otf", 800, "normal"),
                ("Switzer-Italic.otf", 400, "italic"), ("Switzer-BoldItalic.otf", 700, "italic")],
    "EB Garamond": [("eb-garamond-latin-400-normal.woff2", 400, "normal"), ("eb-garamond-latin-600-normal.woff2", 600, "normal"),
                    ("eb-garamond-latin-700-normal.woff2", 700, "normal"), ("eb-garamond-latin-400-italic.woff2", 400, "italic"),
                    ("eb-garamond-latin-700-italic.woff2", 700, "italic")],
    "Lora": [("lora-latin-400-normal.woff2", 400, "normal"), ("lora-latin-600-normal.woff2", 600, "normal"),
             ("lora-latin-700-normal.woff2", 700, "normal"), ("lora-latin-400-italic.woff2", 400, "italic"),
             ("lora-latin-700-italic.woff2", 700, "italic")],
    "Literata": [("literata-latin-400-normal.woff2", 400, "normal"), ("literata-latin-600-normal.woff2", 600, "normal"),
                 ("literata-latin-700-normal.woff2", 700, "normal"), ("literata-latin-400-italic.woff2", 400, "italic"),
                 ("literata-latin-700-italic.woff2", 700, "italic")],
    "Atkinson Hyperlegible": [("atkinson-hyperlegible-latin-400-normal.woff2", 400, "normal"),
                              ("atkinson-hyperlegible-latin-700-normal.woff2", 700, "normal"),
                              ("atkinson-hyperlegible-latin-400-italic.woff2", 400, "italic"),
                              ("atkinson-hyperlegible-latin-700-italic.woff2", 700, "italic")],
    "IBM Plex Mono": [("ibm-plex-mono-latin-400-normal.woff2", 400, "normal"), ("ibm-plex-mono-latin-700-normal.woff2", 700, "normal")],
}
DEFAULT_VARS = {
    "--paper": "#ffffff", "--ink": "#111827", "--ink-soft": "#4b5563", "--accent": "#b4553d",
    "--rule": "rgba(0,0,0,0.18)", "--tint": "rgba(0,0,0,0.045)",
    "--font": "'Literata', Georgia, serif", "--head-font": "'Literata', Georgia, serif",
    "--mono": "'IBM Plex Mono', monospace", "--lh": "1.6",
    "--h1": "2.1em", "--h2": "1.55em", "--h3": "1.2em",
}
VAR_VALUE_RE = re.compile(r"^[#0-9A-Za-z .,%()'\"_\-+/]{1,220}$")
IMG_RE = re.compile(r"^[\w.\-]{1,80}$")
E = html.escape


def css_str(s):
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ") + '"'


def clean_vars(raw):
    out = dict(DEFAULT_VARS)
    for k, v in (raw or {}).items():
        v = str(v)
        if not re.match(r"^--[a-z0-9-]{1,30}$", k):
            continue
        if not VAR_VALUE_RE.match(v) or re.search(r"url\(|@import|expression|javascript", v, re.I):
            continue
        out[k] = v
    return out


def runs_html(runs):
    out = []
    for text, f in runs:
        t = E(text)
        if f & 8:
            t = f'<span class="rc">{t}</span>'
        if f & 4:
            t = f"<sup>{t}</sup>"
        if f & 2:
            t = f"<i>{t}</i>"
        if f & 1:
            t = f"<b>{t}</b>"
        out.append(t)
    return "".join(out)


def dropcap_runs(runs):
    """Wrap the first letter in <span class="dc"> (returns html)."""
    html_s = runs_html(runs)
    m = re.search(r"(<[^>]+>)*([^<\s])", html_s)
    if not m or not m.group(2).isalpha():
        return html_s
    pos = m.end(2) - 1
    # keep entities intact (escaped chars start with &)
    return html_s[:pos] + '<span class="dc">' + html_s[pos] + "</span>" + html_s[pos + 1:]


def block_html(b, idx, prev_t=None):
    t = b.get("t")
    cls_i = f" in{b['i']}" if b.get("i") else ""
    if t == "h":
        lvl = max(1, min(3, int(b.get("l", 2))))
        c = " c" if b.get("a") == "c" else ""
        return f'<h{lvl} id="h{idx}" class="h h{lvl}{c}">{E(b["x"])}</h{lvl}>'
    if t == "p":
        c = {"c": " c", "r": " r"}.get(b.get("a"), "")
        fi = " fi" if b.get("fi") else ""
        text_len = sum(len(r[0]) for r in b["r"])
        inner = dropcap_runs(b["r"]) if (prev_t == "h" and text_len >= 120 and not c) else runs_html(b["r"])
        return f'<p class="p{fi}{cls_i}{c}">{inner}</p>'
    if t == "q":
        return f'<blockquote class="q{cls_i}">{runs_html(b["r"])}</blockquote>'
    if t == "li":
        if b.get("o"):
            return f'<div class="li{cls_i}"><span class="m">{E(b.get("m") or "")}</span>{runs_html(b["r"])}</div>'
        return f'<div class="li u{cls_i}">{runs_html(b["r"])}</div>'
    if t == "v":
        c = " c" if b.get("a") == "c" else ""
        return f'<p class="v{c}">{E(b["x"])}</p>'
    if t == "pre":
        return f'<pre class="code">{E(b["x"])}</pre>'
    if t == "img":
        src = b.get("src", "")
        if not IMG_RE.match(src):
            return ""
        cap = f"<figcaption>{E(b['cap'])}</figcaption>" if b.get("cap") else ""
        return f'<figure class="fig"><img src="{E(src)}">{cap}</figure>'
    if t == "tbl":
        rows = b.get("rows") or []
        parts = ['<table class="tbl">']
        for ri, row in enumerate(rows):
            tag = "th" if (ri == 0 and b.get("hd")) else "td"
            parts.append("<tr>" + "".join(f"<{tag}>{E(str(c))}</{tag}>" for c in row) + "</tr>")
        parts.append("</table>")
        return "".join(parts)
    if t == "ti":
        return f'<p class="ti">{E(b["x"])}</p>'
    return ""


def font_faces():
    css = []
    for fam, files in FONTS.items():
        for fn, w, st in files:
            p = os.path.join(FONT_DIR, fn)
            if os.path.exists(p):
                css.append(f"@font-face{{font-family:{css_str(fam)};src:url({css_str('file://' + p)});font-weight:{w};font-style:{st};}}")
    return "\n".join(css)


def build(book, bookdir, opt):
    size = PAGES.get(opt.get("pageSize"), PAGES["a5"])
    mt, mo, mb, mi = MARGINS.get(opt.get("margins"), MARGINS["normal"])
    v = clean_vars(opt.get("vars"))
    px = float(opt.get("fontSizePx") or 17)
    k = 0.6 if size[2] <= 160 else 0.66
    fs_pt = max(8.5, min(16.0, round(px * k * 2) / 2))
    v["--fs"] = f"{fs_pt}pt"
    paper, ink, soft, accent = v["--paper"], v["--ink"], v["--ink-soft"], v["--accent"]
    root_class = " ".join(c for c in re.findall(r"[a-z0-9-]+", opt.get("rootClass", "")) if c)
    chapters = "chapters" in root_class.split()
    title, author = book.get("title", ""), book.get("author", "")
    cover_mode = opt.get("cover", "styled")
    blocks = book.get("blocks", [])

    body = []
    toc_items = []
    for i, b in enumerate(blocks):
        prev = blocks[i - 1] if i else None
        prev_h = prev is not None and prev.get("t") == "h" and prev.get("l", 3) <= 2
        body.append(block_html(b, i, "h" if prev_h else None))
        if b.get("t") == "h" and b.get("l", 3) <= 2 and len(toc_items) < 400:
            toc_items.append((i, b["l"], b["x"]))

    cover_html = ""
    cover = book.get("cover") or {}
    if cover_mode == "original" and cover.get("img") and IMG_RE.match(cover["img"]):
        cover_html = f'<section class="coverpage orig"><img src="{E(cover["img"])}"></section>'
    elif cover_mode != "none":
        a = f'<p class="cp-author">{E(author)}</p>' if author else ""
        cover_html = (f'<section class="coverpage"><div class="cp-inner"><div class="cp-rule"></div>'
                      f'<h1 class="cp-title">{E(title)}</h1>{a}</div><div class="cp-foot">7books</div></section>')

    toc_html = ""
    if opt.get("toc", True) and len(toc_items) >= 3:
        li = "".join(f'<li class="l{lv}"><a href="#h{i}">{E(tx)}</a></li>' for i, lv, tx in toc_items)
        toc_html = f'<section class="tocpage"><h2 class="toc-title">Contents</h2><ol>{li}</ol></section>'

    page_numbers = opt.get("pageNumbers", True)
    running = opt.get("runningTitle", True) and title
    pn_left = "@bottom-left { content: counter(page); }" if page_numbers else ""
    pn_right = "@bottom-right { content: counter(page); }" if page_numbers else ""
    top_c = f"@top-center {{ content: {css_str(title[:70])}; }}" if running else ""
    head_break = "page" if chapters else "auto"
    cover_h = size[1]

    css = f"""
{font_faces()}
@page {{
  size: {size[0]} {size[1]};
  margin: {mt}mm {mo}mm {mb}mm {mi}mm;
  background: {paper};
  font-family: {v['--font']};
  font-size: 7.5pt; color: {soft};
  {top_c}
}}
@page :left  {{ margin-left: {mo}mm; margin-right: {mi}mm; {pn_left} }}
@page :right {{ margin-left: {mi}mm; margin-right: {mo}mm; {pn_right} }}
@page cover {{ margin: 0; background: {paper}; @top-center {{ content: none; }} @bottom-left {{ content: none; }} @bottom-right {{ content: none; }} }}
@page front {{ @top-center {{ content: none; }} @bottom-left {{ content: none; }} @bottom-right {{ content: none; }} }}
html {{ background: {paper}; }}
body {{ margin: 0; }}
.book h1, .book h2, .book h3 {{ bookmark-level: none; }}
.book h1.h1 {{ bookmark-level: 1; bookmark-label: content(); }}
.book h2.h2 {{ bookmark-level: 2; bookmark-label: content(); }}
.book h3.h3 {{ bookmark-level: 3; bookmark-label: content(); }}
.book.chapters h1.h1 {{ break-before: {head_break}; margin-top: 0; padding-top: 22%; }}
.book.chapters h1.h1:first-child {{ break-before: auto; }}
.book img {{ max-height: 150mm; }}

.coverpage {{ page: cover; position: relative; height: {cover_h}; width: 100%; break-after: page; overflow: hidden; }}
.coverpage.orig img {{ width: 100%; height: 100%; object-fit: cover; display: block; }}
.cp-inner {{ position: absolute; left: 13%; right: 13%; top: 27%; color: {ink}; font-family: {v['--head-font']}; }}
.cp-rule {{ width: 2.4em; height: 3px; background: {accent}; margin-bottom: 1.1em; }}
.cp-title {{ font-size: 34pt; line-height: 1.02; font-weight: 700; letter-spacing: -0.03em; margin: 0; color: {ink}; }}
.cp-author {{ font-size: 13pt; margin: 1.1em 0 0; color: {soft}; font-family: {v['--font']}; }}
.cp-foot {{ position: absolute; left: 13%; bottom: 9%; font-size: 8pt; letter-spacing: 0.22em; text-transform: uppercase; color: {soft}; font-family: {v['--head-font']}; }}

.tocpage {{ page: front; break-after: page; color: {ink}; font-family: {v['--font']}; }}
.toc-title {{ font-family: {v['--head-font']}; font-size: 24pt; font-weight: 700; letter-spacing: -0.02em; margin: 0 0 1em; color: {ink}; }}
.tocpage ol {{ list-style: none; margin: 0; padding: 0; }}
.tocpage li {{ margin: 0.38em 0; font-size: 10pt; }}
.tocpage li.l2 {{ padding-left: 1.4em; font-size: 9pt; color: {soft}; }}
.tocpage a {{ color: inherit; text-decoration: none; }}
.tocpage a::after {{ content: leader('.') target-counter(attr(href), page); color: {soft}; }}
"""
    var_css = ";".join(f"{k}:{val}" for k, val in v.items())
    doc = (f'<!doctype html><html lang="{E(book.get("lang") or "en")}"><head><meta charset="utf-8"><title>{E(title)}</title>'
           f'<style>{css}</style><style>{open(os.path.join(HERE, "book.css"), encoding="utf-8").read()}</style>'
           f'<style>.book{{{var_css}}}</style></head><body>'
           f'{cover_html}{toc_html}<main class="content book {E(root_class)}">{"".join(body)}</main></body></html>')
    return doc


def make_fetcher(bookdir):
    """Only data: URIs and files inside the book folder / bundled fonts may load."""
    roots = [os.path.realpath(bookdir), os.path.realpath(FONT_DIR)]

    def check(url):
        if url.startswith("data:"):
            return
        if url.startswith("file://"):
            real = os.path.realpath(unquote(urlparse(url).path))
            if any(real == r or real.startswith(r + os.sep) for r in roots):
                return
        raise ValueError("blocked resource: " + url[:60])

    try:  # WeasyPrint >= 68
        from weasyprint import URLFetcher

        class Safe(URLFetcher):
            def fetch(self, url, headers=None):
                check(url)
                return super().fetch(url, headers)

        return Safe()
    except ImportError:  # older WeasyPrint
        from weasyprint import default_url_fetcher

        def fetch(url, *a, **kw):
            check(url)
            return default_url_fetcher(url, *a, **kw)

        return fetch


def main():
    if len(sys.argv) < 3:
        print("ERROR usage: export_pdf.py <bookdir> <out.pdf>")
        sys.exit(2)
    bookdir, out = sys.argv[1], sys.argv[2]
    try:
        from weasyprint import HTML
    except Exception as e:
        print("ERROR WEASYPRINT_MISSING " + str(e)[:200])
        sys.exit(3)
    try:
        raw = sys.stdin.read()
        opt = json.loads(raw) if raw.strip() else {}
        with open(os.path.join(bookdir, "book.json"), encoding="utf-8") as f:
            book = json.load(f)
        doc = build(book, bookdir, opt)
        base = "file://" + os.path.realpath(bookdir) + "/"
        rendered = HTML(string=doc, base_url=base, url_fetcher=make_fetcher(bookdir)).render()
        rendered.write_pdf(out)
        print("RESULT " + json.dumps({"pages": len(rendered.pages)}))
    except Exception as e:  # noqa
        print("ERROR " + str(e)[:300])
        sys.exit(1)


if __name__ == "__main__":
    main()
