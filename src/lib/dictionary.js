// Word look-ups via https://freedictionaryapi.com/api/v1/entries/<lang>/<word>
// (Wiktionary data, CC BY-SA 4.0). We try the API straight from the browser and
// fall back to our own /api/dictionary proxy if the browser call fails (CORS/offline).
import { API_URL } from "./api";

const DIRECT = "https://freedictionaryapi.com/api/v1/entries";
const cache = new Map();

const INFLECTION =
  /\b(?:plural|singular|past tense|past participle|present participle|simple past|gerund|participle|comparative|superlative|inflection|alternative (?:form|spelling)|obsolete (?:form|spelling)|misspelling|archaic (?:form|spelling)|form)\b[^.;]*?\bof\s+([\p{L}][\p{L}'’-]*)/iu;

const clean = (s = "") =>
  s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/[\s,;:]+\S*$/, "") + "…" : s);

async function fetchJson(url, signal) {
  const r = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (r.status === 404) return { entries: [] };
  if (!r.ok) throw new Error(`http ${r.status}`);
  return r.json();
}

async function raw(word, lang, signal) {
  const w = encodeURIComponent(word);
  try {
    return await fetchJson(`${DIRECT}/${lang}/${w}`, signal);
  } catch (e) {
    if (e.name === "AbortError") throw e;
    return fetchJson(`${API_URL}/api/dictionary/${lang}/${w}`, signal);
  }
}

// Turn the API's EntriesByLanguageAndWord into one small, readable summary.
function summarise(data) {
  const entries = (data?.entries || []).filter((e) => e.senses?.length);
  if (!entries.length) return null;
  const seen = new Set();
  const meanings = [];
  let ipa = "";
  let totalSenses = 0;
  for (const e of entries) {
    if (!ipa) ipa = e.pronunciations?.find((p) => p.type === "ipa")?.text || "";
    totalSenses += e.senses.length;
    if (seen.has(e.partOfSpeech) || meanings.length >= 2) continue;
    // first sense with a definition (skip empty parents, dive into subsenses if needed)
    const flat = [];
    const walk = (s) => { flat.push(s); (s.subsenses || []).forEach(walk); };
    e.senses.forEach(walk);
    const sense = flat.find((s) => clean(s.definition).length > 2);
    if (!sense) continue;
    seen.add(e.partOfSpeech);
    const example =
      clean(sense.examples?.[0] || "") || clean(sense.quotes?.[0]?.text || "") ||
      clean(flat.find((s) => s.examples?.length)?.examples[0] || "");
    meanings.push({
      pos: e.partOfSpeech,
      definition: clean(sense.definition),
      example,
      tags: (sense.tags || []).slice(0, 2),
      synonyms: (sense.synonyms?.length ? sense.synonyms : e.synonyms || []).slice(0, 4),
    });
  }
  if (!meanings.length) return null;
  return { ipa, meanings, totalSenses, url: data.source?.url };
}

export function tidyWord(text) {
  return text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/\s+/g, " ").trim();
}

export async function lookup(rawWord, lang = "en", signal) {
  const word = tidyWord(rawWord);
  const key = `${lang}:${word.toLowerCase()}`;
  if (cache.has(key)) return cache.get(key);

  let data = await raw(word, lang, signal);
  let summary = summarise(data);
  if (!summary && word !== word.toLowerCase()) {
    data = await raw(word.toLowerCase(), lang, signal);
    summary = summarise(data);
  }
  if (!summary && /^[\p{L}'’-]+$/u.test(word) && word.length > 3 && !word.includes(" ")) {
    // very light stemming for forms the dictionary may not list (e.g. "wanderings")
    for (const stem of [word.replace(/'s$/i, ""), word.replace(/s$/i, ""), word.replace(/(ed|ing)$/i, "")]) {
      if (stem && stem.length > 2 && stem.toLowerCase() !== word.toLowerCase()) {
        const d = await raw(stem.toLowerCase(), lang, signal);
        summary = summarise(d);
        if (summary) { summary.via = stem; break; }
      }
    }
  }

  let result;
  if (!summary) {
    result = { word, found: false };
  } else {
    // "plural of dog", "past tense of run" … → also show the base word's meaning
    let lemma = null;
    const first = summary.meanings[0];
    const m = INFLECTION.exec(first.definition);
    if (m && m[1].toLowerCase() !== word.toLowerCase()) {
      try {
        const base = summarise(await raw(m[1].toLowerCase(), lang, signal));
        if (base) lemma = { word: m[1], ...base.meanings[0], ipa: base.ipa };
      } catch (e) { if (e.name === "AbortError") throw e; }
    }
    result = { word, found: true, lang, ...summary, lemma };
  }
  cache.set(key, result);
  return result;
}

// "Tricky" words get their example sentence up front.
export function isTricky(r) {
  if (!r?.found) return false;
  const m = r.lemma || r.meanings[0];
  return r.word.length >= 8 || m.definition.split(" ").length >= 13 || r.totalSenses >= 4;
}

export const shortDef = (s, n = 190) => clip(s, n);
