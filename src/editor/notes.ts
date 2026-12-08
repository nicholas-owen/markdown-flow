/**
 * Notes are ordinary HTML comments, `<!-- like this -->`: hidden by anything that displays
 * Markdown, left out of exports, and not counted as words.
 */

/** Whether a piece of raw HTML is one comment and nothing else. */
export const isNote = (html: string) => /^\s*<!--(?:(?!-->)[\s\S])*-->\s*$/.test(html);

export const noteText = (html: string) => html.trim().slice(4, -3).trim();

export interface NotePlace {
  /** The note is a paragraph by itself, so it can run over several lines. */
  alone: boolean;
  inTable: boolean;
}

/** The comment to write for some note text. */
export function noteHtml(text: string, { alone, inTable }: NotePlace): string {
  // "-->" would end the comment early.
  let t = text.replace(/\r\n?/g, "\n").replace(/-->/g, "-- >").trim();
  // Beside other text a new line could start a list or end the paragraph, and in a table the
  // row is one line with "|" between its cells.
  if (!alone || inTable) t = t.replace(/\s+/g, " ");
  if (inTable) t = t.replace(/\|/g, "/");
  return `<!-- ${t} -->`;
}

/** Fenced code, then inline code, then a comment: only the last is a note. */
const PARTS = /(^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[^\n]*$|(?![\s\S])))|(`+)(?:(?!\3)[\s\S])+?\3|<!--[\s\S]*?-->/gm;

export interface FoundNote {
  /** Line the note starts on, from 0. */
  line: number;
  text: string;
  /** Which of the notes with this same text it is, from 0. */
  nth: number;
}

/** The notes in a document, in order. */
export function listNotes(md: string): FoundNote[] {
  const found: FoundNote[] = [];
  let line = 0;
  let counted = 0;
  const seen = new Map<string, number>();
  for (const m of md.matchAll(PARTS)) {
    if (!m[0].startsWith("<!--")) continue;
    for (; counted < m.index; counted++) if (md[counted] === "\n") line++;
    const text = noteText(m[0]);
    const nth = seen.get(text) ?? 0;
    seen.set(text, nth + 1);
    found.push({ line, text, nth });
  }
  return found;
}

/** The Markdown without its notes. Comments written inside code are code, and stay. */
export function stripNotes(md: string): string {
  return md.replace(PARTS, (all) => (all.startsWith("<!--") ? " " : all));
}
