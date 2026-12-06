export interface Heading {
  level: number;
  text: string;
  /** 0-based line in the source where the heading starts. */
  line: number;
  /** Position among all headings, in document order. */
  index: number;
}

const ATX = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;

/** Headings of a Markdown document (ATX `#` and setext), ignoring fenced code. */
export function extractHeadings(text: string): Heading[] {
  const lines = text.split(/\r?\n/);
  const out: Heading[] = [];
  let fence: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = FENCE.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      continue;
    }
    if (f) { fence = f[1]; continue; }

    const atx = ATX.exec(line);
    if (atx) {
      out.push({ level: atx[1].length, text: atx[2].trim(), line: i, index: out.length });
      continue;
    }
    // Setext: a plain text line underlined with === (h1) or --- (h2).
    const next = lines[i + 1];
    if (
      next !== undefined && line.trim() !== "" && SETEXT.test(next) &&
      !/^\s*([-*+]|\d+[.)])\s/.test(line) && !/^\s*>/.test(line) &&
      (i === 0 || lines[i - 1].trim() === "")
    ) {
      out.push({ level: next.trim()[0] === "=" ? 1 : 2, text: line.trim(), line: i, index: out.length });
      i++;
    }
  }
  return out;
}
