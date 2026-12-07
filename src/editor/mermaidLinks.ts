/**
 * Adding and removing flowchart connectors in Mermaid source. Mermaid numbers connectors by
 * their order in the source, and `linkStyle` uses those numbers, so both operations keep the
 * numbering (and therefore every connector's colour) correct.
 */

/** Lines that are not connector statements, whatever they contain. */
const OTHER = /^\s*(%%|flowchart\b|graph\b|subgraph\b|end\b|direction\b|style\b|linkStyle\b|classDef\b|class\b|click\b|accTitle\b|accDescr\b|---)/;
/** Styling statements, which new connectors are written above. */
const STYLING = /^\s*(style|linkStyle|classDef|class|click)\b/;

/**
 * A connector between two shapes: either with its text in the middle ("-- Yes -->") or a plain
 * arrow with an optional "|label|".
 */
const LINK = new RegExp(
  "\\s*(?:" +
    "(?:<|(?<=\\s)[xo])?(?:--|==|-\\.)\\s+(?:(?!--|==|\\.-)[^|])+?\\s*(?:-{2,}[>xo]?|={2,}[>xo]?|\\.+-[>xo]?)" +
    "|(?:<|(?<=\\s)[xo])?(?:-\\.+-[>xo]?|-{2,}[>xo]?|={2,}[>xo]?|~{3,})(?:\\s*\\|[^|]*\\|)?" +
  ")\\s*",
  "g",
);

/** Hides the insides of brackets, quotes and |labels| so arrows written there are not seen. */
export function mask(line: string): string {
  let out = "";
  let depth = 0;
  let quote = false;
  let pipe = false;
  for (const c of line) {
    if (quote) { quote = c !== '"'; out += c === '"' ? c : "_"; continue; }
    if (c === '"') { quote = true; out += c; continue; }
    if (c === "|" && depth === 0) { pipe = !pipe; out += c; continue; }
    if ("[({".includes(c)) { out += depth++ ? "_" : c; continue; }
    if ("])}".includes(c) && depth > 0) { out += --depth ? "_" : c; continue; }
    out += depth || pipe ? "_" : c;
  }
  return out;
}

/** The id at the start of a shape as written, such as "A" in "A[Draft]". */
const idOf = (shape: string) => /^[^\s[({>@:]+/.exec(shape.trim())?.[0] ?? shape.trim();

interface Edge { from: string; link: string; to: string }
interface Statement { indent: string; shapes: string[]; edges: Edge[] }

/** Reads a line such as "A[x] & B --> C -- no --> D" into its shapes and single connectors. */
export function parseStatement(line: string): Statement | null {
  if (OTHER.test(line)) return null;
  const clean = line.replace(/\r$/, "").replace(/;\s*$/, "");
  const masked = mask(clean);
  const groups: string[][] = [];
  const links: string[] = [];
  let last = 0;
  const cut = (end: number) => {
    const text = clean.slice(last, end);
    const m = masked.slice(last, end);
    const parts: string[] = [];
    let from = 0;
    for (let i = 0; i <= m.length; i++) {
      if (i === m.length || m[i] === "&") { parts.push(text.slice(from, i).trim()); from = i + 1; }
    }
    groups.push(parts);
  };
  for (const m of masked.matchAll(LINK)) {
    cut(m.index);
    links.push(clean.slice(m.index, m.index + m[0].length).trim());
    last = m.index + m[0].length;
  }
  if (!links.length) return null;
  cut(clean.length);
  if (groups.some((g) => g.some((s) => !s))) return null;
  const edges: Edge[] = [];
  links.forEach((link, k) => {
    for (const from of groups[k]) for (const to of groups[k + 1]) edges.push({ from, link, to });
  });
  return { indent: /^[ \t]*/.exec(clean)?.[0] ?? "", shapes: groups.flat(), edges };
}

/** Adds "from --> to" after the other statements, so no existing connector is renumbered. */
export function addLink(code: string, from: string, to: string): string {
  const lines = code.split("\n");
  let at = lines.length;
  while (at > 0 && (!lines[at - 1].trim() || STYLING.test(lines[at - 1]))) at--;
  const body = lines.slice(1).find((l) => l.trim() && /^[ \t]+/.test(l));
  const indent = body ? /^[ \t]+/.exec(body)![0] : "    ";
  lines.splice(at, 0, `${indent}${from} --> ${to}`);
  return lines.join("\n");
}

/** Moves `linkStyle` numbers down to follow the removal of connector `index`. */
function renumber(line: string, index: number): string | null {
  const m = /^([ \t]*linkStyle[ \t]+)(\d+(?:[ \t]*,[ \t]*\d+)*)([ \t].*)$/.exec(line);
  if (!m) return line;
  const next = m[2].split(",").map(Number).filter((n) => n !== index).map((n) => (n > index ? n - 1 : n));
  return next.length ? `${m[1]}${next.join(",")}${m[3]}` : null;
}

/** The line holding connector number `index`, and which of that line's connectors it is. */
function find(lines: string[], index: number): { at: number; within: number; statement: Statement } | null {
  let seen = 0;
  for (let at = 0; at < lines.length; at++) {
    const statement = parseStatement(lines[at]);
    if (!statement) continue;
    if (index < seen + statement.edges.length) return { at, within: index - seen, statement };
    seen += statement.edges.length;
  }
  return null;
}

/** Writes connectors one to a line, in order, with each shape's full spelling used once. */
function write({ indent, shapes }: Statement, edges: Edge[]): string[] {
  // Each shape's fullest spelling ("A[Draft]") must be written once; afterwards the id is enough.
  const full = new Map<string, string>();
  for (const s of shapes) if (s.length > (full.get(idOf(s))?.length ?? 0)) full.set(idOf(s), s);
  const written = new Set<string>();
  const shape = (s: string) => {
    const id = idOf(s);
    if (written.has(id)) return id;
    written.add(id);
    return full.get(id)!;
  };
  const lines = edges.map((e) => `${indent}${shape(e.from)} ${e.link} ${shape(e.to)}`);
  // A shape that lost its only mention stays on a line of its own.
  for (const [id, text] of full) if (!written.has(id)) lines.push(`${indent}${text}`);
  return lines;
}

/**
 * Removes connector number `index`, keeping both shapes (with their labels) and the styles of
 * every other connector. Returns null if the source is written in a way this cannot follow.
 */
export function deleteLink(code: string, index: number): string | null {
  const lines = code.split("\n");
  const hit = find(lines, index);
  if (!hit) return null;
  lines.splice(hit.at, 1, ...write(hit.statement, hit.statement.edges.filter((_, i) => i !== hit.within)));
  return lines.map((l) => renumber(l, index)).filter((l): l is string => l !== null).join("\n");
}

/** Takes a connector such as "-- Yes -->" or "-->|Yes|" apart into its arrow and its text. */
export function splitLink(link: string): { arrow: string; text: string } {
  const piped = /^([^|]*?)\s*\|([^|]*)\|$/.exec(link);
  const middle = /^([<xo])?(--|==|-\.)\s+(.*?)\s*(-{2,}[>xo]?|={2,}[>xo]?|\.+-[>xo]?)$/.exec(link);
  const arrow = piped ? piped[1] : middle ? (middle[1] ?? "") + (middle[2] === "-." ? "-" : "") + middle[4] : link;
  const raw = piped ? piped[2] : middle ? middle[3] : "";
  const text = raw.trim().replace(/^"([\s\S]*)"$/, "$1").replace(/#quot;/g, '"').replace(/#124;/g, "|");
  return { arrow, text };
}

/** Label text as Mermaid accepts it between pipes: quoted when it holds punctuation it would read. */
function label(text: string): string {
  if (/^[\p{L}\p{N} .,?!'_+-]+$/u.test(text)) return text;
  return `"${text.replace(/"/g, "#quot;").replace(/\|/g, "#124;")}"`;
}

/** The text on connector number `index` ("" if it has none). */
export function getLinkText(code: string, index: number): string {
  const hit = find(code.split("\n"), index);
  return hit ? splitLink(hit.statement.edges[hit.within].link).text : "";
}

/** Sets or (with "") removes a connector's text. Numbering, and so every style, is unchanged. */
export function setLinkText(code: string, index: number, text: string): string | null {
  const lines = code.split("\n");
  const hit = find(lines, index);
  if (!hit) return null;
  const clean = text.replace(/\s+/g, " ").trim();
  const edges = hit.statement.edges.map((e, i) => {
    if (i !== hit.within) return e;
    const { arrow } = splitLink(e.link);
    return { ...e, link: clean ? `${arrow}|${label(clean)}|` : arrow };
  });
  lines.splice(hit.at, 1, ...write(hit.statement, edges));
  return lines.join("\n");
}
