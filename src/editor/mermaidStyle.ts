/**
 * Reading and writing per-shape colours in Mermaid flowchart source. A colour is stored as a
 * normal Mermaid statement ("style A fill:#d0ebff,stroke:#1971c2"), so it travels with the
 * Markdown and looks the same in other Mermaid viewers.
 */

export interface NodeStyle {
  fill?: string;
  stroke?: string;
  /** Label colour, set together with a fill so the text stays readable. */
  color?: string;
  /** Border thickness, such as "3px". */
  "stroke-width"?: string;
  /** Dash pattern, such as "5 5". */
  "stroke-dasharray"?: string;
  /** Sequence diagrams only: the line running down from a participant. */
  lifeline?: string;
}

/** What the picker can change. `null` removes a property; leaving it out keeps it. */
export interface StyleChange {
  fill?: string | null;
  stroke?: string | null;
  "stroke-width"?: string | null;
  "stroke-dasharray"?: string | null;
  lifeline?: string | null;
}

/** The diagram's first line, after any front matter, init directives and comments. */
function firstLine(code: string): string | undefined {
  return code
    .replace(/^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, "") // front matter
    .replace(/%%\{[\s\S]*?\}%%/g, "") // init directives
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("%%"));
}

/** True for `graph` and `flowchart` diagrams, the kind whose shapes can be coloured here. */
export function isFlowchart(code: string): boolean {
  const body = firstLine(code);
  return !!body && /^(graph|flowchart)\b/.test(body);
}

/** True for a swimlane: flowchart syntax, with each lane a `subgraph`. */
export function isSwimlane(code: string): boolean {
  const body = firstLine(code);
  return !!body && /^swimlane(-beta)?\b/.test(body);
}

/**
 * Diagrams edited like a flowchart: text, shapes, colours and connectors. A swimlane is written
 * the same way, so the same edits apply, except that its lanes are not made or removed by
 * clicking (every shape is already in a lane).
 */
export function isFlowLike(code: string): boolean {
  return isFlowchart(code) || isSwimlane(code);
}

/** The Mermaid node id behind a rendered shape, from the SVG element's own id. */
export function nodeIdFromElementId(elementId: string): string | null {
  const m = /(?:^|-)flowchart-(.+)-\d+$/.exec(elementId);
  return m ? m[1] : null;
}

/** Ids that subgraphs declare in the source, such as "one" or "two [Second group]". */
export function subgraphIds(code: string): string[] {
  return [...code.matchAll(/^[ \t]*subgraph[ \t]+([^\s\["]+)[ \t]*(?:\[.*\])?[ \t]*;?\r?$/gm)].map((m) => m[1]);
}

/**
 * The subgraph id behind a rendered group box. Only ids written in the source count: a group
 * given just a title gets an internal number that a `style` line cannot rely on.
 */
export function subgraphIdFromElementId(elementId: string, code: string): string | null {
  const bare = elementId.replace(/^mf-mmd-\d+-/, "");
  return subgraphIds(code).includes(bare) ? bare : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const styleLine = (id: string) => new RegExp(`^([ \\t]*)style[ \\t]+${escapeRe(id)}[ \\t]+(.+?);?[ \\t]*$`);

/** Splits "fill:#fff,stroke-width:2px" into ordered pairs. */
function parseProps(text: string): [string, string][] {
  return text
    .split(/(?<!\\),/) // a comma written "\," belongs to the value
    .map((p) => p.split(":"))
    .filter((p) => p.length >= 2 && p[0].trim())
    .map((p) => [p[0].trim(), p.slice(1).join(":").trim()]);
}

/** The colours set on a node by its `style` line, if any. */
export function getNodeStyle(code: string, id: string): NodeStyle {
  const out: NodeStyle = {};
  for (const line of code.split("\n")) {
    const m = styleLine(id).exec(line);
    if (!m) continue;
    for (const [k, v] of parseProps(m[2])) {
      if (k === "fill" || k === "stroke" || k === "color" || k === "stroke-width" || k === "stroke-dasharray") out[k] = v;
    }
  }
  return out;
}

/** Black or white text, whichever reads better on the given #rrggbb fill. */
export function textColorFor(fill: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(fill);
  if (!m) return "#1a1b25";
  const n = parseInt(m[1], 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? "#1a1b25" : "#ffffff";
}

/**
 * Returns the source with the node's colours changed. A value of `null` removes that colour;
 * `undefined` leaves it alone. Other properties on the line (such as stroke-width) are kept,
 * and a line left with nothing is removed.
 */
export function setNodeStyle(code: string, id: string, change: StyleChange, textInside = true): string {
  const lines = code.split("\n");
  const at: number[] = [];
  let indent = "";
  const props = new Map<string, string>();
  lines.forEach((line, i) => {
    const m = styleLine(id).exec(line.replace(/\r$/, ""));
    if (!m) return;
    at.push(i);
    indent = m[1];
    for (const [k, v] of parseProps(m[2])) props.set(k, v);
  });

  if (change.fill !== undefined) {
    if (change.fill === null) { props.delete("fill"); props.delete("color"); }
    else { props.set("fill", change.fill); props.set("color", textColorFor(change.fill)); }
  }
  // A label drawn beside its shape, not on it, keeps the diagram's own text colour.
  if (!textInside) props.delete("color");
  for (const key of ["stroke", "stroke-width", "stroke-dasharray"] as const) {
    const value = change[key];
    if (value === undefined) continue;
    if (value === null) props.delete(key);
    else props.set(key, value);
  }

  const text = [...props].map(([k, v]) => `${k}:${v}`).join(",");
  const next = lines.filter((_, i) => !at.includes(i));
  if (!text) return next.join("\n");

  if (at.length) {
    next.splice(at[0], 0, `${indent}style ${id} ${text}`);
    return next.join("\n");
  }
  // New line: after the last line with content, indented like it (4 spaces in a bare header).
  let end = next.length;
  while (end > 0 && !next[end - 1].trim()) end--;
  const like = /^[ \t]*/.exec(next[end - 1] ?? "")?.[0] || "    ";
  next.splice(end, 0, `${like}style ${id} ${text}`);
  return next.join("\n");
}

/*
 * Connectors. Mermaid names a connector only by its position in the source ("linkStyle 2"),
 * so adding or removing a connector above a styled one moves the style to a different line.
 */

/** "linkStyle 1,2 interpolate basis stroke:#f00" as its indexes, optional curve and properties. */
const LINK_LINE = /^([ \t]*)linkStyle[ \t]+(default|\d+(?:[ \t]*,[ \t]*\d+)*)[ \t]+(interpolate[ \t]+\w+[ \t]*)?(.*?);?[ \t]*\r?$/;

const indexesOf = (list: string) => (list === "default" ? [] : list.split(",").map((n) => Number(n.trim())));

/** The style a connector gets from its own `linkStyle` lines. */
export function getLinkStyle(code: string, index: number): NodeStyle {
  const out: NodeStyle = {};
  for (const line of code.split("\n")) {
    const m = LINK_LINE.exec(line);
    if (!m || !indexesOf(m[2]).includes(index)) continue;
    for (const [k, v] of parseProps(m[4])) {
      if (k === "stroke" || k === "stroke-width" || k === "stroke-dasharray") out[k] = v;
    }
  }
  return out;
}

/** Returns the source with one connector's style changed; shared lines keep their other connectors. */
export function setLinkStyle(code: string, index: number, change: StyleChange): string {
  const props = new Map<string, string>();
  let curve = "";
  let indent: string | null = null;
  let at: number | null = null;
  const next: string[] = [];

  for (const line of code.split("\n")) {
    const m = LINK_LINE.exec(line);
    const indexes = m ? indexesOf(m[2]) : [];
    if (!m || !indexes.includes(index)) { next.push(line); continue; }
    for (const [k, v] of parseProps(m[4])) props.set(k, v);
    if (m[3]) curve = m[3].trim() + " ";
    indent = m[1];
    const others = indexes.filter((i) => i !== index);
    if (others.length) next.push(`${m[1]}linkStyle ${others.join(",")} ${m[3] ?? ""}${m[4]}`);
    if (at === null) at = next.length;
  }

  for (const key of ["stroke", "stroke-width", "stroke-dasharray"] as const) {
    const value = change[key];
    if (value === undefined) continue;
    if (value === null) props.delete(key);
    else props.set(key, value);
  }

  const text = [...props].map(([k, v]) => `${k}:${v}`).join(",");
  if (!text && !curve) return next.join("\n");

  if (at === null) {
    at = next.length;
    while (at > 0 && !next[at - 1].trim()) at--;
    indent = /^[ \t]*/.exec(next[at - 1] ?? "")?.[0] || "    ";
  }
  next.splice(at, 0, `${indent}linkStyle ${index} ${curve}${text}`.trimEnd());
  return next.join("\n");
}
