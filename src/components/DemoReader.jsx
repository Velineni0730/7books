import { useEffect, useMemo, useRef, useState } from "react";
import BookContent from "./reader/BookContent";
import DictionaryPopover from "./reader/DictionaryPopover";
import { tidyWord } from "../lib/dictionary";
import { DEFAULT_PREFS, THEMES, buildBookStyle, HEADINGS } from "../lib/presets";

const BLOCKS = [
  { t: "h", l: 1, x: "The Almanac of Small Hours" },
  { t: "h", l: 2, x: "On keeping a lamp" },
  { t: "p", r: [["Every evening the keeper climbed the spiral stair with a ", 0], ["luminous", 0], [" patience, trimming the wick as though the whole coast depended on one obstinate flame. Nothing about the work was ", 0], ["ephemeral", 0], ["; the light had burned for two hundred winters before him, and would outlast his sagacity, his stories, and the creaking of his knees.", 0]] },
  { t: "p", fi: 1, r: [["He kept a ledger of weather, ships and the odd comet. In the margins, in a hand too small for anyone but himself, he wrote the things the ledger had no column for: ", 0], ["the colour of the sea at five o’clock, which gull was missing, whether the fog felt friendly.", 2]] },
  { t: "q", r: [["Whatever is worth keeping, is worth keeping well.", 0]] },
  { t: "li", r: [["Trim the wick before dusk", 0]] },
  { t: "li", r: [["Polish the lens, then the brass", 0]] },
  { t: "li", r: [["Write the day down before it leaves", 0]] },
];

function Pill({ on, children, ...p }) {
  return (
    <button {...p} aria-pressed={on} className={`rounded-full px-2 py-2.5 text-[13.5px] font-semibold transition-all ${on ? "bg-[#14161b] text-white shadow-lg" : "text-ink-soft hover:bg-white/70"}`}>{children}</button>
  );
}

const CHOICES = ["cream", "rose", "forest", "midnight"];
const FONT_CHOICES = [["literata", "Serif"], ["switzer", "Sans"], ["garamond", "Garamond"]];

// A tiny, real version of the reader: change the look, select a word, get its meaning.
export default function DemoReader() {
  const [theme, setTheme] = useState("cream");
  const [font, setFont] = useState("literata");
  const [heading, setHeading] = useState("classic");
  const [size, setSize] = useState(19);
  const [anchor, setAnchor] = useState(null);
  const ref = useRef(null);

  const t = THEMES[theme];
  const prefs = { ...DEFAULT_PREFS, theme, font, heading, fontSize: size, dropCaps: true, indent: "book", align: "left" };
  const style = useMemo(() => buildBookStyle(prefs, t, {}), [theme, font, heading, size]); // eslint-disable-line react-hooks/exhaustive-deps
  const vars = { ...style.vars, "--fs": `${size}px` };

  useEffect(() => {
    let timer;
    const onSel = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount || !ref.current?.contains(sel.getRangeAt(0).commonAncestorContainer)) { setAnchor(null); return; }
        const word = tidyWord(sel.toString());
        if (!word || word.length > 40 || word.split(" ").length > 3) { setAnchor(null); return; }
        const rects = sel.getRangeAt(0).getClientRects();
        const f = rects[0], l = rects[rects.length - 1];
        setAnchor({ word, rect: { left: l.left, width: l.width, top: f.top, bottom: l.bottom } });
      }, 240);
    };
    document.addEventListener("selectionchange", onSel);
    return () => { clearTimeout(timer); document.removeEventListener("selectionchange", onSel); };
  }, []);

  return (
    <div className="grid gap-5 lg:grid-cols-[19rem_1fr] lg:gap-8">
      <div className="glass flex flex-col gap-6 rounded-[2rem] p-5 md:p-7">
        <div>
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-muted">Theme</p>
          <div className="flex flex-wrap gap-2">
            {CHOICES.map((k) => (
              <button key={k} onClick={() => setTheme(k)} aria-label={THEMES[k].name} aria-pressed={theme === k}
                className={`h-11 w-11 rounded-full border-2 transition-transform hover:scale-110 ${theme === k ? "scale-110 border-[#14161b]" : "border-white"}`}
                style={{ background: `linear-gradient(135deg, ${THEMES[k].paper} 55%, ${THEMES[k].accent} 55%)`, boxShadow: "0 6px 16px -6px rgba(0,0,0,.4)" }} />
            ))}
          </div>
        </div>
        <div>
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-muted">Typeface</p>
          <div className="grid grid-cols-3 gap-1 rounded-full bg-black/[0.05] p-1">{FONT_CHOICES.map(([k, n]) => <Pill key={k} on={font === k} onClick={() => setFont(k)}>{n}</Pill>)}</div>
        </div>
        <div>
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-muted">Headings</p>
          <div className="grid grid-cols-2 gap-1 rounded-[1.6rem] bg-black/[0.05] p-1">{["classic", "modern", "editorial", "poster"].map((k) => <Pill key={k} on={heading === k} onClick={() => setHeading(k)}>{HEADINGS[k].name}</Pill>)}</div>
        </div>
        <div>
          <p className="mb-3 flex justify-between text-[11px] font-bold uppercase tracking-[0.18em] text-muted"><span>Size</span><span>{size}px</span></p>
          <input type="range" min={15} max={26} value={size} onChange={(e) => setSize(+e.target.value)} className="h-2 w-full cursor-pointer appearance-none rounded-full bg-black/10 accent-[#14161b]" aria-label="Text size" />
        </div>
        <p className="mt-auto rounded-2xl bg-white/60 p-4 text-[13.5px] leading-6 text-ink-soft">
          <b className="text-ink">Try it:</b> select <span className="rounded bg-[#eabfb3]/70 px-1">luminous</span>, <span className="rounded bg-[#eabfb3]/70 px-1">ephemeral</span> or any other word in the page. On a phone, press and hold.
        </p>
      </div>

      <div className="relative overflow-hidden rounded-[2rem] p-3 md:p-6" style={{ background: `linear-gradient(135deg, ${t.outer[0]}, ${t.outer[1]})`, transition: "background .6s" }}>
        <div className="stage-lamp" style={{ position: "absolute" }} />
        <div ref={ref} className="book3d relative mx-auto max-w-[40rem] rounded-md px-6 py-9 md:px-12 md:py-14" style={{ ...vars, background: t.paper, boxShadow: "0 40px 80px -30px rgba(0,0,0,.6)", animation: "none", transition: "background .6s" }}>
          <div className={`book ${style.classes}`}><BookContent blocks={BLOCKS} assetBase="" chapters={false} /></div>
        </div>
      </div>
      {anchor && <DictionaryPopover anchor={anchor} lang="en" dark={false} onClose={() => { setAnchor(null); window.getSelection()?.removeAllRanges(); }} />}
    </div>
  );
}
