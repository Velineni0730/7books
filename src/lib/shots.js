import cream from "../assets/images/cream_1.webp";
import rose from "../assets/images/rose_2.webp";
import dark3 from "../assets/images/dark_3.webp";
import dark4 from "../assets/images/dark_4.webp";
import dark5 from "../assets/images/dark_5.webp";
import forest from "../assets/images/forest_6.webp";
import sepia from "../assets/images/sepia_7.webp";

// Screenshots of the reading room, one per theme.
export const SHOTS = [
  { key: "cream", theme: "Cream", src: cream, alt: "Cream theme — cover spread", title: "The cover spread", text: "Open a book and it opens like one — cover art on the right, the first page waiting on the left.", dot: "#fdf6e3" },
  { key: "rose", theme: "Rose", src: rose, alt: "Rose theme — table of contents", title: "A contents page that works", text: "Chapters are detected from the PDF’s real structure, so every title becomes a place you can jump to.", dot: "#f9c9d4" },
  { key: "dark", theme: "Dark", src: dark3, alt: "Dark theme — two-page spread", title: "Evenings, sorted", text: "Two pages side by side, easy on the eyes. Paragraphs, quotes and indentation stay exactly as the author set them.", dot: "#1f2937" },
  { key: "dark-panel", theme: "Settings", src: dark4, alt: "Dark theme — typography panel", title: "Every dial in one panel", text: "Themes, typefaces, size, spacing, heading styles. Change anything and the whole book re-flows live.", dot: "#374151" },
  { key: "midnight", theme: "Midnight", src: dark5, alt: "Midnight theme — chapter page", title: "Chapter openings, done properly", text: "Big, confident headings with the content untouched underneath.", dot: "#1e2235" },
  { key: "forest", theme: "Forest", src: forest, alt: "Forest theme with customise panel", title: "Calm, green, focused", text: "A softer palette for long sessions — and a customise sheet that never leaves the page.", dot: "#9bc4a3" },
  { key: "sepia", theme: "Sepia", src: sepia, alt: "Sepia theme — single page", title: "Warm paper, quiet mind", text: "The classic single-page layout in sepia: the closest thing to a well-loved paperback.", dot: "#d9b98b" },
];
