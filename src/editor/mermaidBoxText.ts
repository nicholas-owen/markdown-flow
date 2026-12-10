/**
 * The text of block, C4 and requirement diagrams, offered as fields in the shape picker. A box
 * is named as it is in the source; a connector as "link:<number>", in the order drawn.
 */
import { colourType, c4Relations } from "./mermaidColour";
import { getShapeText, setBlockText } from "./mermaidText";
import { mask } from "./mermaidLinks";

export interface BoxField {
  key: string;
  label: string;
  kind: "text" | "choice";
  value: string;
  /** For a choice: [value, what is shown]. */
  options?: [string, string][];
}

const linkNumber = (id: string) => (id.startsWith("link:") ? Number(id.slice(5)) : null);
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The fields for a box or connector; none for something these diagrams cannot change here. */
export function boxFields(code: string, id: string): BoxField[] {
  switch (colourType(code)) {
    case "block": return linkNumber(id) === null ? [{ key: "text", label: "Text", kind: "text", value: getShapeText(code, id) }] : [];
    case "c4": return c4Fields(code, id);
    case "requirement": return requirementFields(code, id);
    case "usecase": return linkNumber(id) === null ? [{ key: "text", label: "Text", kind: "text", value: useCaseLabel(code, id) }] : [];
    default: return [];
  }
}

/** The source with one field changed, or null when it cannot be written that way. */
export function setBoxField(code: string, id: string, key: string, value: string): string | null {
  switch (colourType(code)) {
    case "block": return key === "text" && linkNumber(id) === null ? setBlockText(code, id, value) : null;
    case "c4": return setC4Field(code, id, key, value);
    case "requirement": return setRequirementField(code, id, key, value);
    case "usecase": return key === "text" && linkNumber(id) === null ? setUseCaseLabel(code, id, value) : null;
    default: return null;
  }
}

/* C4: Person(alias, "Name", "Description"), Container(alias, "Name", "Technology", "Description"),
   Rel(from, to, "Text", "Technology"). Settings such as $tags="…" are kept as written. */

/** Arguments split at commas outside quotes, each trimmed. */
function splitArgs(text: string): string[] {
  const out: string[] = [];
  let part = "";
  let quote = false;
  for (const ch of text) {
    if (ch === '"') quote = !quote;
    if (ch === "," && !quote) { out.push(part.trim()); part = ""; } else part += ch;
  }
  out.push(part.trim());
  return out;
}

const CALL = /^([ \t]*)(\w+)[ \t]*\((.*)\)([ \t]*\{?[ \t]*\r?)$/;
const unquote = (arg: string) => arg.replace(/^"([\s\S]*)"$/, "$1");

/** Which argument holds what, counted from 0, for each kind of C4 statement. */
function c4Layout(fn: string): [string, string, number][] | null {
  if (/Boundary$/.test(fn)) return null; // drawn as a frame, which is not clicked
  if (/^(Person|System)/.test(fn)) return [["label", "Name", 1], ["descr", "Description", 2]];
  if (/^(Container|Component)/.test(fn)) return [["label", "Name", 1], ["techn", "Technology", 2], ["descr", "Description", 3]];
  if (/^(Deployment_Node|Node)/.test(fn)) return [["label", "Name", 1], ["type", "Type", 2], ["descr", "Description", 3]];
  if (/^(Rel|BiRel|Rel_[A-Za-z]+)$/.test(fn)) return [["label", "Text", 2], ["techn", "Technology", 3]];
  return null;
}

interface C4Line { line: number; indent: string; fn: string; positional: string[]; named: string[]; tail: string }

function readC4Line(lines: string[], i: number): C4Line | null {
  const m = CALL.exec(lines[i]);
  if (!m || !c4Layout(m[2])) return null;
  const args = splitArgs(m[3]);
  return { line: i, indent: m[1], fn: m[2], positional: args.filter((a) => !a.startsWith("$")), named: args.filter((a) => a.startsWith("$")), tail: m[4] };
}

/** The statement a box or connector comes from. Of connectors between the same two boxes, Mermaid shows the last. */
function findC4(code: string, id: string): C4Line | null {
  const lines = code.split("\n");
  const n = linkNumber(id);
  const rel = n === null ? null : c4Relations(code)[n];
  if (n !== null && !rel) return null;
  let found: C4Line | null = null;
  for (let i = 0; i < lines.length; i++) {
    const call = readC4Line(lines, i);
    if (!call) continue;
    const isRel = /^(Rel|BiRel)/.test(call.fn);
    if (rel ? isRel && call.positional[0] === rel.from && call.positional[1] === rel.to : !isRel && unquote(call.positional[0] ?? "") === id) {
      found = call;
      if (!rel) break;
    }
  }
  return found;
}

function c4Fields(code: string, id: string): BoxField[] {
  const call = findC4(code, id);
  if (!call) return [];
  return c4Layout(call.fn)!.map(([key, label, at]) => ({ key, label, kind: "text", value: unquote(call.positional[at] ?? "") }));
}

function setC4Field(code: string, id: string, key: string, value: string): string | null {
  const call = findC4(code, id);
  const at = call && c4Layout(call.fn)!.find(([k]) => k === key)?.[2];
  if (!call || at == null) return null;
  const text = oneLine(value).replace(/"/g, "'");
  const args = [...call.positional];
  while (args.length <= at) args.push('""');
  args[at] = `"${text}"`;
  // Empty arguments at the end are left out, but never the name.
  const first = c4Layout(call.fn)![0][2];
  while (args.length > first + 1 && args[args.length - 1] === '""') args.pop();
  const lines = code.split("\n");
  lines[call.line] = `${call.indent}${call.fn}(${[...args, ...call.named].join(", ")})${call.tail}`;
  return lines.join("\n");
}

/* Requirement diagrams: a block per requirement or element, one "key: value" line per field,
   and relationships written "A - satisfies -> B" or "B <- satisfies - A". */

const REQUIREMENT_KINDS: [string, string][] = [
  ["requirement", "Requirement"], ["functionalRequirement", "Functional"], ["interfaceRequirement", "Interface"],
  ["performanceRequirement", "Performance"], ["physicalRequirement", "Physical"], ["designConstraint", "Design constraint"],
];
const RISKS: [string, string][] = [["", "Not set"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]];
const METHODS: [string, string][] = [["", "Not set"], ["analysis", "Analysis"], ["inspection", "Inspection"], ["test", "Test"], ["demonstration", "Demonstration"]];
const RELATIONS: [string, string][] = ["contains", "copies", "derives", "satisfies", "verifies", "refines", "traces"].map((k) => [k, k[0].toUpperCase() + k.slice(1)]);

const KIND_WORDS = [...REQUIREMENT_KINDS.map(([k]) => k), "element"].join("|");
const HEAD = new RegExp(`^([ \\t]*)(${KIND_WORDS})([ \\t]+)("[^"]*"|[^\\s{]+)([ \\t]*\\{[ \\t]*\\r?)$`);
const FIELD = /^([ \t]*)(\w+)[ \t]*:[ \t]*(.*?)[ \t]*\r?$/;
const FORWARD = /^([ \t]*\S+[ \t]*-[ \t]*)(\w+)([ \t]*->[ \t]*\S+[ \t]*\r?)$/;
const BACKWARD = /^([ \t]*\S+[ \t]*<-[ \t]*)(\w+)([ \t]*-[ \t]*\S+[ \t]*\r?)$/;

interface RequirementBlock { head: number; close: number; kind: string }

function findRequirement(lines: string[], name: string): RequirementBlock | null {
  for (let i = 0; i < lines.length; i++) {
    const m = HEAD.exec(lines[i]);
    if (!m || unquote(m[4]) !== name) continue;
    const close = lines.findIndex((l, j) => j > i && /^[ \t]*\}[ \t]*\r?$/.test(l));
    return close < 0 ? null : { head: i, close, kind: m[2] };
  }
  return null;
}

/** The relationship lines, in the order written (which is the order drawn). */
function relationLines(lines: string[]): number[] {
  return lines.flatMap((l, i) => {
    const m = FORWARD.exec(l) ?? BACKWARD.exec(l);
    return m && RELATIONS.some(([k]) => k === m[2].toLowerCase()) ? [i] : [];
  });
}

/** How many relationships a requirement diagram has, to match them to the drawing. */
export function requirementLinkCount(code: string): number {
  return relationLines(code.split("\n")).length;
}

function requirementFields(code: string, id: string): BoxField[] {
  const lines = code.split("\n");
  const n = linkNumber(id);
  if (n !== null) {
    const at = relationLines(lines)[n];
    if (at === undefined) return [];
    const m = FORWARD.exec(lines[at]) ?? BACKWARD.exec(lines[at])!;
    return [{ key: "relation", label: "Kind", kind: "choice", value: m[2].toLowerCase(), options: RELATIONS }];
  }
  const block = findRequirement(lines, id);
  if (!block) return [];
  const values = new Map<string, string>();
  for (const l of lines.slice(block.head + 1, block.close)) {
    const m = FIELD.exec(l);
    if (m) values.set(m[2].toLowerCase(), unquote(m[3]));
  }
  const text = (key: string, label: string): BoxField => ({ key, label, kind: "text", value: values.get(key) ?? "" });
  if (block.kind === "element") return [text("type", "Type"), text("docref", "Doc ref")];
  const choice = (key: string, label: string, options: [string, string][]): BoxField =>
    ({ key, label, kind: "choice", value: (values.get(key) ?? "").toLowerCase(), options });
  return [
    { key: "kind", label: "Kind", kind: "choice", value: block.kind, options: REQUIREMENT_KINDS },
    text("id", "ID"), text("text", "Text"), choice("risk", "Risk", RISKS), choice("verifymethod", "Verify by", METHODS),
  ];
}

/** Plain words are written as they are; anything else in quotes, as a colon would end the field. */
const fieldValue = (text: string) => {
  const clean = oneLine(text).replace(/"/g, "'");
  return /^[\p{L}\p{N} _.-]*$/u.test(clean) ? clean : `"${clean}"`;
};

function setRequirementField(code: string, id: string, key: string, value: string): string | null {
  const lines = code.split("\n");
  const n = linkNumber(id);
  if (n !== null) {
    const at = relationLines(lines)[n];
    if (key !== "relation" || at === undefined || !RELATIONS.some(([k]) => k === value)) return null;
    lines[at] = lines[at].replace(FORWARD.exec(lines[at]) ? FORWARD : BACKWARD, (_, a: string, _k: string, b: string) => `${a}${value}${b}`);
    return lines.join("\n");
  }
  const block = findRequirement(lines, id);
  if (!block) return null;
  const allowed = block.kind === "element" ? ["type", "docref"] : ["kind", "id", "text", "risk", "verifymethod"];
  if (!allowed.includes(key)) return null;
  if (key === "kind") {
    if (!REQUIREMENT_KINDS.some(([k]) => k === value)) return null;
    lines[block.head] = lines[block.head].replace(HEAD, (_, a: string, _k: string, ...rest: string[]) => `${a}${value}${rest.slice(0, 3).join("")}`);
    return lines.join("\n");
  }
  const at = lines.findIndex((l, i) => i > block.head && i < block.close && FIELD.exec(l)?.[2].toLowerCase() === key);
  const written = key === "risk" || key === "verifymethod" ? value : fieldValue(value);
  if (!oneLine(value)) {
    if (at >= 0) lines.splice(at, 1);
    return lines.join("\n");
  }
  if (at >= 0) {
    const m = FIELD.exec(lines[at])!;
    lines[at] = `${m[1]}${m[2]}: ${written}`;
  } else {
    const inner = lines.slice(block.head + 1, block.close).find((l) => l.trim());
    const indent = inner ? /^[ \t]*/.exec(inner)![0] : `${/^[ \t]*/.exec(lines[block.head])![0]}    `;
    lines.splice(block.close, 0, `${indent}${key}: ${written}`);
  }
  return lines.join("\n");
}

/* Use case: an actor or use case keeps its name, which every line uses, and shows a label
   given in parentheses after it: "actor User(Customer)", "User --> Pay(Pay bills)". */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Where the name is written as a name (not inside quotes or a label), on each line after the header. */
function nameSpots(lines: string[], name: string): { line: number; at: number }[] {
  const re = new RegExp(`(?<![\\p{L}\\p{N}_"])${escapeRe(name)}(?![\\p{L}\\p{N}_])`, "gu");
  return lines.flatMap((l, line) => (line === 0 || /^\s*%%/.test(l) ? [] : [...mask(l).matchAll(re)].map((m) => ({ line, at: m.index }))));
}
/** A label straight after the name at `at`: its brackets' span and text. */
function labelAfter(line: string, at: number, name: string): { from: number; to: number; text: string } | null {
  const start = at + name.length;
  const open = line[start];
  if (open !== "(" && open !== "[") return null;
  const end = start + mask(line.slice(start)).indexOf(open === "(" ? ")" : "]");
  return end > start ? { from: start + 1, to: end, text: line.slice(start + 1, end).trim().replace(/^"([\s\S]*)"$/, "$1") } : null;
}
/** A name written in quotes, such as "Pay bills", which Mermaid names Pay_bills. */
const quotedAs = (lines: string[], name: string) => new RegExp(`"(${[...new Set(lines.join("\n").match(/"[^"\n]*"/g) ?? [])]
  .map((q) => q.slice(1, -1)).filter((q) => q.trim().replace(/\s+/g, "_") === name).map(escapeRe).join("|") || "(?!)"})"`, "g");

function useCaseLabel(code: string, name: string): string {
  const lines = code.split("\n");
  for (const { line, at } of nameSpots(lines, name)) {
    const label = labelAfter(lines[line], at, name);
    if (label) return label.text;
  }
  return quotedAs(lines, name).exec(code)?.[1] ?? name;
}

function setUseCaseLabel(code: string, name: string, value: string): string | null {
  const text = oneLine(value).replace(/"/g, "'");
  if (!text) return null;
  const written = /^[\p{L}\p{N} _.,:%@-]+$/u.test(text) ? text : `"${text}"`;
  const lines = code.split("\n");
  // A name only ever written in quotes is written as a name, so it can take a label.
  const quoted = quotedAs(lines, name);
  if (!nameSpots(lines, name).length) lines.forEach((l, i) => { if (i > 0) lines[i] = l.replace(quoted, name); });
  const spots = nameSpots(lines, name);
  if (!spots.length) return null;
  const labelled = spots.map((s) => ({ ...s, label: labelAfter(lines[s.line], s.at, name) })).filter((s) => s.label);
  if (labelled.length) {
    for (const { line, label } of labelled.reverse()) lines[line] = lines[line].slice(0, label!.from) + written + lines[line].slice(label!.to);
  } else {
    const { line, at } = spots[0];
    lines[line] = `${lines[line].slice(0, at + name.length)}(${written})${lines[line].slice(at + name.length)}`;
  }
  return lines.join("\n");
}
