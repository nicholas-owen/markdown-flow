/** Finds the words in a piece of text that are worth checking for spelling. */
export interface Word { word: string; from: number; to: number }

/**
 * Stand in for what is not writing, so positions stay true. A word touching code is taken as
 * part of it, as in `Map`s; one touching anything else (a footnote, a tag) is checked as usual.
 */
export const CODE = "\uE000";
export const GAP = "\uFFFC";

const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;

/** Addresses, names of things and markup: never words, even where parts of them look like it. */
const SKIP = new RegExp([
  "[a-z][a-z\\d+.-]*://\\S+", // web and other addresses
  "www\\.\\S+",
  "[^\\s@]+@[^\\s@]+\\.[^\\s@]+", // e-mail
  "[a-z]:[\\\\/]\\S*", // C:\folder
  "[\\w.~-]*(?:/[\\w.-]+){2,}/?", // a/b/c
  "[\\p{L}\\p{N}_-]+(?:\\.[\\p{L}\\p{N}_-]+)+", // notes.md, app.config.ts
  "[@#][\\p{L}\\p{N}_][\\p{L}\\p{N}_/-]*", // @someone, #tag
  "&#?\\w+;", // &nbsp;
  "\\[\\^[^\\]\\s]+\\]", // [^footnote]
].join("|"), "giu");

/** Beginnings that are written before a hyphen but are not words by themselves. */
const PREFIXES = new Set(["anti", "bi", "co", "de", "eco", "infra", "inter", "intra", "micro", "mis", "multi", "neo", "non", "poly", "pre", "proto", "pseudo", "re", "semi", "socio", "sub", "tri", "ultra", "un"]);

const blank = (m: string) => GAP.repeat(m.length);
const LATIN = /^[\p{Script=Latin}\p{M}'’]+$/u;
/** Touching one of these makes a word part of a name or a code, as in `file_name` or `h264`. */
const JOINED = /[\p{N}_\uE000]/u;

/** `text` with every match of `pattern` blanked out, the same length as before. */
export const without = (text: string, pattern: RegExp): string => text.replace(pattern, blank);

export function wordsIn(text: string): Word[] {
  const found: Word[] = [];
  const clean = without(text, SKIP);
  for (const m of clean.matchAll(WORD)) {
    const word = m[0], from = m.index, to = from + word.length;
    if (word.length < 2 || !LATIN.test(word)) continue;
    if (JOINED.test(clean[from - 1] ?? " ") || JOINED.test(clean[to] ?? " ")) continue;
    if (/\p{Lu}/u.test(word.slice(1))) continue; // NASA, PDFs, iPhone, camelCase
    if (clean[to] === "-" && PREFIXES.has(word.toLowerCase())) continue; // non-stick
    found.push({ word, from, to });
  }
  return found;
}

/** A word as the dictionary has it: a plain apostrophe, and accents as part of their letter. */
export const plainWord = (word: string): string => word.normalize("NFC").replace(/’/g, "'");
