export default function TocPanel({ items, current, onJump, onClose, title }) {
  return (
    <aside className="glass-strong pop-in fixed inset-x-2 bottom-2 z-[60] flex max-h-[80vh] flex-col overflow-hidden rounded-[2rem] text-ink md:inset-x-auto md:bottom-3 md:left-3 md:top-3 md:max-h-none md:w-[22rem]" aria-label="Contents">
      <div className="flex items-start justify-between gap-3 px-6 pb-3 pt-5">
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold tracking-[-0.045em]">Contents</h2>
          <p className="truncate text-xs text-muted">{title}</p>
        </div>
        <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-xl hover:bg-black/5">×</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {items.length === 0 ? (
          <p className="px-4 py-6 text-sm leading-6 text-muted">No headings were detected in this book. Use “Fix structure” in the top bar to mark chapter titles.</p>
        ) : (
          items.map((h) => (
            <button key={h.i} onClick={() => onJump(h.i)}
              className={`block w-full rounded-2xl py-2.5 pr-4 text-left transition-colors hover:bg-white/70 ${current === h.i ? "bg-white/80 font-semibold" : ""} ${h.l === 1 ? "text-[15px] font-semibold" : "text-[13.5px] text-ink-soft"}`}
              style={{ paddingLeft: 16 + (h.l - 1) * 16 }}>
              <span className="line-clamp-2">{h.x}</span>
            </button>
          ))
        )}
      </div>
    </aside>
  );
}
