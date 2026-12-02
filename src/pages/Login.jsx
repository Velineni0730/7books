import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import PageShell from "../components/PageShell";
import { API_URL, friendlyNetworkError } from "../lib/api";

export default function Login() {
  const nav = useNavigate();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function post(endpoint) {
    const r = await fetch(`${API_URL}${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), password }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "Something went wrong");
    return data;
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (mode === "register" && password.length < 6) return setError("Use at least 6 characters for your password.");
    setBusy(true);
    try {
      if (mode === "register") await post("/api/auth/register");
      const data = await post("/api/auth/login");
      localStorage.setItem("7books_token", data.token);
      localStorage.setItem("7books_userId", data.userId);
      localStorage.setItem("7books_userEmail", email.trim());
      nav("/dashboard");
    } catch (err) {
      setError(friendlyNetworkError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell footer={false}>
      <section className="wrap pb-16">
        <div className="mx-auto grid max-w-6xl items-stretch gap-5 lg:grid-cols-[1.1fr_1fr] lg:gap-6">
          <div className="relative hidden overflow-hidden rounded-[2.4rem] bg-[#14161b] p-12 text-white lg:flex lg:flex-col lg:justify-between">
            <div className="pointer-events-none absolute -left-16 -top-16 h-72 w-72 rounded-full bg-[#f2b7a4]/30 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-20 -right-10 h-80 w-80 rounded-full bg-[#b4553d]/35 blur-3xl" />
            <p className="relative text-[11px] font-bold uppercase tracking-[0.22em] text-white/55">Your reading room</p>
            <div className="relative">
              <h2 className="display-md !text-[3.4rem] !leading-[0.98]">Pick up <br />where you <span className="font-medium italic text-[#f2b7a4]">left off.</span></h2>
              <p className="mt-6 max-w-sm text-lg leading-7 text-white/65">Your library, your themes and your place in every book — saved and waiting.</p>
            </div>
            <div className="glass-dark relative rounded-2xl p-5 text-[15px] leading-6 text-white/80">
              <b className="text-white">luminous</b> <span className="text-white/50">adj.</span> Emitting or reflecting light; shining brightly.
            </div>
          </div>

          <div className="glass-strong rounded-[2.4rem] p-6 sm:p-10 md:p-12">
            <div className="grid grid-cols-2 gap-1 rounded-full bg-black/[0.06] p-1">
              {[["login", "Log in"], ["register", "Sign up"]].map(([m, l]) => (
                <button key={m} onClick={() => { setMode(m); setError(""); }} className={`rounded-full py-3 text-[15px] font-semibold transition-all ${mode === m ? "bg-white shadow-[0_6px_18px_-8px_rgba(0,0,0,.4)]" : "text-muted hover:text-ink"}`}>{l}</button>
              ))}
            </div>
            <h1 className="display-md mt-9">{mode === "login" ? "Welcome back." : "Make your library."}</h1>
            <p className="mt-3 text-[16px] text-muted">{mode === "login" ? "Log in to open your books." : "Free. Takes ten seconds."}</p>

            <form onSubmit={submit} className="mt-8 space-y-4">
              <label className="block"><span className="mb-2 block text-[13px] font-semibold">Email</span>
                <input className="field" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label className="block"><span className="mb-2 block text-[13px] font-semibold">Password</span>
                <div className="relative">
                  <input className="field !pr-20" type={show ? "text" : "password"} required autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full px-3 py-1.5 text-xs font-bold text-muted hover:bg-black/5 hover:text-ink">{show ? "Hide" : "Show"}</button>
                </div></label>
              {error && <p role="alert" className="rounded-2xl bg-red-50/90 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
              <button className="btn btn-ink btn-lg w-full" disabled={busy}>
                {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : mode === "login" ? "Log in" : "Create account"}
              </button>
            </form>
            <p className="mt-8 text-center text-sm text-muted"><Link to="/" className="font-semibold underline underline-offset-2 hover:text-ink">← Back to home</Link></p>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
