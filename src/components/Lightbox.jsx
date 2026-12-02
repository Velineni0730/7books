import { useEffect, useRef, useState } from "react";

// Full-screen viewer for the sample screenshots. Fit-to-screen by default; tap/click (or the
// button) switches to 100% size inside a scroll area — pan with finger or trackpad on phones.
export default function Lightbox({ items, index, onClose, onIndex }) {
  const [zoom, setZoom] = useState(false);
  const scroller = useRef(null);
  const item = items[index];

  useEffect(() => { setZoom(false); if (scroller.current) scroller.current.scrollTo(0, 0); }, [index]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onIndex((index + 1) % items.length);
      if (e.key === "ArrowLeft") onIndex((index - 1 + items.length) % items.length);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [index, items.length, onClose, onIndex]);

  if (!item) return null;
  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#0d0f14]/88 backdrop-blur-2xl fade-up" role="dialog" aria-modal="true" aria-label={item.alt}>
      <div className="flex items-center justify-between gap-3 px-4 py-4 text-white md:px-8">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold tracking-[-0.02em] md:text-lg">{item.alt}</p>
          <p className="text-xs text-white/50">{index + 1} / {items.length}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setZoom((z) => !z)} className="glass-dark rounded-full px-4 py-2.5 text-sm font-semibold">{zoom ? "Fit screen" : "Zoom in"}</button>
          <button onClick={onClose} aria-label="Close" className="glass-dark grid h-11 w-11 place-items-center rounded-full text-xl">×</button>
        </div>
      </div>

      <div ref={scroller} className={`relative min-h-0 flex-1 ${zoom ? "overflow-auto" : "grid place-items-center overflow-hidden"}`} onClick={() => setZoom((z) => !z)}>
        <img
          src={item.src}
          alt={item.alt}
          draggable={false}
          className={`rounded-xl shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] transition-[width,max-width] duration-300 ${
            zoom ? "max-w-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in object-contain"
          }`}
          style={zoom ? { width: "max(230vw, 1900px)", margin: "0 auto" } : undefined}
        />
      </div>

      {items.length > 1 && (
        <div className="flex items-center justify-center gap-3 px-4 py-4">
          <button onClick={() => onIndex((index - 1 + items.length) % items.length)} className="glass-dark rounded-full px-5 py-2.5 text-sm font-semibold" aria-label="Previous">← Prev</button>
          <button onClick={() => onIndex((index + 1) % items.length)} className="glass-dark rounded-full px-5 py-2.5 text-sm font-semibold" aria-label="Next">Next →</button>
        </div>
      )}
    </div>
  );
}
