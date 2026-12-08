/**
 * Editing text and connectors in state, class, entity relationship and sequence diagrams.
 * Each connector is one line of source, and Mermaid draws them in the order written, so the
 * n-th drawn connector is the n-th such line. A box keeps its name when its text changes, so
 * connectors and colours that refer to it still do.
 */
import { colourType } from "./mermaidColour";

export type EditType = "state" | "class" | "er" | "sequence";

export function editType(code: string): EditType | null {
  const type = colourType(code);
  if (type === "state" || type === "class" || type === "er") return type;
  const first = code
    .replace(/^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, "")
    .replace(/%%\{[\s\S]*?\}%%/g, "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("%%"));
  return first && /^sequenceDiagram\b/.test(first) ? "sequence" : null;
}

export interface Link {
  /** Line of the source, from 0. */
  at: number;
  indent: string;
  from: string;
  to: string;
  /** The arrow as written; empty parts are not used by state diagrams. */
  arrow: string;
  text: string;
  /** Class diagrams: the quoted numbers beside each end. */
  fromCard: string;
  toCard: string;
  /** Sequence diagrams: "+" or "-" for activation. */
  mark: string;
}

const STATE_END = String.raw`(\[\*\]|[^\s:]+(?::::[\w-]+)?)`;
const CLASS_NAME = String.raw`(${"`[^`]+`"}|[\p{L}\p{N}_]+(?:~[^~]*~)?)`;
const CLASS_ARROW = String.raw`((?:<\||\*|o|<|\(\))?(?:--|\.\.)(?:\|>|\*|o|>|\(\))?)`;
const ENTITY = String.raw`("[^"]*"|[^\s\["{}:|.]+(?:\[[^\]]*\])?)`;
const MESSAGE_ARROW = String.raw`(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)`;

const PATTERNS: Record<EditType, RegExp> = {
  state: new RegExp(String.raw`^([ \t]*)${STATE_END}[ \t]*-->[ \t]*${STATE_END}[ \t]*(?::(?!::)(.*))?$`),
  class: new RegExp(String.raw`^([ \t]*)${CLASS_NAME}[ \t]*("[^"]*")?[ \t]*${CLASS_ARROW}[ \t]*("[^"]*")?[ \t]*${CLASS_NAME}[ \t]*(?::(.*))?$`, "u"),
  er: new RegExp(String.raw`^([ \t]*)${ENTITY}[ \t]*((?:\|o|\|\||\}o|\}\|)(?:--|\.\.)(?:o\||\|\||o\{|\|\{))[ \t]*${ENTITY}[ \t]*:(.*)$`),
  sequence: new RegExp(String.raw`^([ \t]*)([^:\n]+?)[ \t]*${MESSAGE_ARROW}[ \t]*([+-]?)[ \t]*([^:\n]+?)[ \t]*:(.*)$`),
};

const unescapeMessage = (t: string) => t.replace(/#35;/g, "#").replace(/#59;/g, ";");
/** Sequence diagrams read ";" as the end of a statement and "#" as the start of a code. */
const escapeMessage = (t: string) => t.replace(/[#;]/g, (c) => (c === "#" ? "#35;" : "#59;"));
const unquote = (t: string) => t.replace(/^"([\s\S]*)"$/, "$1");

function parse(type: EditType, line: string, at: number): Link | null {
  const m = PATTERNS[type].exec(line.replace(/\r$/, ""));
  if (!m) return null;
  const base = { at, indent: m[1], from: m[2], to: "", arrow: "-->", text: "", fromCard: "", toCard: "", mark: "" };
  switch (type) {
    case "state": return { ...base, to: m[3], text: (m[4] ?? "").trim() };
    case "class": return { ...base, fromCard: m[3] ?? "", arrow: m[4], toCard: m[5] ?? "", to: m[6], text: (m[7] ?? "").trim() };
    case "er": return { ...base, arrow: m[3], to: m[4], text: unquote(m[5].trim()) };
    case "sequence": return { ...base, arrow: m[3], mark: m[4], to: m[5], text: unescapeMessage(m[6].trim()) };
  }
}

/** The connectors (or messages), in the order Mermaid draws them. */
export function listLinks(type: EditType, code: string): Link[] {
  const out: Link[] = [];
  let inNote = false;
  code.split("\n").forEach((line, at) => {
    const text = line.trim();
    if (inNote) { inNote = !/^end note$/i.test(text); return; }
    if (type === "state" && /^note\s+(left|right)\s+of\s+[^:]+$/i.test(text)) { inNote = true; return; }
    if (text.startsWith("%%") || /^note\b/i.test(text)) return;
    const link = parse(type, line, at);
    if (link) out.push(link);
  });
  return out;
}

const oneLine = (t: string) => t.replace(/\s+/g, " ").trim();

function write(type: EditType, l: Link): string {
  const label = l.text ? ` : ${l.text}` : "";
  switch (type) {
    case "state": return `${l.indent}${l.from} --> ${l.to}${label}`;
    case "class": return `${l.indent}${[l.from, l.fromCard, l.arrow, l.toCard, l.to].filter(Boolean).join(" ")}${label}`;
    case "er": return `${l.indent}${l.from} ${l.arrow} ${l.to} : ${/^[\p{L}\p{N}_]+$/u.test(l.text) ? l.text : `"${l.text.replace(/"/g, "'")}"`}`;
    case "sequence": return `${l.indent}${l.from}${l.arrow}${l.mark}${l.to}: ${escapeMessage(l.text)}`;
  }
}

function change(type: EditType, code: string, n: number, edit: (l: Link) => Link): string {
  const link = listLinks(type, code)[n];
  if (!link) return code;
  const lines = code.split("\n");
  lines[link.at] = write(type, edit(link));
  return lines.join("\n");
}

export const setRelationText = (type: EditType, code: string, n: number, text: string) =>
  change(type, code, n, (l) => ({ ...l, text: oneLine(text) }));

export const swapEnds = (type: EditType, code: string, n: number) =>
  change(type, code, n, (l) => ({ ...l, from: l.to, to: l.from, fromCard: l.toCard, toCard: l.fromCard }));

/* Arrow kinds, offered as lists to choose from. */

export interface Choice {
  label: string;
  value: string;
  options: [string, string][];
}

/** Class relations: line style, head at the left, head at the right, and the usual side. */
const CLASS_KINDS = [
  { key: "inherit", name: "Inheritance", line: "--", left: "<|", right: "|>", usual: "left" },
  { key: "compose", name: "Composition", line: "--", left: "*", right: "*", usual: "left" },
  { key: "aggregate", name: "Aggregation", line: "--", left: "o", right: "o", usual: "left" },
  { key: "associate", name: "Association", line: "--", left: "<", right: ">", usual: "right" },
  { key: "depend", name: "Dependency", line: "..", left: "<", right: ">", usual: "right" },
  { key: "realise", name: "Realisation", line: "..", left: "<|", right: "|>", usual: "left" },
  { key: "solid", name: "Plain line", line: "--", left: "", right: "", usual: "left" },
  { key: "dashed", name: "Dashed line", line: "..", left: "", right: "", usual: "left" },
];

const classParts = (arrow: string) => /^(.*?)(--|\.\.)(.*)$/.exec(arrow) ?? ["", "", "--", ""];

function classKind(arrow: string): string {
  const [, left, line, right] = classParts(arrow);
  return CLASS_KINDS.find((k) => k.line === line && (left ? k.left === left && !right : right ? k.right === right : !k.left))?.key ?? "";
}

/** The new arrow, with its head kept at the end that has one now. */
function classArrow(old: string, key: string): string {
  const kind = CLASS_KINDS.find((k) => k.key === key);
  if (!kind) return old;
  const [, left, , right] = classParts(old);
  const side = left && !right ? "left" : right && !left ? "right" : kind.usual;
  return side === "left" ? `${kind.left}${kind.line}` : `${kind.line}${kind.right}`;
}

/** Entity ends: how many, written one way at the left of the line and another at the right. */
const COUNTS = [
  { key: "one", name: "Exactly one", left: "||", right: "||" },
  { key: "zeroOne", name: "Zero or one", left: "|o", right: "o|" },
  { key: "oneMany", name: "One or more", left: "}|", right: "|{" },
  { key: "zeroMany", name: "Zero or more", left: "}o", right: "o{" },
];

const MESSAGE_KINDS: [string, string][] = [
  ["->>", "Arrow"], ["-->>", "Dashed arrow"], ["->", "Line"], ["-->", "Dashed line"],
  ["-x", "Cross"], ["--x", "Dashed cross"], ["-)", "Open arrow"], ["--)", "Dashed open arrow"],
];

export function arrowChoices(type: EditType, code: string, n: number): Choice[] {
  const link = listLinks(type, code)[n];
  if (!link) return [];
  if (type === "class") return [{ label: "Arrow", value: classKind(link.arrow), options: CLASS_KINDS.map((k) => [k.key, k.name]) }];
  if (type === "sequence") return [{ label: "Arrow", value: link.arrow, options: MESSAGE_KINDS }];
  if (type !== "er") return [];
  const ends: [string, string][] = COUNTS.map((c) => [c.key, c.name]);
  return [
    { label: oneLine(link.from), value: COUNTS.find((c) => c.left === link.arrow.slice(0, 2))?.key ?? "", options: ends },
    { label: oneLine(link.to), value: COUNTS.find((c) => c.right === link.arrow.slice(4))?.key ?? "", options: ends },
    { label: "Line", value: link.arrow.slice(2, 4), options: [["--", "Solid"], ["..", "Dashed"]] },
  ];
}

/** Applies the pick from list number `which` of `arrowChoices`. */
export function setArrow(type: EditType, code: string, n: number, which: number, value: string): string {
  return change(type, code, n, (l) => {
    if (type === "class") return { ...l, arrow: classArrow(l.arrow, value) };
    if (type === "sequence") return { ...l, arrow: value };
    const parts = [l.arrow.slice(0, 2), l.arrow.slice(2, 4), l.arrow.slice(4)];
    const count = COUNTS.find((c) => c.key === value);
    if (which === 0 && count) parts[0] = count.left;
    if (which === 1 && count) parts[2] = count.right;
    if (which === 2) parts[1] = value;
    return { ...l, arrow: parts.join("") };
  });
}

/* Adding and removing. */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const STYLING = /^\s*(style|classDef|linkStyle)\b/;
/** The indent of the diagram's own statements, looking past any front matter. */
const bodyIndent = (lines: string[]) => {
  const header = lines.findIndex((l) => /^\s*(sequenceDiagram|stateDiagram|classDiagram|erDiagram)\b/.test(l));
  return /^[ \t]*/.exec(lines.slice(header + 1).find((l) => /^[ \t]+\S/.test(l)) ?? "")![0] || "    ";
};

/** Where new statements go: after the last one, above any styling. */
function end(lines: string[]): number {
  let at = lines.length;
  while (at > 0 && (!lines[at - 1].trim() || STYLING.test(lines[at - 1]))) at--;
  return at;
}

export function addRelation(type: EditType, code: string, from: string, to: string): string {
  const lines = code.split("\n");
  const link: Link = {
    at: 0, indent: bodyIndent(lines), from, to, fromCard: "", toCard: "", mark: "",
    arrow: type === "er" ? "||--o{" : type === "sequence" ? "->>" : "-->",
    text: type === "er" ? "has" : type === "sequence" ? "Message" : "",
  };
  lines.splice(end(lines), 0, write(type, link));
  return lines.join("\n");
}

/** A name without the parts that only describe it, such as "Box~T~" or "p[Person]". */
const bare = (name: string) => name.replace(/:::[\w-]+$/, "").replace(/~[^~]*~$/, "").replace(/\[[^\]]*\]$/, "");

export function deleteRelation(type: EditType, code: string, n: number): string {
  const link = listLinks(type, code)[n];
  if (!link) return code;
  const lines = code.split("\n");
  lines.splice(link.at, 1);
  if (type === "sequence") return keepOrder(code, lines.join("\n"));
  // A box mentioned nowhere else would vanish with its last connector, so it is declared.
  const alone = [...new Set([link.from, link.to])].filter((name) => {
    if (name === "[*]") return false;
    const mention = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(bare(name))}(?![\\p{L}\\p{N}_])`, "u");
    return !lines.some((l) => !STYLING.test(l) && mention.test(l));
  });
  lines.splice(link.at, 0, ...alone.map((name) => `${link.indent}${type === "class" ? "class " : ""}${name}`));
  return lines.join("\n");
}

/* Sequence participants. Their left-to-right order is the order they are first mentioned. */

const PARTICIPANT = /^([ \t]*(?:create[ \t]+)?(?:participant|actor)[ \t]+)(.+?)(?:[ \t]+as[ \t]+(.+?))?[ \t]*\r?$/;
const NOTE = /^\s*note\s+(?:over|left of|right of)\s+([^:]+):/i;

export function participants(code: string): string[] {
  const found = new Set<string>();
  const links = new Map(listLinks("sequence", code).map((l) => [l.at, l]));
  code.split("\n").forEach((line, at) => {
    const declared = PARTICIPANT.exec(line);
    if (declared) found.add(declared[2].replace(/@\{.*$/, "").trim());
    const note = NOTE.exec(line);
    if (note) for (const name of note[1].split(",")) found.add(name.trim());
    const link = links.get(at);
    if (link) { found.add(link.from); found.add(link.to); }
  });
  return [...found];
}

/** Writes a declaration for each participant, in order, under the header. */
function declare(code: string, names: string[]): string {
  const lines = code.split("\n");
  if (lines.some((l) => /^\s*(box\b|create\b)/.test(l))) return code; // moving these would change them
  const written = new Map<string, string>();
  const rest = lines.filter((line) => {
    const m = PARTICIPANT.exec(line);
    if (m) written.set(m[2].replace(/@\{.*$/, "").trim(), line);
    return !m;
  });
  const header = rest.findIndex((l) => /^\s*sequenceDiagram\b/.test(l));
  const indent = bodyIndent(rest);
  rest.splice(header + 1, 0, ...names.map((n) => written.get(n) ?? `${indent}participant ${n}`));
  return rest.join("\n");
}

/** Declares everyone if removing a line would move or lose a participant. */
function keepOrder(before: string, after: string): string {
  const order = participants(before);
  return participants(after).join("\n") === order.join("\n") ? after : declare(after, order);
}

/* The text on a box. */

export function getLabel(type: EditType, code: string, name: string): string {
  const id = escapeRe(name);
  const find = (re: RegExp) => re.exec(code)?.[1];
  if (type === "sequence") {
    for (const line of code.split("\n")) {
      const m = PARTICIPANT.exec(line);
      if (m && m[2].trim() === name) return m[3] ? unescapeMessage(m[3]) : name;
    }
    return name;
  }
  if (type === "state") {
    return find(new RegExp(`^[ \\t]*state[ \\t]+"([^"]*)"[ \\t]+as[ \\t]+${id}\\b`, "m"))
      ?? find(new RegExp(`^[ \\t]*${id}[ \\t]*:(?!::)[ \\t]*(.*?)[ \\t]*\\r?$`, "m")) ?? name;
  }
  if (type === "class") return find(new RegExp(`^[ \\t]*class[ \\t]+${id}(?:~[^~]*~)?\\["([^"]*)"\\]`, "m")) ?? name;
  const alias = find(new RegExp(`(?<![\\p{L}\\p{N}_-])${id}\\[([^\\]]*)\\]`, "u"));
  return alias ? unquote(alias) : name;
}

/** Gives a box new text; empty text, or its own name, goes back to showing the name. */
export function setLabel(type: EditType, code: string, name: string, text: string): string {
  const label = oneLine(text) === name ? "" : oneLine(text);
  const quoted = label.replace(/"/g, "'");
  const id = escapeRe(name);
  const lines = code.split("\n");
  const indent = bodyIndent(lines);

  if (type === "sequence") {
    const as = label ? ` as ${escapeMessage(label)}` : "";
    const declared = (all: string[]) => all.findIndex((l) => PARTICIPANT.exec(l)?.[2].trim() === name);
    let all = lines;
    if (declared(all) < 0) all = declare(code, participants(code)).split("\n");
    const at = declared(all);
    if (at < 0) all.splice(end(all), 0, `${indent}participant ${name}${as}`);
    else {
      const m = PARTICIPANT.exec(all[at])!;
      all[at] = `${m[1]}${m[2]}${as}`;
    }
    return all.join("\n");
  }

  if (type === "state") {
    const as = new RegExp(`^([ \\t]*)state[ \\t]+"[^"]*"[ \\t]+as[ \\t]+${id}[ \\t]*\\r?$`);
    const colon = new RegExp(`^([ \\t]*)${id}[ \\t]*:(?!::)`);
    const old = lines.findIndex((l) => as.test(l) || colon.test(l));
    if (old >= 0) {
      const pad = /^[ \t]*/.exec(lines[old])![0];
      const next = lines.filter((l, i) => i === old || !(as.test(l) || colon.test(l)));
      next[old] = label ? `${pad}${name} : ${label}` : `${pad}${name}`;
      return next.join("\n");
    }
    if (!label) return code;
    // Beside its first mention, so a state inside another stays inside it.
    const mention = new RegExp(`(?<![\\p{L}\\p{N}_])${id}(?![\\p{L}\\p{N}_])`, "u");
    const first = lines.findIndex((l) => !STYLING.test(l) && mention.test(l));
    const at = first < 0 ? end(lines) : first + 1;
    lines.splice(at, 0, `${first < 0 ? indent : /^[ \t]*/.exec(lines[first])![0]}${name} : ${label}`);
    return lines.join("\n");
  }

  // Class and entity diagrams take the text in brackets after the name.
  const keyword = type === "class" ? "class[ \\t]+" : "";
  const declaration = new RegExp(`^([ \\t]*${keyword}${id}(?:~[^~]*~)?)(\\[[^\\]]*\\])?([ \\t]*(?::::[\\w-]+)?[ \\t]*(?:\\{.*)?)\\r?$`);
  const bracket = label ? `["${quoted}"]` : "";
  const at = lines.findIndex((l) => declaration.test(l));
  if (at >= 0) {
    const m = declaration.exec(lines[at])!;
    lines[at] = `${m[1]}${bracket}${m[3]}`;
  } else if (label) {
    lines.splice(end(lines), 0, `${indent}${type === "class" ? "class " : ""}${name}${bracket}`);
  }
  return lines.join("\n");
}
