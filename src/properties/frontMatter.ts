/**
 * YAML front matter: the `---` block at the very top of a note. It is metadata, so the visual
 * editor works on the body only and the properties panel edits the block.
 */
export interface FrontMatter {
  /** The whole block as written, delimiters and the line break after them included. "" if none. */
  raw: string;
  /** The YAML between the delimiters, or null when the note has no front matter. */
  yaml: string | null;
  /** Everything after the block. */
  body: string;
}

const BLOCK = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
// A line of a YAML mapping: "key:", "key: value", a comment, a list item, or an indented continuation.
const YAML_LINE = /^(?:\s*#.*|\s+\S.*|[^\s:#][^:]*:(?:\s.*)?|-(?:\s.*)?|)$/;

/** Splits a note into its front matter and body. Two horizontal rules are not front matter. */
export function splitFrontMatter(text: string): FrontMatter {
  const m = BLOCK.exec(text);
  if (!m) return { raw: "", yaml: null, body: text };
  const yaml = m[1] ?? "";
  if (!yaml.split(/\r?\n/).every((l) => YAML_LINE.test(l))) return { raw: "", yaml: null, body: text };
  return { raw: m[0], yaml, body: text.slice(m[0].length) };
}

/** Wraps YAML back into a front matter block, using the given line ending. Empty YAML: no block. */
export function buildFrontMatter(yaml: string, eol = "\n"): string {
  const trimmed = yaml.replace(/\s+$/, "");
  if (!trimmed) return "";
  return `---${eol}${trimmed.replace(/\r?\n/g, eol)}${eol}---${eol}`;
}
