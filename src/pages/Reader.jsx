import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { API_URL, api, getToken, watchConversion } from "../lib/api";
import { tidyWord } from "../lib/dictionary";
import { DEFAULT_PREFS, buildBookStyle, resolveTheme } from "../lib/presets";
import BookContent, { CoverCard } from "../components/reader/BookContent";
import DictionaryPopover from "../components/reader/DictionaryPopover";
import SettingsPanel from "../components/reader/SettingsPanel";
import TocPanel from "../components/reader/TocPanel";
import ExportModal from "../components/reader/ExportModal";

const ICON = {
  back: "M15 18l-6-6 6-6",
  list: "M4 6h16M4 12h10M4 18h14",
  aa: "M3 19L9 5l6 14M5.2 14h7.6M16 19l3.3-8 2.7 8M17 16h4.6",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  down: "M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14",
  focus: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  prev: "M15 18l-6-6 6-6",
  next: "M9 6l6 6-6 6",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3",
  trash: "M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  join: "M12 4v6m0 0l-3-3m3 3l3-3M12 20v-6m0 0l-3 3m3-3l3 3",
};
const Ico = ({ n, className = "h-[19px] w-[19px]" }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={ICON[n]} /></svg>
);

const STAGES = { queued: "Waiting in line", opening: "Opening the PDF", reading: "Reading every page", analysing: "Finding headings & margins", structuring: "Rebuilding paragraphs, lists & tables", finishing: "Polishing your book", done: "Done" };
const textOf = (b) => (b.r ? b.r.map((r) => r[0]).join("") : b.x || "");

function convertBlock(b, kind) {
  if (b.t === "img" || b.t === "tbl") return b;
  const text = textOf(b).replace(/\s+/g, " ").trim();
  if (kind === "h1" || kind === "h2" || kind === "h3") return { t: "h", l: Number(kind[1]), x: text, pg: b.pg };
  const runs = b.r || [[b.t === "pre" || b.t === "v" ? b.x : text, 0]];
  if (kind === "p") return { t: "p", r: runs, pg: b.pg };
  if (kind === "q") return { t: "q", r: runs, pg: b.pg };
  return b;
}

export default function Reader() {
  const { id } = useParams();
  const nav = useNavigate();

  const [meta, setMeta] = useState(null);
  const [doc, setDoc] = useState(null);
  const [blocks, setBlocks] = useState([]);
  const [phase, setPhase] = useState({ name: "loading" });
  const [prefs, setPrefsState] = useState(DEFAULT_PREFS);
  const [prefsReady, setPrefsReady] = useState(false);
  const [panel, setPanel] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [focus, setFocus] = useState(false);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState(null);
  const [bar, setBar] = useState(null);
  const [saveState, setSaveState] = useState("saved");
  const [editVersion, setEditVersion] = useState(0);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [cols, setCols] = useState(1);
  const [spreadIdx, setSpreadIdx] = useState(0);
  const [noTrans, setNoTrans] = useState(true);
  const [turn, setTurn] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const [scrollPct, setScrollPct] = useState(0);
  const [curBlock, setCurBlock] = useState(0);

  const stageRef = useRef(null);
  const stripRef = useRef(null);
  const rootRef = useRef(null);
  const scrollRef = useRef(null);
  const blockCol = useRef([]);
  const anchorBlock = useRef(null);
  const history = useRef([]);
  const lastPointer = useRef("mouse");
  const wheelLock = useRef(0);
  const touch = useRef(null);

  const prefsSynced = useRef("");
  const progressSync = useRef({ at: 0, sent: "" });
  const latest = useRef({ prefs: null, block: 0, pct: 0 });
  const set = useCallback((patch) => setPrefsState((p) => ({ ...p, ...patch })), []);

  // one place that talks to the server about reading state; only sends what actually changed
  const flushToServer = useCallback((keepalive) => {
    if (!meta?.owner || !getToken()) return;
    const body = {};
    const { prefs: pf, block, pct: p } = latest.current;
    const key = `${block}:${p}`;
    if (phase.name === "ready" && key !== progressSync.current.sent) { body.lastBlock = block; body.progressPct = p; progressSync.current = { at: Date.now(), sent: key }; }
    if (pf && JSON.stringify(pf) !== prefsSynced.current) { body.preferences = pf; prefsSynced.current = JSON.stringify(pf); }
    if (!Object.keys(body).length) return;
    fetch(`${API_URL}/api/books/${id}`, {
      method: "PATCH", keepalive,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify(body),
    }).catch(() => {});
  }, [id, meta?.owner, phase.name]);
  // ───────────── load ─────────────
  useEffect(() => {
    const ctrl = new AbortController();
    let dead = false;
    const fail = (message) => !dead && setPhase({ name: "error", message });
    const waitForReady = async () => {
      try {
        const final = await watchConversion(id, (st) => !dead && setPhase({ name: "processing", progress: st.progress, stage: st.stage }), ctrl.signal);
        if (dead || !final) return;
        if (final.status === "failed") return fail(final.error || "Conversion failed");
        await fetchContent();
      } catch (e) { fail(e.message); }
    };
    const fetchContent = async () => {
      const d = await api(`/api/books/${id}/content`);
      if (dead) return;
      if (d?.status === "processing") return waitForReady();
      setDoc(d); setBlocks(d.blocks || []); setPhase({ name: "ready" });
    };
    (async () => {
      try {
        const m = await api(`/api/books/${id}`);
        if (dead) return;
        setMeta(m);
        if (m.status === "processing") { setPhase({ name: "processing", progress: m.progress, stage: m.stage }); waitForReady(); }
        else if (m.status === "failed") fail(m.error || "Conversion failed");
        else await fetchContent();
      } catch (e) {
        if (dead) return;
        if (e.status === 401) nav("/login");
        else fail(e.status === 404 ? "We couldn’t find that book." : e.message);
      }
    })();
    return () => { dead = true; ctrl.abort(); };
  }, [id, nav]);

  useEffect(() => { if (meta?.title) document.title = `${meta.title} — 7books`; return () => { document.title = "7books"; }; }, [meta?.title]);

  // preferences: defaults ← last used ← book ← this device
  useEffect(() => {
    if (!meta) return;
    let global = {}, local = {};
    try { global = JSON.parse(localStorage.getItem("7books_prefs_default") || "{}"); } catch { /* */ }
    try { local = JSON.parse(localStorage.getItem(`7books_prefs_${id}`) || "{}"); } catch { /* */ }
    const merged = { ...DEFAULT_PREFS, ...global, dictLang: meta.language || "en", ...(meta.preferences || {}), ...local };
    prefsSynced.current = JSON.stringify(merged); // don't re-send what we just loaded
    setPrefsState(merged);
    setPrefsReady(true);
  }, [meta?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!prefsReady) return;
    localStorage.setItem(`7books_prefs_${id}`, JSON.stringify(prefs));
    const { dictLang, chapterBreaks, ...g } = prefs; // eslint-disable-line no-unused-vars
    localStorage.setItem("7books_prefs_default", JSON.stringify(g));
    latest.current.prefs = prefs;
    if (!meta?.owner || JSON.stringify(prefs) === prefsSynced.current) return;
    const t = setTimeout(() => flushToServer(false), 8000); // settings sync is not urgent
    return () => clearTimeout(t);
  }, [prefs, prefsReady, id, meta?.owner]); // eslint-disable-line react-hooks/exhaustive-deps

  // ───────────── theme + geometry ─────────────
  const theme = useMemo(() => resolveTheme(prefs.theme, doc?.cover?.colors), [prefs.theme, doc]);
  const style = useMemo(() => buildBookStyle(prefs, theme, doc?.style), [prefs, theme, doc]);
  const bookVars = useMemo(() => ({ ...style.vars, "--fs": `${prefs.fontSize}px` }), [style, prefs.fontSize]);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [phase.name]);

  const isScroll = prefs.layout === "scroll";
  const geo = useMemo(() => {
    const { w, h } = box;
    const spread = !isScroll && w >= 860 && (prefs.layout === "spread" || (prefs.layout === "auto" && w >= 1000));
    const mobile = w < 640;
    const padX = mobile ? 24 : { narrow: 30, normal: 46, wide: 68 }[prefs.margin] || 46;
    const padT = mobile ? 26 : 44, padB = mobile ? 40 : 58;
    const pages = spread ? 2 : 1;
    const availH = h - (focus ? 56 : 176);
    const pageH = Math.floor(Math.max(380, Math.min(availH, 1000)));
    const pageW = Math.floor(Math.max(280, Math.min((w - (mobile ? 12 : 56)) / pages, Math.max(340, pageH * 0.8), 740)));
    const T = Math.max(160, pageW - 2 * padX);
    const gap = pageW - T;
    return { spread, mobile, padX, padT, padB, pages, pageH, pageW, T, gap, H: Math.max(200, pageH - padT - padB), viewW: pages * T + (pages - 1) * gap };
  }, [box, isScroll, prefs.layout, prefs.margin, focus]);

  const lead = geo.spread ? 1 : 0;

  // ───────────── pagination (CSS columns) ─────────────
  const layoutKey = JSON.stringify([style.classes, style.vars, prefs.fontSize, geo.T, geo.H, geo.pages, geo.gap, isScroll, blocks.length]);
  useLayoutEffect(() => {
    const el = stripRef.current;
    if (isScroll || !el || phase.name !== "ready" || !geo.T || !box.w) return;
    let raf = 0;
    const measure = () => {
      const P = geo.pageW;
      const n = Math.max(1, Math.round((el.scrollWidth + geo.gap) / P));
      const x0 = el.getBoundingClientRect().left;
      const map = new Array(blocks.length).fill(null);
      el.querySelectorAll("[data-i]").forEach((node) => {
        const r = node.getClientRects()[0];
        if (r) map[+node.dataset.i] = Math.max(0, Math.floor((r.left - x0 + 2) / P));
      });
      let last = lead;
      for (let i = 0; i < map.length; i++) { if (map[i] == null) map[i] = last; else last = map[i]; }
      blockCol.current = map;
      setCols(n);
      const target = anchorBlock.current;
      if (target != null && map[target] != null) {
        setNoTrans(true);
        setSpreadIdx(Math.min(Math.floor(map[target] / geo.pages), Math.ceil(n / geo.pages) - 1));
        requestAnimationFrame(() => requestAnimationFrame(() => setNoTrans(false)));
      }
    };
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
    measure();
    document.fonts?.ready.then(later);
    el.addEventListener("load", later, true);
    return () => { cancelAnimationFrame(raf); el.removeEventListener("load", later, true); };
  }, [layoutKey, phase.name, box.w > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // restore reading position once the book is ready
  useEffect(() => {
    if (phase.name !== "ready" || !meta) return;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(`7books_progress_${id}`) || "null"); } catch { /* */ }
    const b = saved?.block ?? meta.lastBlock ?? 0;
    anchorBlock.current = b > 0 ? Math.min(b, Math.max(0, blocks.length - 1)) : null;
    setCurBlock(b);
  }, [phase.name, meta?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase.name === "ready") {
      const t = setTimeout(() => setNoTrans(false), 700);
      return () => clearTimeout(t);
    }
  }, [phase.name]);

  const totalSpreads = Math.max(1, Math.ceil(cols / geo.pages));
  const firstBlockAt = useCallback((s) => {
    const map = blockCol.current, c0 = s * geo.pages;
    for (let i = 0; i < map.length; i++) if (map[i] >= c0) return i;
    return Math.max(0, map.length - 1);
  }, [geo.pages]);

  useEffect(() => {
    if (isScroll || phase.name !== "ready") return;
    const b = firstBlockAt(spreadIdx);
    anchorBlock.current = b;
    setCurBlock(b);
  }, [spreadIdx, cols, isScroll, phase.name, firstBlockAt]);

  const goSpread = useCallback((s, dir) => {
    const n = Math.max(0, Math.min(totalSpreads - 1, s));
    if (n === spreadIdx) return;
    window.getSelection()?.removeAllRanges();
    setAnchor(null);
    setTurn({ dir: dir ?? (n > spreadIdx ? 1 : -1), k: Date.now() });
    setSpreadIdx(n);
  }, [spreadIdx, totalSpreads]);
  useEffect(() => { if (!turn) return; const t = setTimeout(() => setTurn(null), 800); return () => clearTimeout(t); }, [turn]);

  const next = useCallback(() => {
    if (isScroll) scrollRef.current?.scrollBy({ top: scrollRef.current.clientHeight * 0.85, behavior: "smooth" });
    else goSpread(spreadIdx + 1, 1);
  }, [isScroll, goSpread, spreadIdx]);
  const prev = useCallback(() => {
    if (isScroll) scrollRef.current?.scrollBy({ top: -scrollRef.current.clientHeight * 0.85, behavior: "smooth" });
    else goSpread(spreadIdx - 1, -1);
  }, [isScroll, goSpread, spreadIdx]);

  const goToBlock = useCallback((i) => {
    if (isScroll) {
      scrollRef.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      const col = blockCol.current[i];
      if (col != null) goSpread(Math.floor(col / geo.pages));
    }
    anchorBlock.current = i;
    setCurBlock(i);
  }, [isScroll, geo.pages, goSpread]);

  // scroll mode progress + position
  const onScroll = useCallback(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    setScrollPct(sc.scrollHeight - sc.clientHeight > 0 ? sc.scrollTop / (sc.scrollHeight - sc.clientHeight) : 0);
    const top = sc.getBoundingClientRect().top + 20;
    const nodes = sc.querySelectorAll("[data-i]");
    for (const n of nodes) { if (n.getBoundingClientRect().bottom > top) { const i = +n.dataset.i; anchorBlock.current = i; setCurBlock(i); break; } }
  }, []);
  useEffect(() => {
    if (!isScroll || phase.name !== "ready") return;
    const b = anchorBlock.current;
    if (b) requestAnimationFrame(() => scrollRef.current?.querySelector(`[data-i="${b}"]`)?.scrollIntoView({ block: "start" }));
  }, [isScroll, phase.name]);

  const pct = isScroll ? scrollPct : totalSpreads > 1 ? spreadIdx / (totalSpreads - 1) : 0;

  // persist progress: localStorage right away (free); the server at most once a minute + when you leave
  useEffect(() => {
    if (phase.name !== "ready" || !meta) return;
    const p = Math.round(pct * 100);
    latest.current.block = curBlock; latest.current.pct = p;
    const t = setTimeout(() => localStorage.setItem(`7books_progress_${id}`, JSON.stringify({ block: curBlock, pct: p })), 500);
    const t2 = setTimeout(() => { if (Date.now() - progressSync.current.at > 60000) flushToServer(false); }, 3000);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [curBlock, pct, phase.name, id, meta]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") flushToServer(true); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", onHide); flushToServer(true); };
  }, [flushToServer]);

  // ───────────── dictionary (select a word) ─────────────
  useEffect(() => {
    if (editing || phase.name !== "ready") return;
    let t;
    const handle = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount) { setAnchor(null); return; }
        const range = sel.getRangeAt(0);
        const root = rootRef.current;
        if (!root || !root.contains(range.commonAncestorContainer)) return;
        const text = tidyWord(sel.toString());
        if (!text || text.length > 40 || text.split(" ").length > 3 || /^[\d\s.,]+$/.test(text)) { setAnchor(null); return; }
        const rects = range.getClientRects();
        const first = rects[0] || range.getBoundingClientRect();
        const last = rects[rects.length - 1] || first;
        setAnchor({ word: text, rect: { left: last.left, width: last.width, top: first.top, bottom: last.bottom } });
      }, 260);
    };
    document.addEventListener("selectionchange", handle);
    return () => { clearTimeout(t); document.removeEventListener("selectionchange", handle); };
  }, [editing, phase.name]);

  // ───────────── editing structure ─────────────
  const applyEdit = useCallback((fn) => {
    setBlocks((cur) => {
      history.current.push(cur);
      if (history.current.length > 40) history.current.shift();
      return fn(cur);
    });
    setEditVersion((v) => v + 1);
  }, []);
  const undo = useCallback(() => {
    const prevBlocks = history.current.pop();
    if (prevBlocks) { setBlocks(prevBlocks); setEditVersion((v) => v + 1); setSelected(null); }
  }, []);
  useEffect(() => {
    if (!editVersion || !meta?.owner) return;
    setSaveState("dirty");
    const t = setTimeout(async () => {
      setSaveState("saving");
      try { await api(`/api/books/${id}/content`, { method: "PUT", body: { blocks } }); setSaveState("saved"); }
      catch { setSaveState("error"); }
    }, 1200);
    return () => clearTimeout(t);
  }, [editVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const placeBar = useCallback(() => {
    if (selected == null || !rootRef.current) return setBar(null);
    const el = rootRef.current.querySelector(`[data-i="${selected}"]`);
    const rects = el ? [...el.getClientRects()] : [];
    const r = rects.find((x) => x.right > 0 && x.left < window.innerWidth && x.bottom > 0) || rects[0];
    setBar(r ? { left: r.left, top: r.top, bottom: r.bottom } : null);
  }, [selected]);
  useEffect(() => { const id2 = requestAnimationFrame(placeBar); return () => cancelAnimationFrame(id2); }, [placeBar, blocks, spreadIdx, layoutKey, cols]);

  const onContentClick = (e) => {
    if (!editing) return;
    const el = e.target.closest("[data-i]");
    setSelected(el ? Number(el.dataset.i) : null);
  };
  const setKind = (kind) => applyEdit((cur) => cur.map((b, i) => (i === selected ? convertBlock(b, kind) : b)));
  const removeBlock = () => { applyEdit((cur) => cur.filter((_, i) => i !== selected)); setSelected(null); };
  const joinUp = () => {
    applyEdit((cur) => {
      const a = cur[selected - 1], b = cur[selected];
      if (!a || !b || !a.r || !b.r) return cur;
      const merged = { ...a, r: [...a.r, [" ", 0], ...b.r] };
      return [...cur.slice(0, selected - 1), merged, ...cur.slice(selected + 1)];
    });
    setSelected((s) => s - 1);
  };

  // ───────────── input: keyboard / wheel / touch ─────────────
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.matches("input,textarea,select")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && editing) { e.preventDefault(); undo(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || (e.key === " " && !e.shiftKey)) { if (!isScroll || e.key !== " ") { e.preventDefault(); next(); } }
      else if (e.key === "ArrowLeft" || e.key === "PageUp" || (e.key === " " && e.shiftKey)) { e.preventDefault(); prev(); }
      else if (e.key === "Home" && !isScroll) goSpread(0);
      else if (e.key === "End" && !isScroll) goSpread(totalSpreads - 1);
      else if (e.key === "t") setPanel((p) => (p === "toc" ? null : "toc"));
      else if (e.key === "s") setPanel((p) => (p === "settings" ? null : "settings"));
      else if (e.key === "f") setFocus((f) => !f);
      else if (e.key === "Escape") { setPanel(null); setSelected(null); setFocus(false); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [next, prev, goSpread, totalSpreads, isScroll, editing, undo]);

  const onWheel = (e) => {
    if (isScroll || editing || Math.abs(e.deltaY) < 24 || Date.now() < wheelLock.current) return;
    wheelLock.current = Date.now() + 650;
    e.deltaY > 0 ? next() : prev();
  };
  const onTouchStart = (e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; };
  const onTouchEnd = (e) => {
    const s = touch.current; touch.current = null;
    if (!s || isScroll || editing) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (Math.abs(dx) > 55 && Math.abs(dy) < 80) (dx < 0 ? next : prev)();
  };
  const onStageClick = (e) => {
    if (e.target.closest("button,a,input,[data-dict-popover]")) return;
    if (panel) { setPanel(null); return; }
    if (editing || phase.name !== "ready") return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const x = e.clientX / window.innerWidth;
    const touchy = lastPointer.current !== "mouse";
    if (isScroll) { if (touchy) setFocus((f) => !f); return; }
    if (touchy) { if (x < 0.27) prev(); else if (x > 0.73) next(); else setFocus((f) => !f); }
    else if (x < 0.1) prev(); else if (x > 0.9) next();
  };

  // ───────────── derived UI bits ─────────────
  const toc = useMemo(() => blocks.map((b, i) => (b.t === "h" ? { i, l: b.l, x: b.x } : null)).filter(Boolean), [blocks]);
  const currentHeading = useMemo(() => { let c = null; for (const h of toc) { if (h.i <= curBlock) c = h.i; else break; } return c; }, [toc, curBlock]);
  const leftCol = spreadIdx * geo.pages;
  const startNo = leftCol - lead;
  const totalPages = Math.max(1, cols - 1 - lead);
  const pageLabel = isScroll ? `${Math.round(pct * 100)}%` : spreadIdx === 0 ? "Cover" : `${Math.max(1, startNo)}${geo.spread && startNo + 1 <= totalPages ? `–${startNo + 1}` : ""} / ${totalPages}`;
  const minsLeft = meta?.wordCount ? Math.max(0, Math.round((meta.wordCount * (1 - pct)) / 230)) : null;
  const dictLang = prefs.dictLang || meta?.language || "en";
  const homeLink = meta?.isDefault ? "/samples" : "/dashboard";
  const dust = useMemo(() => Array.from({ length: 14 }, (_, i) => ({ left: (i * 73) % 100, d: 14 + ((i * 5) % 12), delay: -((i * 3.1) % 14), s: 2 + (i % 3) })), []);
  const hasOriginalCover = Boolean(doc?.cover?.img);

  // ───────────── render ─────────────
  const chrome = focus ? "pointer-events-none -translate-y-3 opacity-0" : "opacity-100";
  const chromeB = focus ? "pointer-events-none translate-y-3 opacity-0" : "opacity-100";
  const dk = theme.dark;
  const chromeBg = dk ? "glass-dark" : "glass";
  const btn = `${dk ? "bg-white/10 text-white border border-white/10 hover:bg-white/20" : "glass-chip text-ink"} grid h-11 w-11 shrink-0 place-items-center rounded-full transition-transform hover:scale-105 active:scale-95`;
  const sub = dk ? "text-white/60" : "text-muted";
  const offset = spreadIdx * geo.pages * geo.pageW;

  return (
    <div className={`fixed inset-0 overflow-hidden font-switzer ${editing ? "editing" : ""}`} style={{ background: theme.outer[1] }}>
      <div
        ref={stageRef}
        className={`stage ${theme.dark ? "is-dark" : ""}`}
        style={{ background: `radial-gradient(120% 100% at 50% 30%, ${theme.outer[0]}, ${theme.outer[1]})` }}
        onPointerDown={(e) => { lastPointer.current = e.pointerType || "mouse"; }}
        onClick={onStageClick}
        onWheel={onWheel}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div className="stage-lamp" />
        {!theme.dark && dust.map((m, i) => <span key={i} className="mote" style={{ left: `${m.left}%`, bottom: -10, width: m.s, height: m.s, animationDuration: `${m.d}s`, animationDelay: `${m.delay}s` }} />)}

        {phase.name === "ready" && !isScroll && prefsReady && (
          <div className="absolute inset-0 grid place-items-center" style={{ paddingTop: focus ? 0 : 6 }}>
            <div className={`book3d ${turn ? (turn.dir > 0 ? "turn-next" : "turn-prev") : ""}`} style={{ width: geo.pages * geo.pageW, height: geo.pageH, ...bookVars }}>
              {geo.spread ? (
                <>
                  <div className={`paper l ${theme.dark ? "dark" : ""}`} style={{ width: geo.pageW }}>
                    <span className="folio" style={{ left: geo.padX }}>{leftCol - lead >= 1 ? leftCol - lead : ""}</span>
                  </div>
                  <div className={`paper r ${theme.dark ? "dark" : ""}`} style={{ width: geo.pageW }}>
                    <span className="folio" style={{ right: geo.padX }}>{leftCol + 1 - lead >= 1 && leftCol + 1 < cols ? leftCol + 1 - lead : ""}</span>
                  </div>
                </>
              ) : (
                <div className={`paper solo ${theme.dark ? "dark" : ""}`}>
                  <span className="folio" style={{ left: 0, right: 0, textAlign: "center" }}>{leftCol >= 1 ? leftCol : ""}</span>
                </div>
              )}
              <div className="edges l" style={{ width: Math.round(2 + pct * 9) }} />
              <div className="edges r" style={{ width: Math.round(2 + (1 - pct) * 9) }} />

              <div className="viewport" ref={rootRef} style={{ left: geo.padX, top: geo.padT, width: geo.viewW, height: geo.H }} onClick={onContentClick}>
                <div
                  ref={stripRef}
                  className={`strip book ${style.classes} ${noTrans ? "notrans" : ""}`}
                  style={{ width: geo.viewW, height: geo.H, columnWidth: geo.T, columnGap: geo.gap, transform: `translate3d(${-offset}px,0,0)`, "--page-h": `${geo.H}px` }}
                >
                  {geo.spread && <section className="blank-leaf" style={{ height: geo.H }} />}
                  <div style={{ height: geo.H, breakAfter: "column" }} className="cover-leaf" data-cover>
                    <CoverCard cover={doc.cover} title={meta.title} author={meta.author} assetBase={meta.assetBase} />
                  </div>
                  <BookContent blocks={blocks} assetBase={meta.assetBase} chapters={style.chapters} selected={editing ? selected : null} />
                </div>
              </div>
              {turn && <div key={turn.k} className={`sweep ${turn.dir < 0 ? "prev" : ""}`} />}

              {box.w > geo.pages * geo.pageW + 190 && (
                <>
                  <button onClick={prev} disabled={spreadIdx === 0} aria-label="Previous page" className="glass-dark absolute -left-[4.2rem] top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 disabled:hidden md:grid" style={{ opacity: undefined }}><Ico n="prev" /></button>
                  <button onClick={next} disabled={spreadIdx >= totalSpreads - 1} aria-label="Next page" className="glass-dark absolute -right-[4.2rem] top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full opacity-60 transition-opacity hover:opacity-100 focus-visible:opacity-100 disabled:hidden md:grid"><Ico n="next" /></button>
                </>
              )}
            </div>
          </div>
        )}

        {phase.name === "ready" && isScroll && prefsReady && (
          <div ref={scrollRef} className="scrollview absolute inset-0 overflow-y-auto px-2 md:px-6" style={{ paddingTop: focus ? 16 : 92, paddingBottom: focus ? 16 : 104 }} onScroll={onScroll}>
            <div className="scrollsheet mx-auto max-w-[46rem]" style={bookVars} ref={rootRef} onClick={onContentClick}>
              <div className={`book ${style.classes}`}>
                {!(blocks[0]?.t === "h" && blocks[0].x.toLowerCase().replace(/\W+/g, "") === (meta.title || "").toLowerCase().replace(/\W+/g, "")) && (
                <header className="mb-12 text-center">
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em]" style={{ color: "var(--ink-soft)" }}>{meta.author || "7books"}</p>
                  <h1 className="mt-3 text-[2.4em] font-bold leading-[1.02] tracking-[-0.045em]" style={{ fontFamily: "var(--head-font)" }}>{meta.title}</h1>
                  <div className="mx-auto mt-6 h-[3px] w-10" style={{ background: "var(--accent)" }} />
                </header>
                )}
                <BookContent blocks={blocks} assetBase={meta.assetBase} chapters={false} selected={editing ? selected : null} />
              </div>
            </div>
          </div>
        )}

        {phase.name !== "ready" && (
          <div className="absolute inset-0 grid place-items-center px-5">
            <div className="glass-strong pop-in w-full max-w-md rounded-[2rem] p-8 text-center text-ink">
              {phase.name === "error" ? (
                <>
                  <p className="text-5xl">📕</p>
                  <h1 className="mt-4 text-3xl font-semibold tracking-[-0.045em]">This book couldn’t open</h1>
                  <p className="mt-3 text-[15px] leading-6 text-muted">{phase.message}</p>
                  <Link to={homeLink} className="btn btn-ink mt-6">Back to library</Link>
                </>
              ) : (
                <>
                  <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl bg-white/70 text-3xl shadow-sm"><span className="floaty">📖</span></div>
                  <h1 className="text-3xl font-semibold tracking-[-0.045em]">{phase.name === "processing" ? "Rebuilding your book" : "Opening your book"}</h1>
                  <p className="mt-2 text-sm text-muted">{phase.name === "processing" ? STAGES[phase.stage] || "Working…" : "One moment…"}</p>
                  <div className="mt-6 h-2 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-[#14161b] transition-all duration-700" style={{ width: `${Math.max(6, Math.round((phase.progress || 0.04) * 100))}%` }} /></div>
                </>
              )}
            </div>
          </div>
        )}
        <div className="stage-vignette" />
      </div>

      {/* top bar */}
      <header className={`absolute inset-x-0 top-0 z-30 px-3 pt-3 transition-all duration-500 md:px-5 md:pt-4 ${chrome}`}>
        <div className={`${chromeBg} mx-auto flex h-[3.6rem] max-w-5xl items-center gap-2 rounded-full pl-2 pr-2 md:h-16 md:gap-3 md:pr-3 ${dk ? "text-white" : ""}`}>
          <Link to={homeLink} aria-label="Back to library" className={btn}><Ico n="back" /></Link>
          <div className="min-w-0 flex-1 px-1">
            <p className="truncate text-[15px] font-semibold leading-tight tracking-[-0.025em] md:text-[17px]">{meta?.title || "Loading…"}</p>
            <p className={`truncate text-[11.5px] leading-tight ${sub}`}>
              {editing ? (saveState === "saving" ? "Saving…" : saveState === "dirty" ? "Unsaved changes" : saveState === "error" ? "Couldn’t save — retry by editing again" : "Fix structure · saved") : (meta?.author || (toc.find((h) => h.i === currentHeading)?.x ?? ""))}
            </p>
          </div>
          <button onClick={() => setPanel((p) => (p === "toc" ? null : "toc"))} className={btn} aria-label="Contents" title="Contents (T)"><Ico n="list" /></button>
          <button onClick={() => setPanel((p) => (p === "settings" ? null : "settings"))} className={`${btn} ${panel === "settings" ? "!bg-[#14161b] !text-white" : ""}`} aria-label="Customize" title="Customize (S)"><Ico n="aa" /></button>
          {meta?.owner && <button onClick={() => { setEditing((v) => !v); setSelected(null); setAnchor(null); }} className={`${btn} hidden sm:grid ${editing ? "!bg-[#b4553d] !text-white" : ""}`} aria-label="Fix structure" title="Fix structure (headings, paragraphs)"><Ico n="edit" /></button>}
          <button onClick={() => setExporting(true)} className={`${btn} hidden sm:grid`} aria-label="Download PDF" title="Download styled PDF"><Ico n="down" /></button>
          <button onClick={() => setFocus(true)} className={`${btn} hidden md:grid`} aria-label="Focus mode" title="Focus (F)"><Ico n="focus" /></button>
          <button onClick={() => setExporting(true)} className="btn btn-ink btn-sm !h-11 sm:hidden" aria-label="Download PDF">PDF</button>
        </div>
        {meta?.warnings?.length > 0 && phase.name === "ready" && !editing && (
          <p className="glass-chip mx-auto mt-2 max-w-xl rounded-full px-4 py-2 text-center text-xs font-medium text-ink-soft">{meta.warnings[0]}</p>
        )}
      </header>

      {/* bottom bar */}
      {phase.name === "ready" && (
        <footer className={`absolute inset-x-0 bottom-0 z-30 px-3 pb-3 transition-all duration-500 md:px-5 md:pb-5 ${chromeB}`} style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <div className={`${chromeBg} mx-auto flex max-w-3xl items-center gap-2 rounded-full p-2 md:gap-4 ${dk ? "text-white" : ""}`}>
            <button onClick={prev} className={btn} aria-label="Previous"><Ico n="prev" /></button>
            <div className="min-w-0 flex-1">
              <input
                type="range" min={0} max={isScroll ? 1000 : Math.max(0, totalSpreads - 1)} step={1}
                value={isScroll ? Math.round(scrollPct * 1000) : spreadIdx}
                onChange={(e) => { const v = Number(e.target.value); if (isScroll) { const sc = scrollRef.current; sc.scrollTop = (v / 1000) * (sc.scrollHeight - sc.clientHeight); } else goSpread(v); }}
                aria-label="Reading progress"
                className={`h-1.5 w-full cursor-pointer appearance-none rounded-full ${dk ? "bg-white/20 accent-white" : "bg-black/10 accent-[#14161b]"}`}
              />
              <div className={`mt-1.5 flex items-center justify-between px-0.5 text-[11.5px] font-semibold tabular-nums ${dk ? "text-white/80" : "text-ink-soft"}`}>
                <span>{pageLabel}</span>
                <span className={sub}>{Math.round(pct * 100)}%{minsLeft != null && minsLeft > 0 ? ` · ~${minsLeft >= 60 ? `${Math.floor(minsLeft / 60)}h ${minsLeft % 60}m` : `${minsLeft} min`} left` : ""}</span>
              </div>
            </div>
            <button onClick={next} className={btn} aria-label="Next"><Ico n="next" /></button>
          </div>
        </footer>
      )}

      {focus && (
        <button onClick={() => setFocus(false)} className={`${dk ? "glass-dark" : "glass-chip"} absolute right-3 top-3 z-30 grid h-10 w-10 place-items-center rounded-full opacity-50 hover:opacity-100`} aria-label="Exit focus mode"><Ico n="focus" className="h-4 w-4" /></button>
      )}

      {/* panels */}
      {panel === "toc" && <TocPanel items={toc} current={currentHeading} title={meta?.title} onClose={() => setPanel(null)} onJump={(i) => { goToBlock(i); if (box.w < 900) setPanel(null); }} />}
      {panel === "settings" && <SettingsPanel prefs={prefs} set={set} colors={doc?.cover?.colors} docStyle={doc?.style} onClose={() => setPanel(null)} onReset={() => setPrefsState({ ...DEFAULT_PREFS, dictLang: meta?.language || "en" })} />}
      {exporting && meta && <ExportModal meta={meta} prefs={prefs} style={style} theme={theme} hasOriginalCover={hasOriginalCover} onClose={() => setExporting(false)} />}

      {/* dictionary */}
      {anchor && !editing && <DictionaryPopover anchor={anchor} lang={dictLang} dark={theme.dark} onClose={() => { setAnchor(null); window.getSelection()?.removeAllRanges(); }} />}

      {/* structure editor */}
      {editing && bar && selected != null && blocks[selected] && (
        <div className="glass-strong pop-in fixed z-[65] flex items-center gap-1 rounded-full p-1.5 text-ink" style={{ left: Math.max(10, Math.min(bar.left, window.innerWidth - 370)), top: bar.top > 90 ? bar.top - 54 : bar.bottom + 10 }} onClick={(e) => e.stopPropagation()}>
          {[["h1", "H1"], ["h2", "H2"], ["h3", "H3"], ["p", "¶"], ["q", "❝"]].map(([k, l]) => (
            <button key={k} onClick={() => setKind(k)} className="h-9 min-w-9 rounded-full px-2.5 text-[13px] font-bold hover:bg-black/[0.07]" title={k === "p" ? "Paragraph" : k === "q" ? "Quote" : `Heading ${k[1]}`}>{l}</button>
          ))}
          {blocks[selected - 1]?.r && blocks[selected]?.r && <button onClick={joinUp} className="grid h-9 w-9 place-items-center rounded-full hover:bg-black/[0.07]" title="Join with the paragraph above"><Ico n="join" className="h-4 w-4" /></button>}
          <span className="mx-0.5 h-5 w-px bg-black/10" />
          <button onClick={undo} className="grid h-9 w-9 place-items-center rounded-full hover:bg-black/[0.07]" title="Undo"><Ico n="undo" className="h-4 w-4" /></button>
          <button onClick={removeBlock} className="grid h-9 w-9 place-items-center rounded-full text-red-600 hover:bg-red-50" title="Delete block"><Ico n="trash" className="h-4 w-4" /></button>
        </div>
      )}
      {editing && selected == null && phase.name === "ready" && (
        <p className="glass-chip pointer-events-none absolute left-1/2 top-24 z-20 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-semibold text-ink-soft">Tap any block to change it into a heading, paragraph or quote</p>
      )}
    </div>
  );
}
