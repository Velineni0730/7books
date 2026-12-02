import { FONTS, HEADINGS, THEMES, resolveTheme } from "../../lib/presets";

const Title = ({ children }) => <h3 className="mb-3 mt-7 text-[11px] font-bold uppercase tracking-[0.18em] text-muted first:mt-0">{children}</h3>;

function Seg({ value, options, onChange }) {
  return (
    <div className="grid gap-1 rounded-2xl bg-black/[0.05] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0,1fr))` }}>
      {options.map(([v, label]) => (
        <button key={String(v)} onClick={() => onChange(v)}
          className={`rounded-xl px-2 py-2.5 text-[13px] font-semibold transition-all ${value === v ? "bg-white text-ink shadow-[0_4px_14px_-6px_rgba(0,0,0,0.35)]" : "text-ink-soft hover:text-ink"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onChange, label, hint }) {
  return (
    <button onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-4 rounded-2xl px-1 py-2.5 text-left" role="switch" aria-checked={on}>
      <span><span className="block text-[14.5px] font-semibold">{label}</span>{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-[#14161b]" : "bg-black/15"}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} />
      </span>
    </button>
  );
}

function Range({ value, min, max, step, onChange, label, show }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between text-[13px] font-semibold"><span>{label}</span><span className="text-muted">{show}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-2 w-full cursor-pointer appearance-none rounded-full bg-black/10 accent-[#14161b]" />
    </label>
  );
}

const LANGS = [["en", "English"], ["hi", "हिन्दी Hindi"], ["te", "తెలుగు Telugu"], ["ta", "தமிழ் Tamil"], ["es", "Español"], ["fr", "Français"], ["de", "Deutsch"], ["it", "Italiano"], ["pt", "Português"]];

export default function SettingsPanel({ prefs, set, colors, docStyle, onClose, onReset }) {
  return (
    <aside className="glass-strong pop-in fixed inset-x-2 bottom-2 z-[60] flex max-h-[84vh] flex-col overflow-hidden rounded-[2rem] text-ink md:inset-x-auto md:bottom-3 md:right-3 md:top-3 md:max-h-none md:w-[24rem]" aria-label="Customize reading">
      <div className="flex items-center justify-between px-6 pb-2 pt-5">
        <h2 className="text-2xl font-semibold tracking-[-0.045em]">Customize</h2>
        <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full text-xl hover:bg-black/5">×</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        <Title>Layout</Title>
        <Seg value={prefs.layout} onChange={(v) => set({ layout: v })} options={[["auto", "Auto"], ["spread", "Spread"], ["page", "Page"], ["scroll", "Scroll"]]} />

        <Title>Theme</Title>
        <div className="grid grid-cols-4 gap-2">
          {Object.keys(THEMES).map((k) => {
            const t = resolveTheme(k, colors);
            const on = prefs.theme === k;
            return (
              <button key={k} onClick={() => set({ theme: k })} aria-pressed={on}
                className={`group rounded-2xl p-1.5 text-center transition-all ${on ? "bg-white shadow-[0_8px_22px_-10px_rgba(0,0,0,0.5)] ring-2 ring-[#14161b]" : "hover:bg-white/60"}`}>
                <span className="relative block h-12 overflow-hidden rounded-xl border border-black/10" style={{ background: t.paper }}>
                  <span className="absolute left-2 top-2 h-1.5 w-7 rounded-full" style={{ background: t.ink }} />
                  <span className="absolute left-2 top-5 h-1 w-9 rounded-full opacity-50" style={{ background: t.ink }} />
                  <span className="absolute bottom-1.5 right-2 h-2 w-2 rounded-full" style={{ background: t.accent }} />
                </span>
                <span className="mt-1 block text-[11px] font-semibold">{t.name}</span>
              </button>
            );
          })}
        </div>

        <Title>Typeface</Title>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(FONTS).map(([k, f]) => (
            <button key={k} onClick={() => set({ font: k })} aria-pressed={prefs.font === k}
              className={`rounded-2xl border px-2 py-3 text-center transition-all ${prefs.font === k ? "border-[#14161b] bg-white shadow-sm" : "border-black/10 hover:bg-white/60"}`}>
              <span className="block text-2xl leading-none" style={{ fontFamily: f.stack }}>Aa</span>
              <span className="mt-1.5 block text-[11px] font-semibold">{f.name}</span>
            </button>
          ))}
        </div>

        <div className="mt-5 space-y-5">
          <Range label="Text size" value={prefs.fontSize} min={14} max={30} step={1} show={`${prefs.fontSize}px`} onChange={(v) => set({ fontSize: v })} />
          <Range label="Line spacing" value={prefs.lineHeight} min={1.3} max={2.1} step={0.05} show={prefs.lineHeight.toFixed(2)} onChange={(v) => set({ lineHeight: v })} />
        </div>

        <Title>Margins</Title>
        <Seg value={prefs.margin} onChange={(v) => set({ margin: v })} options={[["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]]} />

        <Title>Headings</Title>
        <div className="grid grid-cols-1 gap-2">
          {Object.entries(HEADINGS).map(([k, h]) => (
            <button key={k} onClick={() => set({ heading: k })} aria-pressed={prefs.heading === k}
              className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-all ${prefs.heading === k ? "border-[#14161b] bg-white shadow-sm" : "border-black/10 hover:bg-white/60"}`}>
              <span>
                <span className="block text-[14.5px] font-semibold">{h.name}</span>
                <span className="block text-xs text-muted">{h.note}</span>
              </span>
              <span className={`book hp-${k} text-ink`} style={{ "--head-font": h.sans ? FONTS.switzer.stack : FONTS.literata.stack, "--accent": "#b4553d", "--ink": "#14161b", "--h1": "1.55rem", fontFamily: "var(--head-font)" }}>
                <span className="h h1" style={{ margin: 0, fontSize: "1.5rem", textAlign: "right" }}>Aa</span>
              </span>
            </button>
          ))}
        </div>
        <div className="mt-4"><Range label="Heading size" value={prefs.headingScale} min={0.7} max={1.4} step={0.05} show={`${Math.round(prefs.headingScale * 100)}%`} onChange={(v) => set({ headingScale: v })} /></div>

        <Title>Paragraphs</Title>
        <Seg value={prefs.indent} onChange={(v) => set({ indent: v })} options={[["original", "Original"], ["book", "Book"], ["spaced", "Spaced"]]} />
        <div className="mt-3"><Seg value={prefs.align} onChange={(v) => set({ align: v })} options={[["original", "Original"], ["left", "Left"], ["justify", "Justified"]]} /></div>
        <div className="mt-3 divide-y divide-black/[0.06]">
          <Toggle on={prefs.keepIndent} onChange={(v) => set({ keepIndent: v })} label="Keep original indentation" hint="Block quotes, nested lists, indented text" />
          <Toggle on={prefs.dropCaps} onChange={(v) => set({ dropCaps: v })} label="Drop caps" hint="Large first letter after headings" />
          <Toggle on={prefs.chapterBreaks ?? Boolean(docStyle?.chapterBreaks)} onChange={(v) => set({ chapterBreaks: v })} label="Chapters start on a new page" />
        </div>

        <Title>Ink colour</Title>
        <div className="flex items-center gap-3">
          <input type="color" value={prefs.fontColor || "#222222"} onChange={(e) => set({ fontColor: e.target.value })} className="h-11 w-16 cursor-pointer rounded-xl border border-black/10 bg-white p-1" aria-label="Text colour" />
          <button onClick={() => set({ fontColor: null })} className="btn btn-glass btn-sm">Use theme colour</button>
        </div>

        <Title>Dictionary language</Title>
        <select value={prefs.dictLang || "en"} onChange={(e) => set({ dictLang: e.target.value })} className="field !h-12">
          {LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
        </select>
        <p className="mt-2 text-xs leading-5 text-muted">Select any word in the book to see its meaning.</p>

        <button onClick={onReset} className="btn btn-glass mt-7 w-full">Reset to defaults</button>
      </div>
    </aside>
  );
}
