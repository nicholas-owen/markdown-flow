/**
 * Mapping a selection between the Markdown source and the rendered page.
 *
 * The two panes show the same words but not the same characters: the source has `**`, `#`,
 * `[](...)` and so on. Both sides are reduced to "plain" text with all markers and
 * whitespace removed, which is comparable, and each plain character remembers where it
 * came from so a match can be turned back into a range.
 */

export interface SelItem {
  /** Which top-level block (heading, paragraph, list, ...) the selection touches. */
  index: number;
  /** The selected part of that block, as plain text. */
  text: string;
  /** Roughly where in the block it starts, 0 to 1. Breaks ties between repeated words. */
  rel: number;
  /** Where in the whole document it is, 0 to 1. Used to find it when block numbers disagree. */
  pos: number;
  /** The whole block is selected. */
  whole: boolean;
}

/** The line (or rendered paragraph, list item, heading...) the cursor is on, as plain text. */
export interface LineTarget {
  /** Top-level block it sits in (a hint: the two panes may count blocks differently). */
  index: number;
  text: string;
  /** Where in the whole document it is, 0 to 1. */
  pos: number;
}

/** Indices 0..count-1 in order of distance from `center`: center, then either side. */
export function* outward(center: number, count: number): Generator<number> {
  if (count <= 0) return;
  const c = Math.min(Math.max(center, 0), count - 1);
  yield c;
  for (let d = 1; d < count; d++) {
    if (c - d >= 0) yield c - d;
    if (c + d < count) yield c + d;
  }
}

export interface PlainSource {
  plain: string;
  /** map[i] is the index in the original text of plain character i. */
  map: number[];
}

const LINE_PREFIX = /^(?:\s{0,3}(?:>\s?)+|\s*#{1,6}\s+|\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/;
const isWord = (c: string | undefined) => !!c && /[A-Za-z0-9]/.test(c);

/** Markdown source to plain text: no markers, no whitespace, remembering source positions. */
export function plainWithMap(src: string): PlainSource {
  const plain: string[] = [];
  const map: number[] = [];
  let offset = 0;

  for (const line of src.split("\n")) {
    const start = offset;
    offset += line.length + 1;
    if (/^\s*(```|~~~)/.test(line)) continue;                       // fence line
    if (/^\s*\|?[\s:|-]+$/.test(line) && line.includes("-") && line.includes("|")) continue; // table rule

    let pos = 0;
    for (;;) {                                                        // block markers, even nested
      const m = LINE_PREFIX.exec(line.slice(pos));
      if (!m || !m[0].length) break;
      pos += m[0].length;
    }

    let linkTextEnd = -1, linkEnd = -1;
    for (let i = pos; i < line.length; i++) {
      const ch = line[i];
      if (i === linkTextEnd) { i = linkEnd - 1; linkTextEnd = linkEnd = -1; continue; } // skip "](url)"
      // Notes show as a mark with no text of their own. Other comments show as written.
      if (ch === "<" && /^<!--\s*mf-note:/.test(line.slice(i)) && line.indexOf("-->", i) > i) { i = line.indexOf("-->", i) + 2; continue; }
      if (ch === "\\" && i + 1 < line.length) { i++; plain.push(line[i]); map.push(start + i); continue; }
      if (ch === "`" || ch === "*" || ch === "~" || ch === "|") continue;
      if (ch === "_" && !(isWord(line[i - 1]) && isWord(line[i + 1]))) continue;
      if (ch === "!" && line[i + 1] === "[") continue;
      if (ch === "[") {
        const m = /^\[([^\]]*)\]\(([^)]*)\)/.exec(line.slice(i));
        if (m) { linkTextEnd = i + 1 + m[1].length; linkEnd = i + m[0].length; continue; }
      }
      if (/\s/.test(ch)) continue;
      plain.push(ch);
      map.push(start + i);
    }
  }
  return { plain: plain.join(""), map };
}

/** Index of the occurrence of `needle` nearest to `rel` (0 to 1) along `hay`, or -1. */
export function findNear(hay: string, needle: string, rel: number): number {
  if (!needle) return -1;
  const target = rel * hay.length;
  let best = -1;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    if (best < 0 || Math.abs(i - target) < Math.abs(best - target)) best = i;
  }
  return best;
}
