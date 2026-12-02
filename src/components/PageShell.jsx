import Navbar from "./Navbar";
import Footer from "./Footer";

export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="orb a" /><div className="orb b" /><div className="orb c" /><div className="orb d" />
      <div className="grain" />
    </div>
  );
}

// Every marketing/app page lives in this shell: same backdrop, same nav, same footer.
export default function PageShell({ children, footer = true }) {
  return (
    <div className="relative min-h-screen font-switzer text-ink">
      <Backdrop />
      <Navbar />
      <main className="pt-28 md:pt-36">{children}</main>
      {footer && <Footer />}
    </div>
  );
}
