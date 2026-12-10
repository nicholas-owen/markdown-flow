/** Reading and changing a flowchart shape: the text inside it, and which shape it is. */
import { mask } from "./mermaidLinks";

const OTHER = /^\s*(%%|flowchart\b|graph\b|subgraph\b|end\b|direction\b|style\b|linkStyle\b|classDef\b|class\b|click\b|accTitle\b|accDescr\b|---)/;
const STYLING = /^\s*(style|linkStyle|classDef|class|click)\b/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Shape brackets, longest first: stadium, subroutine, database, circle, hexagon and the rest. */
const SHAPES: [string, string[]][] = [
  ["(((", [")))"]], ["([", ["])"]], ["[[", ["]]"]], ["[(", [")]"]], ["((", ["))"]], ["{{", ["}}"]],
  ["[/", ["/]", "\\]"]], ["[\\", ["\\]", "/]"]], ["[", ["]"]], ["(", [")"]], ["{", ["}"]], [">", ["]"]],
];

interface Definition {
  line: number;
  /** Where the text sits, inside the brackets. */
  from: number;
  to: number;
  text: string;
  /** The opening bracket, and where the whole shape ends. */
  open: string;
  end: number;
}

/** Every place the shape is written with text, such as "B{Ready?}": where that text sits. */
function definitions(lines: string[], id: string): Definition[] {
  const found: Definition[] = [];
  const at = new RegExp(`(?<![\\p{L}\\p{N}_]|[\\p{L}\\p{N}_]-)${escapeRe(id)}(?=[\\[({>])`, "gu");
  lines.forEach((raw, line) => {
    if (OTHER.test(raw)) return;
    const masked = mask(raw);
    for (const m of masked.matchAll(at)) {
      const start = m.index + id.length;
      const rest = raw.slice(start);
      const shape = SHAPES.find(([open]) => rest.startsWith(open));
      if (!shape) continue;
      const [open, closes] = shape;
      // The shape ends at the first closing bracket that is not inside its own text.
      const outer = open === ">" ? raw.indexOf("]", start) : start + masked.slice(start).search(/[\])}]/);
      if (outer < start) continue;
      const whole = raw.slice(start, outer + 1);
      const close = closes.find((c) => whole.endsWith(c));
      if (!close) continue;
      const from = start + open.length;
      const to = outer + 1 - close.length;
      found.push({ line, from, to, text: raw.slice(from, to), open, end: outer + 1 });
    }
  });
  return found;
}

const unquote = (t: string) => t.trim().replace(/^"([\s\S]*)"$/, "$1").replace(/#quot;/g, '"').trim();

/** What the shape shows: its text, or its id if it was never given any. */
export function getShapeText(code: string, id: string): string {
  const last = definitions(code.split("\n"), id).pop();
  return last ? unquote(last.text) : id;
}

/** Text as Mermaid accepts it inside a shape: quoted when it holds punctuation it would read. */
function asLabel(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return '" "';
  return /^[\p{L}\p{N} .,?!'_+-]+$/u.test(clean) ? clean : `"${clean.replace(/"/g, "#quot;")}"`;
}

export function setShapeText(code: string, id: string, text: string): string {
  const lines = code.split("\n");
  const found = definitions(lines, id);
  const label = asLabel(text);
  if (found.length) {
    // Right to left, so earlier positions on the same line stay true.
    for (const d of found.reverse()) lines[d.line] = lines[d.line].slice(0, d.from) + label + lines[d.line].slice(d.to);
    return lines.join("\n");
  }
  // Never given text: define it once, after the connectors and above any styling.
  let at = lines.length;
  while (at > 0 && (!lines[at - 1].trim() || STYLING.test(lines[at - 1]))) at--;
  const body = lines.slice(1).find((l) => l.trim() && /^[ \t]+/.test(l));
  lines.splice(at, 0, `${body ? /^[ \t]+/.exec(body)![0] : "    "}${id}[${label}]`);
  return lines.join("\n");
}

/**
 * A block diagram's text. Block labels are always quoted, and a block never given text gets
 * brackets where it is first named, so no new block line is added.
 */
export function setBlockText(code: string, id: string, text: string): string {
  const lines = code.split("\n");
  const label = `"${text.replace(/\s+/g, " ").trim().replace(/"/g, "#quot;") || " "}"`;
  const found = definitions(lines, id);
  if (found.length) {
    for (const d of found.reverse()) lines[d.line] = lines[d.line].slice(0, d.from) + label + lines[d.line].slice(d.to);
    return lines.join("\n");
  }
  const bare = new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRe(id)}(?![\\p{L}\\p{N}_[({>])`, "u");
  for (let i = 1; i < lines.length; i++) {
    if (OTHER.test(lines[i])) continue;
    const m = bare.exec(mask(lines[i]));
    if (!m) continue;
    const at = m.index + id.length;
    lines[i] = `${lines[i].slice(0, at)}[${label}]${lines[i].slice(at)}`;
    return lines.join("\n");
  }
  return code;
}

/** The shapes on offer, with the brackets Mermaid writes each one with. */
export const SHAPE_KINDS = [
  { key: "rect", name: "Rectangle", open: "[", close: "]" },
  { key: "round", name: "Rounded", open: "(", close: ")" },
  { key: "stadium", name: "Pill", open: "([", close: "])" },
  { key: "diamond", name: "Diamond", open: "{", close: "}" },
  { key: "circle", name: "Circle", open: "((", close: "))" },
  { key: "database", name: "Database", open: "[(", close: ")]" },
  { key: "subroutine", name: "Subroutine", open: "[[", close: "]]" },
  { key: "hexagon", name: "Hexagon", open: "{{", close: "}}" },
  { key: "slant", name: "Parallelogram", open: "[/", close: "/]" },
  { key: "flag", name: "Flag", open: ">", close: "]" },
] as const;

export type ShapeKey = (typeof SHAPE_KINDS)[number]["key"];

/** Which shape the node is drawn as; null for one that is not in the list. */
export function getShape(code: string, id: string): ShapeKey | null {
  const last = definitions(code.split("\n"), id).pop();
  if (!last) return "rect"; // never given brackets
  return SHAPE_KINDS.find((s) => s.open === last.open)?.key ?? null;
}

/** Redraws the node as another shape, keeping its text. */
export function setShape(code: string, id: string, key: ShapeKey): string {
  const kind = SHAPE_KINDS.find((s) => s.key === key)!;
  const lines = code.split("\n");
  if (!definitions(lines, id).length) {
    if (key === "rect") return code;
    return setShape(setShapeText(code, id, id), id, key); // give it brackets first
  }
  for (const d of definitions(lines, id).reverse()) {
    const line = lines[d.line];
    lines[d.line] = line.slice(0, d.from - d.open.length) + kind.open + d.text + kind.close + line.slice(d.end);
  }
  return lines.join("\n");
}
