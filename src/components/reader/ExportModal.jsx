import { useState } from "react";
import { API_URL, getToken } from "../../lib/api";
import { FONTS, HEADINGS } from "../../lib/presets";

function Chip({ on, children, ...p }) {
  return (
    <button {...p} aria-pressed={on} className={`rounded-2xl border px-4 py-3 text-left transition-all ${on ? "border-[#14161b] bg-white shadow-sm" : "border-black/10 hover:bg-white/60"}`}>{children}</button>
  );
}

const SIZES = [["a5", "A5", "Handy book"], ["6x9", "6 × 9 in", "Trade paperback"], ["a4", "A4", "Full page"], ["letter", "Letter", "US page"]];

export default function ExportModal({ meta, prefs, style, theme, hasOriginalCover, onClose }) {
  const [o, setO] = useState({ pageSize: "a5", margins: "normal", cover: "styled", toc: true, pageNumbers: true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (p) => setO((x) => ({ ...x, ...p }));
  const head = HEADINGS[prefs.heading];

  async function download() {
    setBusy(true); setErr("");
    try {
      const res = await fetch(`${API_URL}/api/books/${meta._id}/export-pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
        body: JSON.stringify({ ...o, fontSizePx: prefs.fontSize, rootClass: style.classes, vars: style.vars }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(meta.title || "book").replace(/[^\w\- ]+/g, "").trim() || "book"}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      onClose();
    } catch (e) {
      setErr(e.message || "Export failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] grid place-items-end bg-black/35 p-2 backdrop-blur-sm md:place-items-center md:p-6" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="glass-strong pop-in max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-[2rem] p-5 text-ink md:p-8" role="dialog" aria-modal="true" aria-label="Download as PDF">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow glass-chip">PDF export</p>
            <h2 className="display-md mt-4">Download your styled book</h2>
            <p className="mt-2 max-w-md text-[15px] leading-6 text-muted">Exactly what you see in the reader — your theme, typeface and heading style — set on real book pages.</p>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="Close" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-2xl hover:bg-black/5">×</button>
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-[13rem_1fr]">
          {/* live swatch of the chosen style */}
          <div className="mx-auto w-full max-w-[13rem]">
            <div className="relative aspect-[3/4] overflow-hidden rounded-xl p-5 shadow-[0_26px_50px_-24px_rgba(0,0,0,0.55)]" style={{ background: theme.paper, color: style.vars["--ink"] }}>
              <span className="mb-3 block h-[3px] w-8" style={{ background: theme.accent }} />
              <p className="line-clamp-4 text-[1.35rem] font-bold leading-[1.02] tracking-[-0.04em]" style={{ fontFamily: head.sans ? FONTS.switzer.stack : FONTS[prefs.font].stack }}>{meta.title}</p>
              {meta.author && <p className="mt-2 text-[10px]" style={{ color: theme.soft }}>{meta.author}</p>}
              <div className="absolute inset-x-5 bottom-5 space-y-1.5">
                {[88, 100, 72].map((w, i) => <span key={i} className="block h-1 rounded-full opacity-25" style={{ width: `${w}%`, background: style.vars["--ink"] }} />)}
              </div>
            </div>
            <p className="mt-3 text-center text-xs text-muted">{theme.name} · {FONTS[prefs.font].name} · {head.name}</p>
          </div>

          <div className="space-y-5">
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-muted">Page size</p>
              <div className="grid grid-cols-2 gap-2">{SIZES.map(([v, n, d]) => <Chip key={v} on={o.pageSize === v} onClick={() => set({ pageSize: v })}><b className="block text-[14.5px]">{n}</b><span className="text-xs text-muted">{d}</span></Chip>)}</div>
            </div>
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-muted">Margins</p>
              <div className="grid grid-cols-3 gap-2">{[["compact", "Compact"], ["normal", "Normal"], ["airy", "Airy"]].map(([v, n]) => <Chip key={v} on={o.margins === v} onClick={() => set({ margins: v })}><b className="text-[14px]">{n}</b></Chip>)}</div>
            </div>
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-muted">Cover</p>
              <div className="grid grid-cols-3 gap-2">
                <Chip on={o.cover === "styled"} onClick={() => set({ cover: "styled" })}><b className="text-[14px]">Styled</b></Chip>
                <Chip on={o.cover === "original"} disabled={!hasOriginalCover} onClick={() => set({ cover: "original" })} style={{ opacity: hasOriginalCover ? 1 : 0.4 }}><b className="text-[14px]">Original</b></Chip>
                <Chip on={o.cover === "none"} onClick={() => set({ cover: "none" })}><b className="text-[14px]">None</b></Chip>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Chip on={o.toc} onClick={() => set({ toc: !o.toc })}><b className="text-[14px]">{o.toc ? "✓ " : ""}Contents page</b></Chip>
              <Chip on={o.pageNumbers} onClick={() => set({ pageNumbers: !o.pageNumbers })}><b className="text-[14px]">{o.pageNumbers ? "✓ " : ""}Page numbers</b></Chip>
            </div>
          </div>
        </div>

        {err && <p role="alert" className="mt-5 rounded-2xl bg-red-50/90 px-4 py-3 text-sm font-medium text-red-700">{err}</p>}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted">{busy ? "Typesetting your book… long books can take a minute." : "Text stays selectable, with bookmarks for every chapter."}</p>
          <button onClick={download} disabled={busy} className="btn btn-ink btn-lg sm:min-w-[14rem]">
            {busy ? (<><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />Preparing…</>) : "Download PDF"}
          </button>
        </div>
      </div>
    </div>
  );
}
