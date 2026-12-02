import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isTricky, lookup, shortDef } from "../../lib/dictionary";

const VOICE = { en: "en-US", hi: "hi-IN", te: "te-IN", ta: "ta-IN", es: "es-ES", fr: "fr-FR", de: "de-DE", it: "it-IT", pt: "pt-PT", ar: "ar-SA" };

// A small liquid-glass card that appears under any word (or short phrase) you select.
export default function DictionaryPopover({ anchor, lang = "en", dark = false, onClose }) {
  const [state, setState] = useState({ status: "loading" });
  const [more, setMore] = useState(false);
  const [showEx, setShowEx] = useState(false);
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -999, top: -999, above: false });

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: "loading" });
    setMore(false);
    setShowEx(false);
    lookup(anchor.word, lang, ctrl.signal)
      .then((data) => setState({ status: "done", data }))
      .catch((e) => { if (e.name !== "AbortError") setState({ status: "error" }); });
    return () => ctrl.abort();
  }, [anchor.word, lang]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    const cx = anchor.rect.left + anchor.rect.width / 2;
    const left = Math.max(12, Math.min(cx - w / 2, vw - w - 12));
    let top = anchor.rect.bottom + 14;
    let above = false;
    if (top + h > vh - 12) { top = anchor.rect.top - h - 14; above = true; }
    setPos({ left, top: Math.max(12, top), above, arrow: Math.max(18, Math.min(cx - left, w - 18)) });
  }, [anchor, state, more, showEx]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const speak = () => {
    try {
      const u = new SpeechSynthesisUtterance(anchor.word);
      u.lang = VOICE[lang] || lang;
      u.rate = 0.9;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch { /* not supported */ }
  };

  const d = state.data;
  const tricky = isTricky(d);
  const main = d?.found ? d.meanings[0] : null;
  const shell = dark ? "glass-dark !bg-[#1b1e26]/92" : "glass-strong !bg-white/92";
  const mute = dark ? "text-white/55" : "text-muted";

  return (
    <div
      ref={ref}
      data-dict-popover
      role="dialog"
      aria-label={`Meaning of ${anchor.word}`}
      className={`${shell} pop-in fixed z-[70] w-[min(22.5rem,calc(100vw-1.5rem))] rounded-[1.6rem] p-4 ${dark ? "" : "text-ink"}`}
      style={{ left: pos.left, top: pos.top, transformOrigin: pos.above ? "bottom center" : "top center" }}
      onMouseDown={(e) => e.preventDefault()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <span
        aria-hidden="true"
        className={`absolute h-3.5 w-3.5 rotate-45 rounded-[4px] ${dark ? "bg-[#2a2d36]" : "bg-white/90"}`}
        style={{ left: (pos.arrow ?? 24) - 7, [pos.above ? "bottom" : "top"]: -6 }}
      />
      <div className="relative">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[1.35rem] font-semibold leading-tight tracking-[-0.035em]">{anchor.word}</p>
            {d?.found && d.ipa && <p className={`mt-0.5 text-[13px] ${mute}`}>{d.ipa}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button onClick={speak} aria-label="Hear pronunciation" className={`grid h-9 w-9 place-items-center rounded-full ${dark ? "hover:bg-white/10" : "hover:bg-black/5"}`}>
              <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5L6 9H3v6h3l5 4z" /><path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" /></svg>
            </button>
            <button onClick={onClose} aria-label="Close" className={`grid h-9 w-9 place-items-center rounded-full text-lg ${dark ? "hover:bg-white/10" : "hover:bg-black/5"}`}>×</button>
          </div>
        </div>

        {state.status === "loading" && (
          <div className="mt-3 space-y-2" aria-busy="true">
            <div className="shimmer h-3.5 w-11/12 rounded-full" /><div className="shimmer h-3.5 w-8/12 rounded-full" />
          </div>
        )}

        {state.status === "error" && (
          <p className={`mt-2 text-sm leading-6 ${mute}`}>Couldn’t reach the dictionary. Check your connection and select the word again.</p>
        )}

        {d && !d.found && (
          <div className="mt-2 text-sm leading-6">
            <p className={mute}>No entry for “{anchor.word}” in this language.</p>
            <a className="mt-2 inline-block font-semibold underline underline-offset-2" target="_blank" rel="noreferrer"
               href={`https://www.google.com/search?q=${encodeURIComponent("define " + anchor.word)}`}>Search the web ↗</a>
          </div>
        )}

        {main && (
          <div className="mt-2.5">
            {d.lemma && (
              <p className={`mb-1.5 text-[13px] ${mute}`}>form of <b className={dark ? "text-white" : "text-ink"}>{d.lemma.word}</b></p>
            )}
            <div className="flex items-start gap-2.5">
              <span className={`mt-[3px] shrink-0 rounded-full px-2.5 py-[3px] text-[10.5px] font-bold uppercase tracking-[0.12em] ${dark ? "bg-white/12 text-white/80" : "bg-black/[0.06] text-ink-soft"}`}>
                {(d.lemma || main).pos}
              </span>
              <p className={`text-[15.5px] leading-[1.45] ${more ? "" : "line-clamp-3"}`}>
                {shortDef((d.lemma || main).definition, more ? 400 : 190)}
              </p>
            </div>

            {(() => {
              const ex = (d.lemma || main).example;
              if (!ex) return null;
              return tricky || showEx ? (
                <p className={`mt-2.5 border-l-2 pl-3 text-[14px] italic leading-[1.5] ${dark ? "border-white/30 text-white/75" : "border-[#b4553d]/60 text-ink-soft"}`}>
                  “{shortDef(ex, 150)}”
                </p>
              ) : (
                <button onClick={() => setShowEx(true)} className={`mt-2 text-[13px] font-semibold underline underline-offset-2 ${mute}`}>Show example</button>
              );
            })()}

            {more && d.meanings[1] && (
              <div className="mt-3 flex items-start gap-2.5 border-t border-black/[0.08] pt-3">
                <span className={`mt-[3px] shrink-0 rounded-full px-2.5 py-[3px] text-[10.5px] font-bold uppercase tracking-[0.12em] ${dark ? "bg-white/12 text-white/80" : "bg-black/[0.06] text-ink-soft"}`}>{d.meanings[1].pos}</span>
                <p className="text-[15px] leading-[1.45]">{shortDef(d.meanings[1].definition, 220)}</p>
              </div>
            )}
            {more && main.synonyms?.length > 0 && (
              <p className={`mt-2.5 text-[13px] ${mute}`}>Similar: <span className={dark ? "text-white/85" : "text-ink-soft"}>{main.synonyms.join(", ")}</span></p>
            )}
            {!more && (d.meanings[1] || main.definition.length > 190 || main.synonyms?.length > 0) && (
              <button onClick={() => setMore(true)} className={`mt-2 text-[13px] font-semibold underline underline-offset-2 ${mute}`}>More</button>
            )}
          </div>
        )}

        <div className={`mt-3 flex items-center justify-between text-[10.5px] ${mute}`}>
          <span>Wiktionary · CC BY-SA</span>
          {d?.found && d.url && <a href={d.url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">Full entry ↗</a>}
        </div>
      </div>
    </div>
  );
}
