import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

const LINKS = [
  { to: "/samples", label: "Samples" },
  { to: "/dashboard", label: "My Library", protected: true },
  { to: "/about", label: "About" },
];

export default function Navbar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [auth, setAuth] = useState({ in: false, name: "" });
  const [menu, setMenu] = useState(false);
  const [account, setAccount] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const accRef = useRef(null);

  useEffect(() => {
    const email = localStorage.getItem("7books_userEmail");
    setAuth({ in: Boolean(localStorage.getItem("7books_token")), name: email ? email.split("@")[0] : "" });
    setMenu(false);
    setAccount(false);
  }, [pathname]);

  useEffect(() => {
    const onDown = (e) => { if (accRef.current && !accRef.current.contains(e.target)) setAccount(false); };
    const onKey = (e) => { if (e.key === "Escape") { setAccount(false); setMenu(false); } };
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const guard = (e, l) => {
    if (l.protected && !auth.in) { e.preventDefault(); navigate("/login"); }
  };
  const logout = () => {
    ["7books_token", "7books_userId", "7books_userEmail"].forEach((k) => localStorage.removeItem(k));
    setAuth({ in: false, name: "" });
    navigate("/");
  };

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 md:px-6 md:pt-4">
      <nav
        className={`wrap !px-3 md:!px-4 glass flex h-[3.9rem] items-center rounded-full transition-all duration-500 md:h-[4.2rem] ${
          scrolled ? "!bg-white/70 shadow-[0_18px_50px_-20px_rgba(100,50,30,0.4)]" : ""
        }`}
        style={{ maxWidth: 1180 }}
      >
        <Link to="/" className="flex items-baseline pl-3 md:pl-4" aria-label="7books home">
          <span className="text-[1.65rem] font-semibold tracking-[-0.065em] md:text-[1.85rem]">7books</span>
        </Link>

        <div className="mx-auto hidden items-center gap-1 md:flex">
          {LINKS.map((l) => {
            const active = pathname === l.to;
            return (
              <Link
                key={l.to}
                to={l.to}
                onClick={(e) => guard(e, l)}
                className={`rounded-full px-5 py-2.5 text-[15px] font-semibold tracking-[-0.01em] transition-all ${
                  active ? "bg-white/85 text-ink shadow-[0_6px_18px_-8px_rgba(100,50,30,0.4)]" : "text-ink-soft hover:bg-white/50 hover:text-ink"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </div>

        <div ref={accRef} className="relative ml-auto hidden items-center gap-2 md:flex">
          {auth.in ? (
            <>
              <button onClick={() => setAccount((v) => !v)} className="btn btn-ink btn-sm !h-11 gap-2.5 !pl-2 !pr-4" aria-expanded={account}>
                <span className="grid h-7 w-7 place-items-center rounded-full bg-white/15 text-xs font-bold uppercase">{(auth.name || "u")[0]}</span>
                <span className="max-w-[110px] truncate capitalize">{auth.name || "Account"}</span>
              </button>
              {account && (
                <div className="glass-strong pop-in absolute right-0 top-full mt-3 w-56 overflow-hidden rounded-3xl p-2">
                  <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Signed in</p>
                  <p className="truncate px-3 pb-2 text-sm font-semibold">{auth.name}</p>
                  <Link to="/dashboard" className="block rounded-2xl px-3 py-2.5 text-sm font-semibold hover:bg-white/70">My Library</Link>
                  <button onClick={logout} className="block w-full rounded-2xl px-3 py-2.5 text-left text-sm font-semibold text-red-600 hover:bg-red-50/80">Log out</button>
                </div>
              )}
            </>
          ) : (
            <>
              <Link to="/login" className="rounded-full px-4 py-2.5 text-[15px] font-semibold text-ink-soft hover:text-ink">Log in</Link>
              <Link to="/login" className="btn btn-ink btn-sm !h-11 !px-5 !text-[14px]">Get started</Link>
            </>
          )}
        </div>

        <button
          onClick={() => setMenu((v) => !v)}
          aria-label={menu ? "Close menu" : "Open menu"}
          aria-expanded={menu}
          className="glass-chip ml-auto grid h-11 w-11 place-items-center rounded-full md:hidden"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {menu ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 8h16M4 16h16" />}
          </svg>
        </button>
      </nav>

      {menu && (
        <div className="glass-strong pop-in mx-auto mt-2 max-w-[1180px] rounded-[2rem] p-3 md:hidden">
          {LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              onClick={(e) => guard(e, l)}
              className={`flex items-center justify-between rounded-2xl px-5 py-4 text-lg font-semibold tracking-[-0.02em] ${pathname === l.to ? "bg-white/80" : "hover:bg-white/50"}`}
            >
              {l.label}<span className="text-muted">→</span>
            </Link>
          ))}
          <div className="mt-2 border-t border-black/[0.06] p-2">
            {auth.in ? (
              <button onClick={logout} className="w-full rounded-2xl px-4 py-3.5 text-left text-base font-semibold text-red-600 hover:bg-red-50/70">Log out ({auth.name})</button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link to="/login" className="btn btn-glass">Log in</Link>
                <Link to="/login" className="btn btn-ink">Get started</Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
