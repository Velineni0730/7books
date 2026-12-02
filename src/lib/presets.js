// Themes, fonts and heading presets for the reader — and the one function that turns
// the reader's preferences into CSS variables + classes (the same payload is sent to
// the server so the exported PDF matches what you see).

export const THEMES = {
  book:     { name: "Book",     paper: "#fbf7ef", ink: "#1d1a16", soft: "#6b6358", accent: "#b4553d", outer: ["#6e5a4e", "#2b221d"], dark: false },
  cream:    { name: "Cream",    paper: "#fdf6e3", ink: "#2c1810", soft: "#7a5a45", accent: "#b4553d", outer: ["#e9d6b6", "#c9a977"], dark: false },
  sepia:    { name: "Sepia",    paper: "#f4ede1", ink: "#5c3d1e", soft: "#8a6a47", accent: "#a0522d", outer: ["#d2b389", "#8d6a43"], dark: false },
  forest:   { name: "Forest",   paper: "#f0f4ee", ink: "#1a3020", soft: "#52705a", accent: "#3f7d58", outer: ["#8fb394", "#4b7655"], dark: false },
  midnight: { name: "Midnight", paper: "#1e2235", ink: "#c8d0e8", soft: "#8d97bb", accent: "#8aa4ff", outer: ["#161a2e", "#07080f"], dark: true },
  dark:     { name: "Dark",     paper: "#1f2937", ink: "#f3f4f6", soft: "#9ca3af", accent: "#f0b45b", outer: ["#1b2330", "#0a0e14"], dark: true },
  rose:     { name: "Rose",     paper: "#fff1f3", ink: "#6b1130", soft: "#a4506a", accent: "#e11d63", outer: ["#fbcfd8", "#e79aa9"], dark: false },
};

const SERIF_FALLBACK = "'Noto Serif Devanagari','Noto Serif Telugu','Noto Serif Tamil',Georgia,'Times New Roman',serif";
const SANS_FALLBACK = "'Noto Sans Devanagari','Noto Sans Telugu','Noto Sans Tamil',system-ui,-apple-system,'Segoe UI',sans-serif";

export const FONTS = {
  switzer:   { name: "Switzer",     stack: `'Switzer',${SANS_FALLBACK}`, sample: "Aa" },
  literata:  { name: "Literata",    stack: `'Literata',${SERIF_FALLBACK}` },
  garamond:  { name: "Garamond",    stack: `'EB Garamond',${SERIF_FALLBACK}` },
  lora:      { name: "Lora",        stack: `'Lora',${SERIF_FALLBACK}` },
  atkinson:  { name: "Hyperlegible", stack: `'Atkinson Hyperlegible',${SANS_FALLBACK}` },
  mono:      { name: "Mono",        stack: `'IBM Plex Mono',ui-monospace,Menlo,monospace` },
};
export const MONO_STACK = "'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace";

// h = [h1, h2, h3] in em; sans => headings always use Switzer
export const HEADINGS = {
  modern:    { name: "Modern",    h: [2.5, 1.75, 1.3],  sans: true,  note: "Big, tight, left-aligned" },
  classic:   { name: "Classic",   h: [2.0, 1.45, 1.15], sans: false, note: "Centred chapter titles" },
  editorial: { name: "Editorial", h: [1.5, 1.2, 1.0],   sans: false, note: "Spaced capitals" },
  poster:    { name: "Poster",    h: [3.3, 2.0, 1.4],   sans: true,  note: "Heavy display" },
  minimal:   { name: "Minimal",   h: [1.6, 1.3, 1.1],   sans: false, note: "Quiet and simple" },
};

export const DEFAULT_PREFS = {
  theme: "book",
  font: "literata",
  fontSize: 18,
  lineHeight: 1.65,
  heading: "modern",
  headingScale: 1,
  align: "original",     // original | left | justify
  indent: "original",    // original | book | spaced
  keepIndent: true,
  dropCaps: false,
  chapterBreaks: null,   // null = follow the book's suggestion
  layout: "auto",        // auto | spread | page | scroll
  margin: "normal",      // narrow | normal | wide
  fontColor: null,
  dictLang: null,
};

// ── colour helpers ─────────────────────────────────────────────────────────────
const hex2rgb = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || "");
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const rgb2hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => rgb2hex(hex2rgb(a).map((v, i) => v + (hex2rgb(b)[i] - v) * t));
const sat = (h) => { const c = hex2rgb(h); const mx = Math.max(...c); return mx ? (mx - Math.min(...c)) / mx : 0; };

// "Book" theme: borrow the cover's colours (computed once by the server).
export function bookTheme(colors) {
  const base = THEMES.book;
  if (!colors?.dom || sat(colors.dom) < 0.12) return base;
  const d = colors.dom;
  return {
    ...base,
    paper: mix(d, "#ffffff", 0.9),
    ink: mix(d, "#000000", 0.8),
    soft: mix(d, "#000000", 0.45),
    accent: mix(d, "#000000", 0.18),
    outer: [mix(d, "#000000", 0.42), mix(d, "#000000", 0.8)],
  };
}

export function resolveTheme(key, colors) {
  return key === "book" ? bookTheme(colors) : THEMES[key] || THEMES.cream;
}

// ── the contract shared with the PDF exporter ─────────────────────────────────
export function buildBookStyle(prefs, theme, docStyle = {}) {
  const font = FONTS[prefs.font] || FONTS.literata;
  const head = HEADINGS[prefs.heading] || HEADINGS.modern;
  const ink = prefs.fontColor || theme.ink;
  const scale = prefs.headingScale || 1;
  const indentedDoc = Boolean(docStyle.indentedParas);
  const justify = prefs.align === "justify" || (prefs.align === "original" && docStyle.justified);
  const paraMode =
    prefs.indent === "book" ? "pm-book" : prefs.indent === "spaced" ? "pm-space" : indentedDoc ? "pm-orig-indent" : "pm-space";
  const chapters = prefs.chapterBreaks ?? Boolean(docStyle.chapterBreaks);

  const classes = [
    `hp-${prefs.heading}`,
    paraMode,
    justify ? "al-justify" : "al-left",
    prefs.keepIndent ? "keep-indent" : "",
    prefs.dropCaps ? "dropcaps" : "",
    chapters ? "chapters" : "",
  ].filter(Boolean).join(" ");

  const vars = {
    "--paper": theme.paper,
    "--ink": ink,
    "--ink-soft": theme.soft,
    "--accent": theme.accent,
    "--rule": theme.dark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.16)",
    "--tint": theme.dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.045)",
    "--font": font.stack,
    "--head-font": head.sans ? FONTS.switzer.stack : font.stack,
    "--mono": MONO_STACK,
    "--lh": String(prefs.lineHeight),
    "--h1": `${(head.h[0] * scale).toFixed(2)}em`,
    "--h2": `${(head.h[1] * scale).toFixed(2)}em`,
    "--h3": `${(head.h[2] * scale).toFixed(2)}em`,
  };
  return { classes, vars, chapters };
}
