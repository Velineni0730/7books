import { useState } from "react";
import { Link } from "react-router-dom";
import PageShell from "../components/PageShell";
import Reveal from "../components/Reveal";
import Lightbox from "../components/Lightbox";
import { SHOTS } from "../lib/shots";

function Frame({ shot, onOpen, priority }) {
  return (
    <button onClick={onOpen} className="glass group relative block w-full rounded-[1.5rem] p-1.5 text-left md:rounded-[2.2rem] md:p-3" aria-label={`Enlarge: ${shot.alt}`}>
      <img src={shot.src} alt={shot.alt} loading={priority ? "eager" : "lazy"} className="w-full rounded-[1.1rem] md:rounded-[1.6rem]" />
      <span className="glass-dark pointer-events-none absolute bottom-4 right-4 hidden rounded-full px-4 py-2 text-xs font-semibold opacity-0 transition-opacity group-hover:opacity-100 md:inline-block md:bottom-7 md:right-7">Click to enlarge ⤢</span>
      <span className="glass-dark pointer-events-none absolute bottom-3 right-3 rounded-full px-3 py-1.5 text-[11px] font-semibold md:hidden">Tap to enlarge ⤢</span>
    </button>
  );
}

export default function Samples() {
  const [active, setActive] = useState(0);
  const [lb, setLb] = useState(null);
  const cur = SHOTS[active];

  return (
    <PageShell>
      <section className="wrap pb-6">
        <Reveal className="mx-auto max-w-5xl text-center">
          <span className="eyebrow glass-chip">Samples</span>
          <h1 className="display-xl mt-8">See the <span className="font-medium italic text-clay">reading room.</span></h1>
          <p className="lead mx-auto mt-8 max-w-2xl">One book, seven moods. Every screenshot is a real page from the reader — tap any of them to look closer.</p>
        </Reveal>

        {/* theme stage */}
        <Reveal delay={120} className="mx-auto mt-14 max-w-[1240px] md:mt-20">
          <div className="glass mx-auto mb-5 flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-[2rem] p-1.5 md:mb-7 md:w-fit md:rounded-full">
            {SHOTS.map((s, i) => (
              <button key={s.key} onClick={() => setActive(i)} aria-pressed={active === i}
                className={`flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[14px] font-semibold transition-all ${active === i ? "bg-[#14161b] text-white shadow-lg" : "text-ink-soft hover:bg-white/70"}`}>
                <span className="h-3.5 w-3.5 rounded-full border border-black/15" style={{ background: s.dot }} />{s.theme}
                {SHOTS.filter((x) => x.theme === s.theme).length > 1 && <span className="text-[10px] opacity-60">{i + 1}</span>}
              </button>
            ))}
          </div>
          <div key={cur.key} className="fade-up"><Frame shot={cur} priority onOpen={() => setLb(active)} /></div>
          <div key={cur.key + "t"} className="fade-up mx-auto mt-8 max-w-2xl text-center">
            <h2 className="display-md">{cur.title}</h2>
            <p className="lead mt-4">{cur.text}</p>
          </div>
        </Reveal>
      </section>

      {/* every screenshot, large */}
      <section className="section wrap !pt-10">
        <Reveal className="max-w-3xl"><h2 className="display-lg">All of them, <span className="muted-i">big.</span></h2></Reveal>
        <div className="mt-12 space-y-14 md:space-y-24">
          {SHOTS.map((s, i) => (
            <Reveal key={s.key}>
              <div className="mb-5 flex flex-col gap-3 md:mb-7 md:flex-row md:items-end md:justify-between">
                <div className="flex items-center gap-4">
                  <span className="text-5xl font-semibold tracking-[-0.07em] text-clay/70 md:text-6xl">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="title-lg max-w-md">{s.title}</h3>
                </div>
                <p className="max-w-md text-[15px] leading-6 text-muted">{s.text}</p>
              </div>
              <Frame shot={s} onOpen={() => setLb(i)} />
            </Reveal>
          ))}
        </div>
      </section>

      <section className="wrap pb-10">
        <Reveal className="glass-dark rounded-[2.4rem] px-6 py-16 text-center md:rounded-[3rem] md:py-24">
          <h2 className="display-lg mx-auto max-w-3xl">Ready to see your own book like this?</h2>
          <Link to={localStorage.getItem("7books_token") ? "/dashboard" : "/login"} className="btn btn-light btn-lg mt-10">Upload a PDF →</Link>
        </Reveal>
      </section>

      {lb != null && <Lightbox items={SHOTS} index={lb} onClose={() => setLb(null)} onIndex={setLb} />}
    </PageShell>
  );
}
