import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="wrap pb-8 pt-10">
      <div className="glass rounded-[2rem] px-6 py-8 md:px-10 md:py-10">
        <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-3xl font-semibold tracking-[-0.06em] md:text-4xl">7books</p>
            <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
              Your books. Your pace. Your space. Turn any PDF into something you actually want to read.
            </p>
          </div>
          <nav className="flex flex-wrap gap-x-8 gap-y-3 text-[15px] font-semibold text-ink-soft">
            <Link to="/samples" className="hover:text-ink">Samples</Link>
            <Link to="/dashboard" className="hover:text-ink">My Library</Link>
            <Link to="/about" className="hover:text-ink">About</Link>
            <Link to="/login" className="hover:text-ink">Log in</Link>
          </nav>
        </div>
        <div className="mt-8 flex flex-col gap-2 border-t border-black/[0.07] pt-5 text-xs text-muted md:flex-row md:justify-between">
          <span>© {new Date().getFullYear()} 7books. A quieter way to read.</span>
          <span>
            Word meanings from{" "}
            <a className="underline underline-offset-2 hover:text-ink" href="https://freedictionaryapi.com" target="_blank" rel="noreferrer">
              Free Dictionary API
            </a>{" "}
            · Wiktionary, CC BY-SA 4.0
          </span>
        </div>
      </div>
    </footer>
  );
}
