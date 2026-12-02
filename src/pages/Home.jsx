import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import PageShell from "../components/PageShell";
import Reveal from "../components/Reveal";
import Lightbox from "../components/Lightbox";
import DemoReader from "../components/DemoReader";
import { SHOTS } from "../lib/shots";
import { FEATURED } from "../lib/books";

const MARQUEE = ["Themes", "Typography", "Dictionary on tap", "Scanned PDFs (OCR)", "Themed PDF export", "Cozy reading room", "Indentation preserved", "Built for phones"];

const STEPS = [
  { n: "01", t: "Drop in a PDF", d: "Novels, papers, notes, scans — if it’s a PDF, it works. Two columns, tables and images included." },
  { n: "02", t: "We rebuild it as a book", d: "Headings, paragraphs, lists, quotes and indentation are detected and rebuilt — not screenshotted." },
  { n: "03", t: "Read, restyle, download", d: "Choose a theme and typography, look words up as you go, then download the styled PDF." },
];

const FEATURES = [
  { t: "Real structure", d: "Chapters and sections become true headings. Page numbers and running headers disappear." , i: "¶" },
  { t: "Indentation kept", d: "Block quotes, nested lists, verse and code keep the shape the author gave them.", i: "⇥" },
  { t: "Scanned books", d: "Photographed or scanned pages are read with OCR and turned into clean, selectable text.", i: "◎" },
  { t: "Columns & tables", d: "Two-column papers read in the right order. Ruled tables stay tables. Figures stay figures.", i: "▦" },
  { t: "Words, instantly", d: "Select a word and a glass card gives you the meaning in a line or two, plus an example.", i: "Aa" },
  { t: "Styled PDF out", d: "Download the book with your theme, typeface and heading style — with bookmarks and contents.", i: "↧" },
];

export default function Home() {
  const nav = useNavigate();
  const [lb, setLb] = useState(null);
  const start = () => nav(localStorage.getItem("7books_token") ? "/dashboard" : "/login");

  return (
    <PageShell>
      {/* ───────── hero ───────── */}
      <section className="wrap pb-10 md:pb-16">
        <div className="mx-auto max-w-6xl text-center">
          <Reveal><span className="eyebrow glass-chip">PDF → beautiful e-book</span></Reveal>
          <Reveal delay={90}>
            <h1 className="display-xl mt-8">
              Read your PDFs <span className="font-medium italic text-clay">beautifully.</span>
            </h1>
          </Reveal>
          <Reveal delay={180}>
            <p className="lead mx-auto mt-8 max-w-2xl">
              7books rebuilds your PDF as a real e-book — proper headings, preserved indentation, your choice of theme and typography — in a quiet reading room made for long sessions.
            </p>
          </Reveal>
          <Reveal delay={270} className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button onClick={start} className="btn btn-ink btn-lg w-full sm:w-auto">Start reading free <span aria-hidden>→</span></button>
            <Link to="/samples" className="btn btn-glass btn-lg w-full sm:w-auto">See it in action</Link>
          </Reveal>
        </div>

        {/* showcase */}
        <Reveal delay={200} className="relative mx-auto mt-14 max-w-[1180px] md:mt-20">
          <div className="absolute -inset-x-6 -inset-y-6 -z-10 rounded-[3rem] bg-gradient-to-b from-white/40 to-transparent blur-2xl" />
          <button onClick={() => setLb(0)} className="glass group block w-full rounded-[1.6rem] p-2 text-left transition-transform duration-700 hover:[transform:perspective(2000px)_rotateX(1.5deg)_scale(1.01)] md:rounded-[2.2rem] md:p-3" aria-label="Enlarge screenshot">
            <div className="flex items-center gap-2 px-3 pb-2 pt-1 md:px-4 md:pb-3">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ff6159]" /><span className="h-2.5 w-2.5 rounded-full bg-[#ffbd2e]" /><span className="h-2.5 w-2.5 rounded-full bg-[#28c940]" />
              <span className="ml-3 hidden rounded-full bg-black/[0.05] px-4 py-1 text-[11px] font-semibold text-muted sm:inline">7books · Reading room</span>
              <span className="ml-auto text-[11px] font-semibold text-muted opacity-0 transition-opacity group-hover:opacity-100">Click to enlarge ⤢</span>
            </div>
            <img src={SHOTS[0].src} alt={SHOTS[0].alt} className="w-full rounded-[1.1rem] md:rounded-[1.5rem]" fetchPriority="high" />
            <span className="glass-dark pointer-events-none absolute bottom-4 right-4 rounded-full px-3 py-1.5 text-[11px] font-semibold md:hidden">Tap to enlarge ⤢</span>
          </button>

          {/* floating glass cards */}
          <div className="glass-strong floaty pointer-events-none absolute -right-2 top-[16%] hidden w-[17rem] rounded-[1.6rem] p-4 text-left md:block lg:-right-10" style={{ "--r": "3deg" }}>
            <p className="text-xl font-semibold tracking-[-0.035em]">luminous <span className="ml-1 text-[13px] font-normal text-muted">/ˈluːmɪnəs/</span></p>
            <p className="mt-1.5 text-[14px] leading-[1.45]"><span className="mr-2 rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">adj</span>Emitting or reflecting light; shining brightly.</p>
          </div>
          <div className="glass-strong floaty pointer-events-none absolute -left-2 bottom-[12%] hidden items-center gap-3 rounded-full py-3 pl-3 pr-6 md:flex lg:-left-8" style={{ "--r": "-2deg", animationDelay: "-3s" }}>
            <span className="grid h-10 w-10 place-items-center rounded-full bg-[#14161b] text-white">◎</span>
            <span className="text-[14px] font-semibold leading-tight">Scanned PDF<br /><span className="font-normal text-muted">read with OCR</span></span>
          </div>
        </Reveal>
      </section>

      {/* ───────── marquee ───────── */}
      <section className="marquee relative overflow-hidden py-6" aria-hidden="true">
        <div className="marquee-track gap-4">
          {[...MARQUEE, ...MARQUEE].map((m, i) => (
            <span key={i} className="glass-chip mr-4 inline-flex items-center gap-3 whitespace-nowrap rounded-full px-7 py-4 text-lg font-semibold tracking-[-0.02em] md:text-2xl">
              <span className="text-clay">✦</span>{m}
            </span>
          ))}
        </div>
      </section>

      {/* ───────── how it works ───────── */}
      <section className="section wrap">
        <Reveal className="mx-auto max-w-3xl text-center">
          <span className="eyebrow glass-chip">How it works</span>
          <h2 className="display-lg mt-6">Three steps. <span className="muted-i">No fiddling.</span></h2>
        </Reveal>
        <div className="mt-14 grid gap-5 md:grid-cols-3 md:gap-6">
          {STEPS.map((s, i) => (
            <Reveal key={s.n} delay={i * 110} className="glass rounded-[2rem] p-7 md:p-9">
              <p className="text-6xl font-semibold tracking-[-0.07em] text-clay/80 md:text-7xl">{s.n}</p>
              <h3 className="title-lg mt-10">{s.t}</h3>
              <p className="mt-3 text-[16px] leading-7 text-muted">{s.d}</p>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ───────── live demo ───────── */}
      <section className="section wrap !pt-4">
        <Reveal className="mx-auto max-w-3xl text-center">
          <span className="eyebrow glass-chip">Live demo</span>
          <h2 className="display-lg mt-6">Don’t take our word. <span className="muted-i">Try it.</span></h2>
          <p className="lead mt-6">This is the real reading engine. Restyle the page, then select a word.</p>
        </Reveal>
        <Reveal className="mt-12 md:mt-16"><DemoReader /></Reveal>
      </section>

      {/* ───────── features ───────── */}
      <section className="section wrap !pt-4">
        <Reveal className="max-w-4xl">
          <span className="eyebrow glass-chip">Not a screenshot of your PDF</span>
          <h2 className="display-lg mt-6">We rebuild it. <span className="muted-i">Properly.</span></h2>
        </Reveal>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 md:gap-5">
          {FEATURES.map((f, i) => (
            <Reveal key={f.t} delay={(i % 3) * 90} className="glass group rounded-[1.8rem] p-7 transition-transform duration-500 hover:-translate-y-1.5 md:p-8">
              <span className="glass-chip grid h-14 w-14 place-items-center rounded-2xl text-2xl font-semibold text-clay">{f.i}</span>
              <h3 className="title-lg mt-8">{f.t}</h3>
              <p className="mt-3 text-[16px] leading-7 text-muted">{f.d}</p>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ───────── screenshots ───────── */}
      <section className="section wrap !pt-4">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <Reveal className="max-w-3xl">
            <span className="eyebrow glass-chip">Seven themes</span>
            <h2 className="display-lg mt-6">A reading room <span className="muted-i">for every mood.</span></h2>
          </Reveal>
          <Reveal><Link to="/samples" className="btn btn-glass btn-lg">All screenshots →</Link></Reveal>
        </div>
        <div className="-mx-5 mt-12 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-6 md:mx-0 md:grid md:grid-cols-2 md:gap-6 md:overflow-visible md:px-0">
          {SHOTS.slice(1, 5).map((s, i) => (
            <Reveal key={s.key} delay={(i % 2) * 100} className="w-[86vw] shrink-0 snap-center md:w-auto">
              <button onClick={() => setLb(i + 1)} className="glass group block w-full rounded-[1.6rem] p-2 text-left transition-transform duration-500 hover:-translate-y-1.5 md:rounded-[2rem] md:p-3" aria-label={`Enlarge ${s.alt}`}>
                <img src={s.src} alt={s.alt} loading="lazy" className="w-full rounded-[1.1rem] md:rounded-[1.4rem]" />
                <div className="flex items-center justify-between px-3 pb-2 pt-4 md:px-4">
                  <p className="text-lg font-semibold tracking-[-0.03em] md:text-xl">{s.title}</p>
                  <span className="glass-chip rounded-full px-3 py-1 text-xs font-bold">{s.theme}</span>
                </div>
              </button>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ───────── featured books ───────── */}
      <section className="section wrap !pt-4">
        <Reveal className="mx-auto max-w-3xl text-center">
          <span className="eyebrow glass-chip">Made for books</span>
          <h2 className="display-lg mt-6">Whatever you’re <span className="muted-i">reading next.</span></h2>
        </Reveal>
        <div className="mt-14 grid grid-cols-2 gap-4 sm:grid-cols-3 md:gap-6 lg:grid-cols-4">
          {FEATURED.map((b, i) => (
            <Reveal key={b.title} delay={(i % 4) * 80} className="glass group rounded-[1.6rem] p-3 transition-all duration-500 hover:-translate-y-2 md:p-4">
              <div className="overflow-hidden rounded-[1.1rem] bg-black/5 shadow-[0_18px_36px_-18px_rgba(0,0,0,0.5)]">
                <img src={b.cover} alt={`${b.title} cover`} loading="lazy" className="aspect-[2/3] w-full object-cover transition-transform duration-700 group-hover:scale-105" />
              </div>
              <p className="mt-4 line-clamp-1 px-1 text-[15px] font-semibold tracking-[-0.02em] md:text-base">{b.title}</p>
              <p className="line-clamp-1 px-1 pb-1 text-[13px] text-muted">{b.author}</p>
            </Reveal>
          ))}
          <Reveal delay={240} className="glass-dark flex flex-col justify-between rounded-[1.6rem] p-6 md:p-7">
            <p className="text-3xl font-semibold leading-[1.02] tracking-[-0.05em] md:text-4xl">Yours,<br />next.</p>
            <button onClick={start} className="btn btn-light mt-8 w-full">Add a PDF</button>
          </Reveal>
        </div>
      </section>

      {/* ───────── CTA ───────── */}
      <section className="wrap pb-10 pt-4 md:pb-16">
        <Reveal className="glass-dark relative overflow-hidden rounded-[2.4rem] px-6 py-16 text-center md:rounded-[3rem] md:py-28">
          <div className="pointer-events-none absolute -left-20 -top-20 h-80 w-80 rounded-full bg-[#f2b7a4]/30 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -right-16 h-96 w-96 rounded-full bg-[#b4553d]/30 blur-3xl" />
          <h2 className="display-lg relative mx-auto max-w-4xl">Your next favourite book is already on your phone.</h2>
          <p className="relative mx-auto mt-6 max-w-xl text-lg text-white/65">Drop in a PDF. Pick a look. Read like it was made for you.</p>
          <button onClick={start} className="btn btn-light btn-lg relative mt-10">Open my library →</button>
        </Reveal>
      </section>

      {lb != null && <Lightbox items={SHOTS} index={lb} onClose={() => setLb(null)} onIndex={setLb} />}
    </PageShell>
  );
}
