/**
 * The boxes around flowchart shapes (Mermaid "subgraphs"): making one, removing one and
 * changing its title. None of these adds or moves a connector, so `linkStyle` numbers hold.
 */
import { parseStatement } from "./mermaidLinks";
import { subgraphIds } from "./mermaidStyle";

const STYLING = /^\s*(style|linkStyle|classDef|class|click)\b/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const headOf = (id: string) => new RegExp(`^([ \\t]*)subgraph[ \\t]+${escapeRe(id)}[ \\t]*(?:\\[(.*)\\])?[ \\t]*;?\\r?$`);

/** A title as Mermaid accepts it in brackets: quoted when it holds punctuation it would read. */
function titleText(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  if (!clean) return '" "'; // a box with no visible title
  return /^[\p{L}\p{N} .,?!'_+-]+$/u.test(clean) ? clean : `"${clean.replace(/"/g, "#quot;")}"`;
}

/** An id no box or shape in the source is using yet. */
function freeId(code: string): string {
  const taken = new Set(subgraphIds(code));
  for (let i = 1; ; i++) {
    const id = `group${i}`;
    if (!taken.has(id) && !new RegExp(`\\b${id}\\b`).test(code)) return id;
  }
}

/** Puts a box around the shapes, written after the connectors and above any styling lines. */
export function createGroup(code: string, shapes: string[], title: string): { code: string; id: string } {
  const lines = code.split("\n");
  const id = freeId(code);
  let at = lines.length;
  while (at > 0 && (!lines[at - 1].trim() || STYLING.test(lines[at - 1]))) at--;
  const body = lines.slice(1).find((l) => l.trim() && /^[ \t]+/.test(l));
  const indent = body ? /^[ \t]+/.exec(body)![0] : "    ";
  lines.splice(at, 0, `${indent}subgraph ${id} [${titleText(title)}]`, ...shapes.map((s) => `${indent}    ${s}`), `${indent}end`);
  return { code: lines.join("\n"), id };
}

/** The box's title as shown ("" for a deliberately blank one). */
export function getGroupTitle(code: string, id: string): string {
  const head = headOf(id);
  for (const line of code.split("\n")) {
    const m = head.exec(line);
    if (!m) continue;
    if (m[2] === undefined) return id;
    return m[2].trim().replace(/^"([\s\S]*)"$/, "$1").replace(/#quot;/g, '"').trim();
  }
  return "";
}

export function setGroupTitle(code: string, id: string, title: string): string {
  const head = headOf(id);
  return code
    .split("\n")
    .map((line) => {
      const m = head.exec(line);
      return m ? `${m[1]}subgraph ${id} [${titleText(title)}]` : line;
    })
    .join("\n");
}

/**
 * Removes a box, leaving its shapes and connectors. Returns null if a connector goes to the
 * box itself, since removing it would turn that end into a new, stray shape.
 */
export function removeGroup(code: string, id: string): string | null {
  const lines = code.split("\n");
  const head = headOf(id);
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return null;
  const shapeId = (s: string) => /^[^\s[({>@:]+/.exec(s)?.[0] ?? s;
  if (lines.some((l) => parseStatement(l)?.shapes.some((s) => shapeId(s) === id))) return null;

  let depth = 0;
  let end = -1;
  for (let i = start; i < lines.length; i++) {
    if (/^\s*subgraph\b/.test(lines[i])) depth++;
    else if (/^\s*end\s*;?\s*$/.test(lines[i]) && --depth === 0) { end = i; break; }
  }
  if (end < 0) return null;

  const indent = /^[ \t]*/.exec(lines[start])![0];
  const inner = lines.slice(start + 1, end);
  const first = inner.find((l) => l.trim());
  const extra = Math.max(0, (first ? /^[ \t]*/.exec(first)![0].length : 0) - indent.length);
  // The box's own direction setting goes with it.
  let nested = 0;
  const kept = inner.filter((l) => {
    if (/^\s*subgraph\b/.test(l)) nested++;
    else if (/^\s*end\b/.test(l)) nested--;
    return !(nested === 0 && /^\s*direction\b/.test(l));
  }).map((l) => l.slice(Math.min(extra, /^[ \t]*/.exec(l)![0].length)));

  const rest = [...lines.slice(0, start), ...lines.slice(end + 1)];
  // A line that only names a shape already written elsewhere has no further use.
  const body = kept.filter((l) => {
    const word = l.trim().replace(/;$/, "");
    if (!/^[^\s[({>@:&-]+$/.test(word) || word === "end") return true;
    const used = new RegExp(`(^|[^\\w-])${escapeRe(word)}($|[^\\w-]|-[->.])`);
    return !rest.some((r) => !STYLING.test(r) && used.test(r));
  });

  const own = new RegExp(`^\\s*(style|class)[ \\t]+${escapeRe(id)}[ \\t]`);
  // A line naming only the box (left by a deleted connector) would become a stray shape.
  const bare = new RegExp(`^\\s*${escapeRe(id)}\\s*;?\\s*$`);
  return [...lines.slice(0, start), ...body, ...lines.slice(end + 1)].filter((l) => !own.test(l) && !bare.test(l)).join("\n");
}
