import { Link } from "react-router-dom";
import PageShell from "../components/PageShell";
import Reveal from "../components/Reveal";

const PIPE = [
  ["Read", "Every page is read for text, fonts, sizes and positions. Scans go through OCR."],
  ["Understand", "Repeated headers and page numbers are removed. Columns are put in reading order. Headings, lists, quotes, verse, code, tables and figures are recognised."],
  ["Rebuild", "Paragraphs that crossed page breaks are stitched back together. Indentation is measured against the real margin and kept."],
  ["Restyle", "Your theme and typography are applied to the rebuilt book — the content never changes, only how it looks."],
];

const VALUES = [
  { t: "Calm over clutter", d: "No feeds, no streaks, no notifications. A desk lamp, a book, a quiet room." },
  { t: "Your books, untouched", d: "We style the presentation. The words, order and structure stay exactly as the author wrote them." },
  { t: "Made for every screen", d: "From a 6-inch phone on a train to a wide monitor at night — the page adapts, the experience doesn’t." },
];

const STATS = [["7", "reading themes"], ["6", "typefaces"], ["5", "heading styles"], ["10+", "languages in the dictionary"]];

export default function About() {
  return (
    <PageShell>
      <section className="wrap">
        <Reveal className="mx-auto max-w-5xl text-center">
          <span className="eyebrow glass-chip">About 7books</span>
          <h1 className="display-xl mt-8">Books deserve <span className="font-medium italic text-clay">better pages.</span></h1>
          <p className="lead mx-auto mt-8 max-w-2xl">Most PDFs are a photograph of a printed page — fixed, cramped and hard to read on a screen. 7books gives them a second life.</p>
        </Reveal>
      </section>

      <section className="section wrap">
        <div className="grid gap-5 md:grid-cols-12 md:gap-6">
          <Reveal className="glass rounded-[2.2rem] p-8 md:col-span-7 md:p-12">
            <h2 className="display-md">The idea</h2>
            <p className="mt-6 text-[1.1rem] leading-8 text-ink-soft">We wanted a place where reading feels like it used to: unhurried, personal, and a little bit cozy. So instead of showing you your PDF, 7books reads it, understands its structure, and rebuilds it as a proper e-book.</p>
            <p className="mt-5 text-[1.1rem] leading-8 text-ink-soft">That means big, legible type; paragraphs that reflow to fit your screen; and the freedom to make any book look the way <em>you</em> like to read — without losing a single word.</p>
          </Reveal>
          <Reveal delay={120} className="glass-dark rounded-[2.2rem] p-8 md:col-span-5 md:p-12">
            <h2 className="display-md">What you get</h2>
            <ul className="mt-6 space-y-4 text-[1.05rem] text-white/80">
              {["A reading room with page-turn animation", "Seven themes, six typefaces, five heading styles", "Tap any word for its meaning", "Resume exactly where you stopped", "Download the styled book as a PDF"].map((x) => (
                <li key={x} className="flex gap-3"><span className="mt-1 text-[#f2b7a4]">✦</span>{x}</li>
              ))}
            </ul>
          </Reveal>
        </div>
      </section>

      <section className="wrap pb-10">
        <Reveal className="max-w-4xl">
          <span className="eyebrow glass-chip">Under the hood</span>
          <h2 className="display-lg mt-6">How we read <span className="muted-i">your PDF.</span></h2>
        </Reveal>
        <div className="mt-12 grid gap-4 md:grid-cols-2 md:gap-5">
          {PIPE.map(([t, d], i) => (
            <Reveal key={t} delay={(i % 2) * 90} className="glass rounded-[2rem] p-7 md:p-10">
              <div className="flex items-baseline gap-4"><span className="text-5xl font-semibold tracking-[-0.07em] text-clay/75">{i + 1}</span><h3 className="title-lg">{t}</h3></div>
              <p className="mt-5 text-[16px] leading-7 text-muted">{d}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="section wrap">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 md:gap-5">
          {STATS.map(([n, l], i) => (
            <Reveal key={l} delay={i * 80} className="glass rounded-[2rem] p-7 text-center md:p-9">
              <p className="text-7xl font-semibold tracking-[-0.08em] md:text-8xl">{n}</p>
              <p className="mt-3 text-sm font-semibold text-muted">{l}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="wrap pb-10">
        <Reveal className="mx-auto max-w-3xl text-center"><h2 className="display-lg">What we <span className="muted-i">believe.</span></h2></Reveal>
        <div className="mt-12 grid gap-4 md:grid-cols-3 md:gap-5">
          {VALUES.map((v, i) => (
            <Reveal key={v.t} delay={i * 100} className="glass rounded-[2rem] p-8">
              <h3 className="title-lg">{v.t}</h3>
              <p className="mt-4 text-[16px] leading-7 text-muted">{v.d}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="wrap py-10 md:py-16">
        <Reveal className="glass-dark rounded-[2.4rem] px-6 py-16 text-center md:rounded-[3rem] md:py-24">
          <h2 className="display-lg mx-auto max-w-3xl">Give your next PDF a proper page.</h2>
          <Link to="/login" className="btn btn-light btn-lg mt-10">Get started free →</Link>
        </Reveal>
      </section>
    </PageShell>
  );
}
