/**
 * Which diagram types besides flowcharts can be coloured by clicking, and how each one is
 * written. Most take the same `style` line as a flowchart; C4 has statements of its own.
 */
import { textColorFor, type NodeStyle, type StyleChange } from "./mermaidStyle";

export type ColourType = "swimlane" | "state" | "class" | "er" | "requirement" | "block" | "usecase" | "c4";

const HEADERS: [RegExp, ColourType][] = [
  [/^swimlane(-beta)?\b/, "swimlane"],
  [/^stateDiagram(-v2)?\b/, "state"],
  [/^classDiagram(-v2)?\b/, "class"],
  [/^erDiagram\b/, "er"],
  [/^requirementDiagram\b/, "requirement"],
  [/^block(-beta)?\b/, "block"],
  [/^usecase(-beta)?\b/, "usecase"],
  [/^C4(Context|Container|Component|Dynamic|Deployment)\b/, "c4"],
];

export function colourType(code: string): ColourType | null {
  const first = code
    .replace(/^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, "") // front matter
    .replace(/%%\{[\s\S]*?\}%%/g, "") // init directives
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("%%"));
  return (first && HEADERS.find(([re]) => re.test(first))?.[1]) || null;
}

/** The name a drawn box goes by in the source, from its SVG id; null if it cannot be styled. */
export function boxName(type: ColourType, elementId: string): string | null {
  const name = drawnName(type, elementId);
  // A `style` line cannot name something with spaces or quotes: Mermaid takes it and does nothing.
  return name && !/[\s"'`,;]/.test(name) ? name : null;
}

function drawnName(type: ColourType, elementId: string): string | null {
  const id = elementId.replace(/^mf-mmd-\d+-/, "");
  const part = (re: RegExp) => re.exec(id)?.[1] ?? null;
  switch (type) {
    case "swimlane": return part(/^flowchart-(.+)-\d+$/);
    case "class": return part(/^classId-(.+)-\d+$/);
    case "er": return part(/^entity-(.+)-\d+$/);
    case "usecase": return part(/^usecase-(.+)$/);
    case "state": {
      // Not the start and end dots, or notes.
      const name = part(/^state-(.+)-\d+$/);
      return name && !/----|_(start|end)$/.test(name) ? name : null;
    }
    default: return id || null; // requirement, block and C4 use the name itself
  }
}

/** False for a use case actor, whose name is written under the figure rather than on it. */
export function labelInside(code: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const actor = new RegExp(`^[ \\t]*actor[ \\t]+${escaped}(?![\\p{L}\\p{N}_])`, "mu");
  return !(colourType(code) === "usecase" && actor.test(code));
}

/* C4: UpdateElementStyle(name, $bgColor="…") and UpdateRelStyle(from, to, $lineColor="…"). */

const call = (fn: string, names: string[]) =>
  new RegExp(`^([ \\t]*)${fn}[ \\t]*\\([ \\t]*${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[ \\t]*,[ \\t]*")}[ \\t]*(?:,(.*))?\\)[ \\t]*\\r?$`);

/** `$name="value"` pairs, in the order written. */
const params = (text: string) => new Map([...text.matchAll(/\$(\w+)[ \t]*=[ \t]*"([^"]*)"/g)].map((m) => [m[1], m[2]]));

function readCall(code: string, re: RegExp): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of code.split("\n")) {
    const m = re.exec(line);
    if (m) for (const [k, v] of params(m[2] ?? "")) out.set(k, v);
  }
  return out;
}

/** Replaces every matching call with one holding `values`; with no values the call is removed. */
function writeCall(code: string, re: RegExp, fn: string, names: string[], values: Map<string, string>): string {
  const lines = code.split("\n");
  const at = lines.findIndex((l) => re.test(l));
  const next = lines.filter((l) => !re.test(l));
  if (!values.size) return next.join("\n");
  let where = at;
  let indent = at < 0 ? "" : re.exec(lines[at])![1];
  if (at < 0) {
    where = next.length;
    while (where > 0 && !next[where - 1].trim()) where--;
    const body = next.find((l) => /^[ \t]+\S/.test(l));
    indent = body ? /^[ \t]+/.exec(body)![0] : "    ";
  }
  const args = [...names, ...[...values].map(([k, v]) => `$${k}="${v}"`)].join(", ");
  next.splice(where, 0, `${indent}${fn}(${args})`);
  return next.join("\n");
}

export function getC4BoxStyle(code: string, name: string): NodeStyle {
  const values = readCall(code, call("UpdateElementStyle", [name]));
  const out: NodeStyle = {};
  if (values.has("bgColor")) out.fill = values.get("bgColor");
  if (values.has("borderColor")) out.stroke = values.get("borderColor");
  return out;
}

export function setC4BoxStyle(code: string, name: string, change: StyleChange): string {
  const re = call("UpdateElementStyle", [name]);
  const values = readCall(code, re);
  if (change.fill !== undefined) {
    if (change.fill === null) { values.delete("bgColor"); values.delete("fontColor"); }
    else { values.set("bgColor", change.fill); values.set("fontColor", textColorFor(change.fill)); }
  }
  if (change.stroke !== undefined) {
    if (change.stroke === null) values.delete("borderColor");
    else values.set("borderColor", change.stroke);
  }
  return writeCall(code, re, "UpdateElementStyle", [name], values);
}

/**
 * The connectors of a C4 diagram, in the order they are drawn. Mermaid keeps one connector
 * for each pair of ends, so a pair written twice counts once.
 */
export function c4Relations(code: string): { from: string; to: string }[] {
  const found = new Map<string, { from: string; to: string }>();
  for (const m of code.matchAll(/^[ \t]*(Rel|BiRel|Rel_[A-Za-z]+|RelIndex)[ \t]*\(([^\r\n]*)/gm)) {
    const args = m[2].split(",").map((a) => a.trim());
    if (m[1] === "RelIndex") args.shift();
    const [from = "", to = ""] = args;
    found.set(`${from} ${to}`, { from, to });
  }
  return [...found.values()];
}

/** The line colour of the connectors from one box to another. */
export function getC4LinkStyle(code: string, from: string, to: string): NodeStyle {
  const colour = readCall(code, call("UpdateRelStyle", [from, to])).get("lineColor");
  return colour ? { stroke: colour } : {};
}

export function setC4LinkStyle(code: string, from: string, to: string, change: StyleChange): string {
  if (change.stroke === undefined) return code;
  const re = call("UpdateRelStyle", [from, to]);
  const values = readCall(code, re);
  if (change.stroke === null) { values.delete("lineColor"); values.delete("textColor"); }
  else { values.set("lineColor", change.stroke); values.set("textColor", change.stroke); }
  return writeCall(code, re, "UpdateRelStyle", [from, to], values);
}
