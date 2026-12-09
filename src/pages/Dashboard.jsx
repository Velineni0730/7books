import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import PageShell from "../components/PageShell";
import { API_URL, api, assetUrl, friendlyNetworkError, getToken, watchConversion } from "../lib/api";

const OCR = [["eng", "English"], ["hin", "Hindi"], ["tel", "Telugu"], ["tam", "Tamil"], ["spa", "Spanish"], ["fra", "French"], ["deu", "German"]];
const STAGES = { queued: "Waiting in line", opening: "Opening PDF", reading: "Reading pages", analysing: "Finding structure", structuring: "Rebuilding the book", finishing: "Polishing", done: "Done" };
const PALETTES = [["#f2b7a4", "#b4553d"], ["#cfd9c6", "#4b7655"], ["#c9d3f2", "#4b5fa0"], ["#f5d9a8", "#a0722d"], ["#e9c3d6", "#9c3d6b"], ["#bfe0e0", "#2f7f86"]];

function Cover({ book, className = "" }) {
  const url = assetUrl(book.coverUrl);
  if (url) return <img src={url} alt={`Cover of ${book.title}`} loading="lazy" className={`h-full w-full object-cover ${className}`} />;
  let h = 0;
  for (const c of book.title) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = PALETTES[h % PALETTES.length];
  return (
    <div className={`relative flex h-full w-full flex-col justify-between p-[11%] ${className}`} style={{ background: `linear-gradient(160deg, ${a}, ${b})` }}>
      <span className="h-[3px] w-8 bg-white/80" />
      <div>
        <p className="line-clamp-4 text-[clamp(1.1rem,2.1vw,1.55rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-white drop-shadow-sm">{book.title}</p>
        {book.author && <p className="mt-2 line-clamp-1 text-xs text-white/80">{book.author}</p>}
      </div>
      <span className="absolute inset-3 rounded-sm border border-white/30" />
    </div>
  );
}

export default function Dashboard() {
  const nav = useNavigate();
  const [books, setBooks] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("recent");
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [lang, setLang] = useState("eng");
  const [up, setUp] = useState(null);
  const [drag, setDrag] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);
  const input = useRef(null);

  const refresh = useCallback(async () => {
    try { setBooks(await api("/api/books/my-books")); setError(""); }
    catch (e) { if (e.status === 401) { localStorage.removeItem("7books_token"); nav("/login"); } else setError(friendlyNetworkError(e)); }
  }, [nav]);

  useEffect(() => { if (!getToken()) nav("/login"); else refresh(); }, [nav, refresh]);
  // Follow each converting book with one long-poll request (see lib/api.js) — no list re-fetching.
  const watching = useRef(new Map());
  useEffect(() => {
    if (!books) return;
    books.filter((b) => b.status === "processing").forEach((b) => {
      if (watching.current.has(b._id)) return;
      const ctrl = new AbortController();
      watching.current.set(b._id, ctrl);
      watchConversion(
        b._id,
        (st) => setBooks((bs) => bs && bs.map((x) => (x._id === b._id ? { ...x, status: st.status, stage: st.stage, progress: st.progress, error: st.error } : x))),
        ctrl.signal,
      )
        .then(async (final) => {
          if (final?.status === "ready") {
            const full = await api(`/api/books/${b._id}`);
            setBooks((bs) => bs && bs.map((x) => (x._id === full._id ? full : x)));
          }
        })
        .catch(() => {})
        .finally(() => { if (watching.current.get(b._id) === ctrl) watching.current.delete(b._id); });
    });
  }, [books]);
  useEffect(() => () => { watching.current.forEach((c) => c.abort()); watching.current.clear(); }, []);

  const pick = (f) => {
    if (!f) return;
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") return setError("Please choose a PDF file.");
    setError(""); setFile(f); setTitle("");
  };

  function upload() {
    if (!file) return;
    const fd = new FormData();
    fd.append("pdfFile", file);
    if (title.trim()) fd.append("title", title.trim());
    fd.append("ocrLang", lang);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/api/books/upload-pdf`);
    xhr.setRequestHeader("Authorization", `Bearer ${getToken()}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && setUp({ pct: e.loaded / e.total });
    xhr.onload = () => {
      setUp(null);
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* */ }
      if (xhr.status === 202) { setFile(null); setTitle(""); refresh(); }
      else if (xhr.status === 401) nav("/login");
      else setError(data.error || "Upload failed");
    };
    xhr.onerror = () => { setUp(null); setError("Upload failed — is the backend running?"); };
    setUp({ pct: 0 }); setError("");
    xhr.send(fd);
  }

  async function remove(b) {
    try { await api(`/api/books/${b._id}`, { method: "DELETE" }); setBooks((bs) => bs.filter((x) => x._id !== b._id)); }
    catch (e) { setError(e.message); }
    setConfirmDel(null);
  }
  async function retry(b) { try { await api(`/api/books/${b._id}/reprocess`, { method: "POST", body: {} }); refresh(); } catch (e) { setError(e.message); } }

  const list = useMemo(() => {
    let l = (books || []).filter((b) => (b.title + " " + b.author).toLowerCase().includes(q.toLowerCase()));
    if (sort === "title") l = [...l].sort((a, b) => a.title.localeCompare(b.title));
    return l;
  }, [books, q, sort]);
  const resume = useMemo(() => (books || []).filter((b) => b.status === "ready" && b.progressPct > 0 && b.progressPct < 100).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0], [books]);
  const email = localStorage.getItem("7books_userEmail") || "";

  return (
    <PageShell>
      <section className="wrap pb-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div>
            <span className="eyebrow glass-chip">{email ? email.split("@")[0] : "Library"}</span>
            <h1 className="display-lg mt-6">Your library.</h1>
          </div>
          <div className="flex gap-3">
            <div className="glass rounded-full px-6 py-3.5 text-center"><p className="text-2xl font-semibold leading-none tracking-[-0.05em]">{books?.length ?? "–"}</p><p className="mt-1 text-[11px] font-semibold text-muted">books</p></div>
            <div className="glass rounded-full px-6 py-3.5 text-center"><p className="text-2xl font-semibold leading-none tracking-[-0.05em]">{books ? books.filter((b) => b.progressPct >= 100).length : "–"}</p><p className="mt-1 text-[11px] font-semibold text-muted">finished</p></div>
          </div>
        </div>

        {error && <p role="alert" className="glass mt-6 rounded-2xl px-5 py-4 text-sm font-semibold text-red-700">{error}</p>}

        {/* upload */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
          className={`glass relative mt-10 overflow-hidden rounded-[2.2rem] p-3 transition-all duration-300 md:p-4 ${drag ? "scale-[1.01] !border-[#b4553d] !bg-white/80" : ""}`}
        >
          {!file ? (
            <button onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-5 rounded-[1.7rem] border-2 border-dashed border-black/15 px-6 py-12 text-center transition-colors hover:border-black/35 md:flex-row md:gap-8 md:px-12 md:py-14 md:text-left">
              <span className="glass-chip grid h-20 w-20 shrink-0 place-items-center rounded-3xl text-4xl">📄</span>
              <span className="flex-1">
                <span className="block text-3xl font-semibold tracking-[-0.05em] md:text-[2.5rem] md:leading-none">{drag ? "Drop it here" : "Add a PDF"}</span>
                <span className="mt-3 block text-[16px] text-muted">Drag a file here, or tap to browse. Novels, papers and even scanned books (up to 150 MB).</span>
              </span>
              <span className="btn btn-ink btn-lg">Choose PDF</span>
            </button>
          ) : (
            <div className="grid gap-6 rounded-[1.7rem] bg-white/40 p-5 md:grid-cols-[1fr_auto] md:items-end md:p-8">
              <div className="space-y-4">
                <p className="flex items-center gap-3 text-[15px] font-semibold"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-white text-xl shadow-sm">📄</span><span className="min-w-0"><span className="block truncate">{file.name}</span><span className="text-xs font-normal text-muted">{(file.size / 1048576).toFixed(1)} MB</span></span></p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block"><span className="mb-1.5 block text-xs font-bold uppercase tracking-[0.14em] text-muted">Title (optional)</span><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="We’ll find it in the PDF" /></label>
                  <label className="block"><span className="mb-1.5 block text-xs font-bold uppercase tracking-[0.14em] text-muted">Language (for scanned pages)</span>
                    <select className="field" value={lang} onChange={(e) => setLang(e.target.value)}>{OCR.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
                </div>
                {up && <div className="h-2 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-[#14161b] transition-all" style={{ width: `${Math.round(up.pct * 100)}%` }} /></div>}
              </div>
              <div className="flex gap-3">
                <button onClick={() => setFile(null)} disabled={!!up} className="btn btn-glass btn-lg">Cancel</button>
                <button onClick={upload} disabled={!!up} className="btn btn-ink btn-lg">{up ? `Uploading ${Math.round(up.pct * 100)}%` : "Convert to book"}</button>
              </div>
            </div>
          )}
          <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      </section>

      {/* continue reading */}
      {resume && !q && (
        <section className="wrap py-6">
          <Link to={`/read/${resume._id}`} className="glass group grid items-center gap-6 rounded-[2.2rem] p-4 transition-transform duration-500 hover:-translate-y-1 md:grid-cols-[11rem_1fr_auto] md:gap-10 md:p-6">
            <div className="mx-auto aspect-[2/3] w-36 overflow-hidden rounded-xl shadow-[0_24px_44px_-18px_rgba(0,0,0,0.6)] md:w-full"><Cover book={resume} /></div>
            <div className="px-2 text-center md:px-0 md:text-left">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-clay">Continue reading</p>
              <h2 className="display-md mt-3 !text-[clamp(1.9rem,4vw,3.2rem)]">{resume.title}</h2>
              {resume.author && <p className="mt-2 text-muted">{resume.author}</p>}
              <div className="mt-6 flex items-center gap-4"><div className="h-2 flex-1 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-[#14161b]" style={{ width: `${resume.progressPct}%` }} /></div><span className="text-sm font-semibold tabular-nums">{resume.progressPct}%</span></div>
            </div>
            <span className="btn btn-ink btn-lg mx-auto md:mx-0">Resume →</span>
          </Link>
        </section>
      )}

      {/* grid */}
      <section className="wrap pb-10 pt-6">
        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="title-lg">All books</h2>
          <div className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search library" className="field !h-12 w-full sm:w-64" />
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className="field !h-12 !w-auto"><option value="recent">Recent</option><option value="title">Title A–Z</option></select>
          </div>
        </div>

        {books === null ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 md:gap-6">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer aspect-[2/3.5] rounded-[1.8rem]" />)}</div>
        ) : list.length === 0 ? (
          <div className="glass rounded-[2.2rem] px-6 py-20 text-center"><p className="text-5xl">📚</p><h3 className="title-lg mt-5">{books.length ? "Nothing matches that search" : "Your shelf is empty"}</h3><p className="mt-2 text-muted">{books.length ? "Try another title." : "Add your first PDF above — it only takes a moment."}</p></div>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 md:gap-6">
            {list.map((b) => {
              const busy = b.status === "processing", failed = b.status === "failed";
              const inner = (
                <>
                  <div className="relative aspect-[2/3] overflow-hidden rounded-[1.2rem] bg-black/5 shadow-[0_20px_40px_-18px_rgba(0,0,0,0.55)]">
                    <Cover book={b} className={busy ? "blur-[3px] brightness-90" : "transition-transform duration-700 group-hover:scale-105"} />
                    {busy && (
                      <div className="glass-dark absolute inset-x-3 bottom-3 rounded-2xl p-3">
                        <p className="text-[12px] font-semibold">{STAGES[b.stage] || "Working…"}</p>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-white transition-all duration-700" style={{ width: `${Math.max(5, Math.round(b.progress * 100))}%` }} /></div>
                      </div>
                    )}
                    {failed && <div className="absolute inset-0 grid place-items-center bg-black/55 p-4 text-center text-white"><div><p className="text-3xl">⚠️</p><p className="mt-2 text-sm font-semibold leading-snug">{b.error || "Conversion failed"}</p></div></div>}
                    {b.ocr?.used && !busy && <span className="glass-chip absolute left-2.5 top-2.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">OCR</span>}
                  </div>
                  <div className="px-1 pb-1 pt-4">
                    <p className="line-clamp-2 text-[15px] font-semibold leading-snug tracking-[-0.02em] md:text-base">{b.title}</p>
                    <p className="mt-1 line-clamp-1 text-[13px] text-muted">{b.author || (b.totalPages ? `${b.totalPages} pages` : "PDF")}</p>
                    {b.status === "ready" && <div className="mt-3 flex items-center gap-2.5"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-[#14161b]" style={{ width: `${b.progressPct || 0}%` }} /></div><span className="text-[11px] font-semibold tabular-nums text-muted">{b.progressPct || 0}%</span></div>}
                  </div>
                </>
              );
              return (
                <div key={b._id} className="glass group relative rounded-[1.8rem] p-2.5 transition-all duration-500 hover:-translate-y-1.5 md:p-3.5">
                  {b.status === "ready" ? <Link to={`/read/${b._id}`}>{inner}</Link> : <div>{inner}</div>}
                  <div className="absolute right-4 top-4 z-10 flex gap-1.5 opacity-100 md:opacity-0 md:transition-opacity md:group-hover:opacity-100">
                    {failed && <button onClick={() => retry(b)} className="glass-strong rounded-full px-3 py-1.5 text-xs font-bold">Retry</button>}
                    {!busy && <button onClick={() => setConfirmDel(b)} aria-label={`Delete ${b.title}`} className="glass-strong grid h-8 w-8 place-items-center rounded-full text-sm font-bold text-red-600">✕</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {confirmDel && (
        <div className="fixed inset-0 z-[90] grid place-items-center bg-black/35 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDel(null)}>
          <div className="glass-strong pop-in w-full max-w-md rounded-[2rem] p-7 text-center" role="alertdialog" aria-modal="true">
            <h3 className="title-lg">Delete this book?</h3>
            <p className="mt-3 text-[15px] leading-6 text-muted">“{confirmDel.title}” and its reading progress will be removed for good.</p>
            <div className="mt-7 grid grid-cols-2 gap-3"><button onClick={() => setConfirmDel(null)} className="btn btn-glass">Keep it</button><button onClick={() => remove(confirmDel)} className="btn !bg-red-600 !text-white">Delete</button></div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
