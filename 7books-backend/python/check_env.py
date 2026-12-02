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
"""Reports which optional tools are available (used by GET /api/health)."""
import contextlib
import io
import json, shutil, subprocess, warnings
warnings.filterwarnings("ignore")
out = {}
try:
    try:
        import pymupdf as f
    except ImportError:
        import fitz as f
    out["pymupdf"] = f.VersionBind
except Exception:
    out["pymupdf"] = False
try:
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        import weasyprint
    out["weasyprint"] = weasyprint.__version__
except BaseException:
    out["weasyprint"] = False
out["tesseract"] = bool(shutil.which("tesseract"))
langs = []
if out["tesseract"]:
    try:
        txt = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True, timeout=8)
        langs = [l.strip() for l in (txt.stdout + txt.stderr).splitlines()[1:] if l.strip() and l.strip() != "osd"]
    except Exception:
        pass
out["ocrLanguages"] = langs
print(json.dumps(out))
