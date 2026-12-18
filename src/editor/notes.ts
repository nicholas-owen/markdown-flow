/**
 * Notes are HTML comments marked as the app's own, `<!-- mf-note: like this -->`: hidden by
 * anything that displays Markdown, left out of exports, and not counted as words. Any other
 * comment, `<!-- prettier-ignore -->` say, is ordinary HTML and is left as it is.
 */

/** What starts a note, after the `<!--` and any space. */
export const NOTE_MARK = "mf-note:";

const NOTE = /^\s*<!--\s*mf-note:((?:(?!-->)[\s\S])*)-->\s*$/;

/** Whether a piece of raw HTML is one note and nothing else. */
export const isNote = (html: string) => NOTE.test(html);

/** The text of a note, or "" for anything that is not one. */
export const noteText = (html: string) => NOTE.exec(html)?.[1].trim() ?? "";

/** An empty note, and where the cursor goes in it to start typing. */
export const EMPTY_NOTE = `<!-- ${NOTE_MARK}  -->`;
export const EMPTY_NOTE_CURSOR = `<!-- ${NOTE_MARK} `.length;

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
  return `<!-- ${NOTE_MARK} ${t} -->`;
}

/** Fenced code, then inline code, then a comment: only the last can be a note. */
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
    if (!isNote(m[0])) continue;
    for (; counted < m.index; counted++) if (md[counted] === "\n") line++;
    const text = noteText(m[0]);
    const nth = seen.get(text) ?? 0;
    seen.set(text, nth + 1);
    found.push({ line, text, nth });
  }
  return found;
}

/**
 * The Markdown without its notes, or any other comment, since nothing shows those either.
 * Comments written inside code are code, and stay.
 */
export function stripNotes(md: string): string {
  return md.replace(PARTS, (all) => (all.startsWith("<!--") ? " " : all));
}
