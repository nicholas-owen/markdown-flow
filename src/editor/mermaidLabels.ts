/**
 * Editing for diagrams that are mostly labels: timeline, kanban, user journey, tree view,
 * fishbone, architecture, mindmap, git, Sankey and Venn. Each clickable part has an id such as "task:2", and a few fields;
 * every field knows the spot in its line where its value is written.
 */
import { put, statements, type ChartField, type ChartPart } from "./mermaidCharts";
import { getThemeVariable, setThemeVariable } from "./mermaidInit";
import { readCss, writeCss } from "./mermaidSequenceStyle";
import { textColorFor } from "./mermaidStyle";

export type LabelType = "timeline" | "kanban" | "journey" | "treeview" | "fishbone" | "architecture" | "mindmap" | "git" | "sankey" | "venn";

type Line = ReturnType<typeof statements>["body"][number];

/** Which of these a diagram is, from its header line. */
export function labelType(head: string): LabelType | null {
  if (/^timeline\b/.test(head)) return "timeline";
  if (/^kanban\b/.test(head)) return "kanban";
  if (/^journey\b/.test(head)) return "journey";
  if (/^treeView(-beta)?\b/.test(head)) return "treeview";
  if (/^ishikawa(-beta)?\b/.test(head)) return "fishbone";
  if (/^architecture(-beta)?\b/.test(head)) return "architecture";
  if (/^mindmap\b/.test(head)) return "mindmap";
  if (/^gitGraph\b/.test(head)) return "git";
  if (/^sankey(-beta)?\b/.test(head)) return "sankey";
  if (/^venn-beta\b/.test(head)) return "venn";
  return null;
}

type Field = ChartField & { set: (lines: string[], value: string) => boolean };
interface Item { id: string; heading: string; text: string; fields: Field[] }

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const unquote = (s: string) => { const t = s.trim(); return t.length > 1 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t; };
/** Plain words as they are, anything else in double quotes. */
const maybeQuoted = (s: string) => (/^[\p{L}\p{N} _.,-]+$/u.test(oneLine(s)) ? oneLine(s) : `"${oneLine(s).replace(/"/g, "'")}"`);
/** Text that cannot hold a colon (it would start the next field), and is never empty. */
const noColon = (s: string) => (oneLine(s) && !s.includes(":") ? oneLine(s) : null);

/** Replaces `from`–`to` of a line's text (without its indent) with what `format` makes of the value. */
const spot = (line: Line, from: number, to: number, format: (v: string) => string | null) =>
  (lines: string[], value: string) => {
    const text = format(value);
    if (text === null) return false;
    put(lines, line, line.text.slice(0, from) + text + line.text.slice(to));
    return true;
  };

const text = (key: string, label: string, value: string, set: Field["set"]): Field => ({ key, label, kind: "text", value, set });

/** The part of a line after a keyword, such as the title in "title My day". */
function afterKeyword(line: Line, id: string, heading: string, format: (v: string) => string | null = (v) => oneLine(v) || null): Item {
  const at = line.text.search(/\s/) + 1;
  const value = line.text.slice(at).trim();
  return { id, heading, text: value, fields: [text("text", "Text", value, spot(line, at, line.text.length, format))] };
}

/** "a : b : c" split at its colons, each piece with where its text starts and ends. */
function pieces(t: string): { from: number; to: number; value: string }[] {
  const out: { from: number; to: number; value: string }[] = [];
  let start = 0;
  for (let i = 0; i <= t.length; i++) {
    if (i < t.length && t[i] !== ":") continue;
    const raw = t.slice(start, i);
    const from = start + (raw.length - raw.trimStart().length);
    out.push({ from, to: Math.max(from, i - (raw.length - raw.trimEnd().length)), value: raw.trim() });
    start = i + 1;
  }
  return out;
}

// ---- Timeline: title, sections, and periods with their events ("2025 : Idea : Sketch").

function readTimeline(code: string, body: Line[]): Item[] {
  const items: Item[] = [];
  // Sections take the colours; without sections, each period has its own.
  const bySection = body.some((l) => /^section\s/.test(l.text));
  let sections = 0, periods = 0, events = 0;
  for (const line of body.slice(1)) {
    const t = line.text;
    if (/^title\s/.test(t)) items.push(afterKeyword(line, "title", "Title"));
    else if (/^section\s/.test(t)) {
      const s = afterKeyword(line, `section:${sections}`, "Section", noColon);
      s.heading = `Section "${s.text}"`;
      if (sections < 12) s.fields.push(timelineColour(code, sections));
      sections++;
      items.push(s);
    }
    else if (/^acc(Title|Descr)\b/.test(t)) continue;
    else {
      pieces(t).forEach((p, n) => {
        if (n === 0 && !p.value) return; // a line of more events for the period above
        const fields = [text("text", "Text", p.value, spot(line, p.from, p.to, noColon))];
        if (n === 0 && !bySection && periods < 12) fields.push(timelineColour(code, periods));
        const id = n === 0 ? `period:${periods++}` : `event:${events++}`;
        items.push({ id, heading: `${n === 0 ? "Period" : "Event"} "${p.value}"`, text: p.value, fields });
      });
    }
  }
  return items;
}

// ---- Kanban: columns, and the cards under them ("id[Text]@{ assigned: 'Me' }").

const PRIORITIES: [string, string][] = [["", "Not set"], ["Very High", "Very high"], ["High", "High"], ["Low", "Low"], ["Very Low", "Very low"]];

/** The settings in "@{ a: 'x', b: y }", or null if they are written in a way not followed here. */
function readMeta(t: string): [string, string][] | null {
  const inner = /^\s*@\{(.*)\}\s*$/.exec(t)?.[1];
  if (inner === undefined) return t.trim() ? null : [];
  const out: [string, string][] = [];
  for (const part of inner.split(/,(?=(?:[^'"]*['"][^'"]*['"])*[^'"]*$)/)) {
    if (!part.trim()) continue;
    const m = /^\s*(\w+)\s*:\s*(.*?)\s*$/.exec(part);
    if (!m) return null;
    out.push([m[1], m[2].replace(/^(['"])([\s\S]*)\1$/, "$2")]);
  }
  return out;
}
const writeMeta = (meta: [string, string][]) => {
  const kept = meta.filter(([, v]) => v);
  return kept.length ? `@{ ${kept.map(([k, v]) => `${k}: '${v.replace(/'/g, "")}'`).join(", ")} }` : "";
};

/**
 * A theme colour, with readable text to go on it, set in the diagram's own init line.
 * Mermaid has no statement for these colours.
 */
function themeColour(code: string, key: string, labelKey: string): Field {
  return {
    key: "colour", label: "Colour", kind: "colour", value: getThemeVariable(code, [key]) ?? "", swatches: "fill",
    set: (lines, v) => {
      let next = setThemeVariable(lines.join("\n"), [key], v || null);
      if (next !== null) next = setThemeVariable(next, [labelKey], v ? textColorFor(v) : null);
      if (next === null) return false;
      lines.splice(0, lines.length, ...next.split("\n"));
      return true;
    },
  };
}

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const HEX = /^#[0-9a-fA-F]{3,8}$/;

/** Rules filling `shapes` under `prefix`, with readable text: `text` pairs a selector with "fill" (SVG text) or "color" (HTML labels). */
function fillRules(prefix: string, shapes: string[], text: [string, "fill" | "color"][], v: string): string {
  const on = textColorFor(v);
  return [
    `${shapes.map((s) => `${prefix} ${s}`).join(", ")} { fill: ${v} !important; stroke: ${v} !important; }`,
    ...text.map(([sel, prop]) => `${prefix} ${sel} { ${prop}: ${on} !important; }`),
  ].join(" ");
}

/** The front matter's CSS with every rule whose selector starts with one of `prefixes` taken out. */
const without = (css: string, prefixes: string[]) =>
  css.replace(new RegExp(`(?:${prefixes.map(esc).join("|")})[ \\t{][^{}]*\\{[^{}]*\\}\\s*`, "g"), "").trim();

/** Replaces the front matter's CSS in `lines`; false if it is written in a way not handled here. */
function putCss(lines: string[], change: (css: string) => string): boolean {
  const now = lines.join("\n");
  const css = readCss(now);
  if (css === null) return false;
  lines.splice(0, lines.length, ...writeCss(now, change(css).trim()).split("\n"));
  return true;
}

/**
 * A colour as CSS rules in the front matter, for the parts whose selectors start with one of
 * `prefixes` (the first is the one filled). Used where Mermaid's own theme colours are
 * lightened, darkened or share one text colour, so a dark colour would get dark text.
 */
function cssColour(code: string, prefixes: string[], rules: (v: string) => string, label = "Colour"): Field {
  const value = new RegExp(`${esc(prefixes[0])} [^{]*\\{ fill: (#[0-9a-fA-F]{3,8})`).exec(readCss(code) ?? "")?.[1] ?? "";
  return {
    key: "colour", label, kind: "colour", value, swatches: "fill",
    set: (lines, v) => (!v || HEX.test(v)) && putCss(lines, (css) => `${without(css, prefixes)} ${v ? rules(v) : ""}`),
  };
}

/** A kanban column's colour. Mermaid numbers columns from 1. */
const columnColour = (code: string, n: number) => {
  const at = `.section-${n + 1}`;
  return cssColour(code, [at], (v) => fillRules(at, ["rect"], [[".cluster-label", "color"]], v));
};

/**
 * A timeline section's colour (or a period's, in a timeline without sections), with its
 * periods and events. Mermaid numbers them from -1, and reuses its 12 colours after that.
 */
const timelineColour = (code: string, n: number) => {
  const at = `.timeline-node.section-${n - 1}`;
  return cssColour(code, [at], (v) => fillRules(at, ["rect", "path", "circle"], [["text", "fill"]], v));
};

function readKanban(code: string, body: Line[]): Item[] {
  const items: Item[] = [];
  const columnIndent = body[1]?.indent.length ?? 0;
  let columns = 0, cards = 0;
  for (const line of body.slice(1)) {
    const m = /^([^\s[@]*)\[(.*)\]((?:\s*@\{.*\})?)\s*$/.exec(line.text);
    if (!m) continue;
    const from = m[1].length + 1;
    const to = from + m[2].length;
    const value = unquote(m[2]);
    const format = (v: string) => (!oneLine(v) ? null : /[[\]"]/.test(v) || /^\s|\s$/.test(v) ? `"${oneLine(v).replace(/"/g, "'")}"` : oneLine(v));
    const fields = [text("text", "Text", value, spot(line, from, to, format))];
    if (line.indent.length <= columnIndent) {
      fields.push(columnColour(code, columns));
      items.push({ id: `column:${columns++}`, heading: `Column "${value}"`, text: value, fields });
      continue;
    }
    const meta = readMeta(m[3]);
    if (meta) {
      const get = (k: string) => meta.find(([key]) => key === k)?.[1] ?? "";
      const setMeta = (k: string) => spot(line, to + 1, line.text.length, (v) => {
        const next = meta.some(([key]) => key === k) ? meta.map(([key, old]): [string, string] => [key, key === k ? oneLine(v) : old]) : [...meta, [k, oneLine(v)] as [string, string]];
        return writeMeta(next); // straight after the "]": Mermaid takes no space there
      });
      const priority = get("priority");
      const options = PRIORITIES.some(([v]) => v === priority) ? PRIORITIES : [...PRIORITIES, [priority, priority] as [string, string]];
      fields.push(
        text("assigned", "Assigned", get("assigned"), setMeta("assigned")),
        { key: "priority", label: "Priority", kind: "choice", value: priority, options, set: setMeta("priority") },
        text("ticket", "Ticket", get("ticket"), setMeta("ticket")),
      );
    }
    items.push({ id: `card:${cards++}`, heading: `Card "${value}"`, text: value, fields });
  }
  return items;
}

// ---- User journey: title, sections, and tasks ("Make tea: 5: Me, Cat").

function readJourney(body: Line[]): Item[] {
  const items: Item[] = [];
  let sections = 0, tasks = 0;
  for (const line of body.slice(1)) {
    const t = line.text;
    if (/^title\s/.test(t)) items.push(afterKeyword(line, "title", "Title"));
    else if (/^section\s/.test(t)) { const s = afterKeyword(line, `section:${sections++}`, "Section", noColon); s.heading = `Section "${s.text}"`; items.push(s); }
    else if (/^acc(Title|Descr)\b/.test(t)) continue;
    else {
      const [name, score, people] = pieces(t);
      if (!score) continue;
      const end = t.length;
      const setPeople = people
        ? spot(line, score.to, end, (v) => (oneLine(v) ? `: ${oneLine(v).replace(/:/g, "")}` : ""))
        : spot(line, end, end, (v) => (oneLine(v) ? `: ${oneLine(v).replace(/:/g, "")}` : ""));
      items.push({
        id: `task:${tasks++}`, heading: `Task "${name.value}"`, text: name.value,
        fields: [
          text("text", "Name", name.value, spot(line, name.from, name.to, noColon)),
          { key: "score", label: "Score", kind: "number", value: score.value, min: 1, max: 5,
            set: spot(line, score.from, score.to, (v) => (/^[1-5]$/.test(v.trim()) ? v.trim() : null)) },
          text("people", "People", people?.value ?? "", setPeople),
        ],
      });
    }
  }
  return items;
}

// ---- Tree view and fishbone: one name per line, nested by indent.

function readLines(body: Line[], what: (n: number) => string, quoteAll: boolean): Item[] {
  return body.slice(1).map((line, n) => {
    const value = unquote(line.text);
    const quotedNow = line.text.startsWith('"');
    const format = (v: string) => (!oneLine(v) ? null : quotedNow || quoteAll && !/^[\p{L}\p{N} _.-]+$/u.test(oneLine(v)) ? `"${oneLine(v).replace(/"/g, "'")}"` : oneLine(v));
    return { id: `node:${n}`, heading: `${what(n)} "${value}"`, text: value, fields: [text("text", "Name", value, spot(line, 0, line.text.length, format))] };
  });
}

// ---- Architecture: groups and services ("service db(database)[Database] in app").

const ICONS: [string, string][] = [["cloud", "Cloud"], ["database", "Database"], ["disk", "Disk"], ["internet", "Internet"], ["server", "Server"]];

function readArchitecture(body: Line[]): Item[] {
  const items: Item[] = [];
  let groups = 0;
  for (const line of body.slice(1)) {
    const m = /^(service|group)(\s+)([\w-]+)(\s*)(?:\(([^)]*)\))?\[/.exec(line.text);
    if (!m) continue;
    const open = m[0].length;
    const close = line.text[open] === '"' ? line.text.indexOf('"]', open + 1) + 1 : line.text.indexOf("]", open);
    if (close < open) continue;
    const value = unquote(line.text.slice(open, close));
    const iconAt = m[1].length + m[2].length + m[3].length + m[4].length;
    const icon = m[5] ?? "";
    const iconSet = m[5] === undefined
      ? spot(line, iconAt, iconAt, (v) => (v ? `(${v})` : ""))
      : spot(line, iconAt, iconAt + icon.length + 2, (v) => (v ? `(${v})` : null));
    const options = ICONS.some(([v]) => v === icon) || !icon ? ICONS : [...ICONS, [icon, icon] as [string, string]];
    const id = m[1] === "service" ? `service:${m[3]}` : `group:${groups++}`;
    items.push({
      id, heading: `${m[1] === "service" ? "Service" : "Group"} "${value}"`, text: value,
      fields: [
        text("text", "Label", value, spot(line, open, close, (v) => (oneLine(v) ? maybeQuoted(v) : null))),
        { key: "icon", label: "Icon", kind: "choice", value: icon, options, set: iconSet },
      ],
    });
  }
  return items;
}

// ---- Mindmap: one node per line, its shape set by the brackets round its text.

const MIND_SHAPES: [string, string, string, string][] = [
  ["circle", "Circle", "((", "))"], ["bang", "Bang", "))", "(("], ["hexagon", "Hexagon", "{{", "}}"],
  ["square", "Square", "[", "]"], ["rounded", "Rounded", "(", ")"], ["cloud", "Cloud", ")", "("],
];
const MIND_CHOICES: [string, string][] = [["", "Plain"], ...MIND_SHAPES.map(([k, name]): [string, string] => [k, name])];

/** A node line as its name (if any), shape and text. */
function readMindNode(t: string): { name: string; shape: string; text: string } {
  for (const [key, , open, close] of MIND_SHAPES) {
    const at = t.indexOf(open);
    if (at < 0 || !t.endsWith(close) || t.length < at + open.length + close.length) continue;
    const name = t.slice(0, at);
    if (/[\s[\](){}]/.test(name)) continue;
    return { name, shape: key, text: unquote(t.slice(at + open.length, t.length - close.length)) };
  }
  return { name: "", shape: "", text: t };
}

function writeMindNode(name: string, shape: string, text: string): string | null {
  const clean = oneLine(text);
  if (!clean) return null;
  if (!shape) return /[[\](){}"]/.test(clean) ? null : clean; // a plain line cannot hold brackets
  const [, , open, close] = MIND_SHAPES.find(([k]) => k === shape)!;
  const inner = /[[\](){}"]/.test(clean) ? `"${clean.replace(/"/g, "'")}"` : clean;
  return `${name}${open}${inner}${close}`;
}

const MIND_SHAPE_PARTS = ["rect", "path", "circle", "polygon"];
const MIND_TEXT: [string, "fill" | "color"][] = [["text", "fill"], ["span", "color"]];
/** The class that colours one idea: its colour, without the #. */
const MIND_CLASS = /(^|\s)mf-c([0-9a-fA-F]{3,8})(?=\s|$)/;

/**
 * Brings the CSS for one-idea colours in line with the class lines: a rule for each colour in
 * use, and none for the rest. `g.` makes these win over a branch's colour.
 */
function syncMindClasses(lines: string[]): boolean {
  const used = new Set<string>();
  for (const l of lines) {
    const t = l.trim();
    if (t.startsWith(":::")) for (const m of t.slice(3).matchAll(new RegExp(MIND_CLASS, "g"))) used.add(m[2].toLowerCase());
  }
  return putCss(lines, (css) => [
    without(css, ["g.mindmap-node.mf-c"]).replace(/g\.mindmap-node\.mf-c[^{}]*\{[^{}]*\}\s*/g, "").trim(),
    ...[...used].map((hex) => fillRules(`g.mindmap-node.mf-c${hex}`, MIND_SHAPE_PARTS, MIND_TEXT, `#${hex}`)),
  ].join(" "));
}

/** One idea's colour, as a class on the `:::` line after it. */
function ideaColour(line: Line, decorations: Line[]): Field {
  const classLine = decorations.find((d) => d.text.startsWith(":::"));
  const hex = classLine ? MIND_CLASS.exec(classLine.text.slice(3))?.[2] : undefined;
  return {
    key: "colour", label: "Colour", kind: "colour", value: hex ? `#${hex.toLowerCase()}` : "", swatches: "fill",
    set: (lines, v) => {
      if (v && !HEX.test(v)) return false;
      const mine = v ? `mf-c${v.slice(1).toLowerCase()}` : "";
      if (classLine) {
        const others = classLine.text.slice(3).replace(new RegExp(MIND_CLASS, "g"), " ").trim();
        const classes = [others, mine].filter(Boolean).join(" ");
        if (classes) put(lines, classLine, `:::${classes}`);
        else lines.splice(classLine.i, 1);
      } else if (mine) {
        lines.splice(line.i + 1, 0, `${line.indent}:::${mine}${lines[line.i].endsWith("\r") ? "\r" : ""}`);
      }
      return syncMindClasses(lines);
    },
  };
}

/**
 * A top-level idea's colour, which is its whole branch's: the ideas under it and the lines
 * joining them. Mermaid numbers branches from 0 and reuses its 11 colours after that.
 */
function branchColour(code: string, n: number): Field {
  const node = `.mindmap-node.section-${n}`, edge = `.section-edge-${n}`;
  return cssColour(code, [node, edge], (v) => `${fillRules(node, MIND_SHAPE_PARTS, MIND_TEXT, v)} ${edge} { stroke: ${v} !important; }`, "Branch");
}

function readMindmap(code: string, body: Line[]): Item[] {
  // Each idea with the "::" lines (icon, classes) that follow it.
  const ideas: { line: Line; decorations: Line[] }[] = [];
  for (const line of body.slice(1)) {
    if (line.text.startsWith("::")) ideas[ideas.length - 1]?.decorations.push(line);
    else ideas.push({ line, decorations: [] });
  }
  // An idea's parent is the nearest one above it with less indent.
  const stack: { indent: number; root: boolean }[] = [];
  let branches = 0;
  return ideas.map(({ line, decorations }, n) => {
    while (stack.length && stack[stack.length - 1].indent >= line.indent.length) stack.pop();
    const topLevel = n > 0 && stack.length === 1 && stack[0].root;
    stack.push({ indent: line.indent.length, root: n === 0 });
    const node = readMindNode(line.text);
    const write = (shape: string, text: string) => spot(line, 0, line.text.length, () => writeMindNode(node.name, shape, text));
    const fields: Field[] = [
      text("text", "Text", node.text, (lines, v) => write(node.shape, v)(lines, v)),
      { key: "shape", label: "Shape", kind: "choice", value: node.shape, options: MIND_CHOICES,
        set: (lines, v) => MIND_CHOICES.some(([k]) => k === v) && write(v, node.text)(lines, v) },
    ];
    if (!topLevel) fields.push(ideaColour(line, decorations));
    else if (branches < 11) fields.push(branchColour(code, branches));
    if (topLevel) branches++;
    return { id: `node:${n}`, heading: `${n === 0 ? "Centre" : "Idea"} "${node.text}"`, text: node.text, fields };
  });
}

// ---- Git: commits (and merges) with their id, tag and type; branches with their name and colour.

const COMMIT_TYPES: [string, string][] = [["", "Normal"], ["REVERSE", "Reverse"], ["HIGHLIGHT", "Highlight"]];
const attr = (t: string, key: string) => new RegExp(`\\s${key}:\\s*("[^"]*"|\\S+)`).exec(` ${t}`)?.[1];
/** Sets, adds or (for an empty value) removes `key: value` on a commit line. */
function setAttr(t: string, key: string, value: string): string {
  const shown = key === "type" ? value : `"${oneLine(value).replace(/"/g, "'")}"`;
  const re = new RegExp(`(\\s)${key}:\\s*("[^"]*"|\\S+)`);
  if (re.test(t)) return value ? t.replace(re, `$1${key}: ${shown}`) : t.replace(new RegExp(`\\s+${key}:\\s*("[^"]*"|\\S+)`), "");
  return value ? `${t} ${key}: ${shown}` : t;
}
const BRANCH_WORDS = /^(branch|checkout|switch|merge)(\s+)("[^"]+"|[^\s"]+)/;

function readGit(code: string, body: Line[]): Item[] {
  const items: Item[] = [];
  const main = /mainBranchName["']?\s*:\s*["']([^"']+)["']/.exec(code)?.[1] ?? "main";
  const branches = [main, ...body.slice(1).flatMap((l) => (/^branch\s/.test(l.text) ? [unquote(BRANCH_WORDS.exec(l.text)![3])] : []))];
  const ordered = body.some((l) => /^branch\s.*\border:/.test(l.text)) || /mainBranchOrder/.test(code);
  const ids = body.flatMap((l) => (/^(commit|merge)\b/.test(l.text) ? [unquote(attr(l.text, "id") ?? "")] : [])).filter(Boolean);
  let commits = 0;
  for (const line of body.slice(1)) {
    if (/^cherry-pick\b/.test(line.text)) { commits++; continue; }
    if (!/^(commit|merge\s)/.test(line.text)) continue;
    const n = commits++;
    const id = unquote(attr(line.text, "id") ?? "");
    const tag = unquote(attr(line.text, "tag") ?? "");
    const type = attr(line.text, "type") ?? "";
    const change = (key: string, check: (v: string) => boolean = () => true) => (lines: string[], v: string) => {
      if (!check(v)) return false;
      put(lines, line, setAttr(line.text, key, v));
      return true;
    };
    items.push({
      id: `commit:${n}`, heading: id ? `Commit "${id}"` : `Commit ${n + 1}`, text: id,
      fields: [
        text("id", "ID", id, (lines, v) => {
          const next = oneLine(v).replace(/"/g, "'");
          if (next === id) return true;
          // Another commit's id, or one a cherry-pick or merge names, is not taken or dropped.
          if (next && ids.includes(next)) return false;
          const named = new RegExp(`\\b(id|parent):\\s*"${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`);
          const others = lines.filter((l, i) => i !== line.i && named.test(l));
          if (id && others.length && !next) return false;
          if (!change("id")(lines, next)) return false;
          if (id) lines.forEach((l, i) => { if (i !== line.i) lines[i] = l.replace(new RegExp(named.source, "g"), `$1: "${next}"`); });
          return true;
        }),
        text("tag", "Tag", tag, change("tag")),
        { key: "type", label: "Type", kind: "choice", value: type, options: COMMIT_TYPES, set: change("type", (v) => COMMIT_TYPES.some(([k]) => k === v)) },
      ],
    });
  }
  branches.forEach((name, n) => {
    const fields: Field[] = [];
    if (n > 0) fields.push(text("name", "Name", name, (lines, v) => {
      const next = oneLine(v);
      if (!next || /[\s"]/.test(next) || next !== name && branches.includes(next)) return false;
      for (const line of body) {
        const m = BRANCH_WORDS.exec(line.text);
        if (m && unquote(m[3]) === name) put(lines, line, `${m[1]}${m[2]}${next}${line.text.slice(m[0].length)}`);
      }
      return true;
    }));
    if (!ordered) {
      const k = n % 8;
      fields.push(themeColour(code, `git${k}`, `gitBranchLabel${k}`));
    }
    items.push({ id: `branch:${n}`, heading: `Branch "${name}"`, text: name, fields });
  });
  return items;
}

// ---- Sankey: rows of "from,to,amount"; a node is a name used in those rows.

/** A CSV row's three cells, or null for one written in a way not followed here. */
function csvRow(t: string): string[] | null {
  const cells: string[] = [];
  let at = 0;
  while (at <= t.length) {
    if (t[at] === '"') {
      let end = at + 1;
      let cell = "";
      while (end < t.length) {
        if (t[end] === '"' && t[end + 1] === '"') { cell += '"'; end += 2; } else if (t[end] === '"') break; else cell += t[end++];
      }
      if (t[end] !== '"') return null;
      cells.push(cell);
      at = end + 1;
      if (at < t.length && t[at] !== ",") return null;
      at++;
    } else {
      const end = t.indexOf(",", at);
      cells.push(t.slice(at, end < 0 ? t.length : end).trim());
      at = end < 0 ? t.length + 1 : end + 1;
    }
  }
  return cells.length === 3 ? cells : null;
}
const csvCell = (s: string) => (/[,"]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s);

function readSankey(body: Line[]): Item[] {
  const rows = body.slice(1).flatMap((line) => { const cells = csvRow(line.text); return cells ? [{ line, cells }] : []; });
  const names: string[] = [];
  for (const { cells } of rows) for (const c of cells.slice(0, 2)) if (!names.includes(c)) names.push(c);
  const write = (lines: string[], line: Line, cells: string[]) => put(lines, line, cells.map(csvCell).join(","));
  return [
    ...names.map((name, n): Item => ({
      id: `node:${n}`, heading: `Node "${name}"`, text: name,
      fields: [text("text", "Name", name, (lines, v) => {
        const next = oneLine(v);
        // A name already used would join the two nodes into one.
        if (!next || next !== name && names.includes(next)) return false;
        for (const { line, cells } of rows) if (cells[0] === name || cells[1] === name) write(lines, line, cells.map((c, i) => (i < 2 && c === name ? next : c)));
        return true;
      })],
    })),
    ...rows.map(({ line, cells }, n): Item => ({
      id: `flow:${n}`, heading: `Flow "${cells[0]}" to "${cells[1]}"`, text: cells[2],
      fields: [{ key: "value", label: "Amount", kind: "number", value: cells[2], min: 0,
        set: (lines, v) => {
          const amount = Number(v.trim());
          if (!v.trim() || !Number.isFinite(amount) || amount <= 0) return false;
          write(lines, line, [cells[0], cells[1], String(amount)]);
          return true;
        } }],
    })),
  ];
}

// ---- Venn: sets and overlaps (label, size, colour), the text placed in them, and the title.

const VENN_ID = String.raw`(?:"[^"]*"|[A-Za-z_][A-Za-z0-9\-_]*)`;
const VENN_IDS = String.raw`${VENN_ID}(?:\s*,\s*${VENN_ID})*`;
const VENN_LABEL = String.raw`\[(?:"[^"]*"|[^\]"]+)\]`;
const VENN_NUM = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)`;
/** set/union: ids, then an optional [label] and ": size". */
const VENN_AREA = new RegExp(String.raw`^(set|union)(\s+)(${VENN_IDS})(\s*)(${VENN_LABEL})?(\s*:\s*(${VENN_NUM}))?\s*$`);
/** text: the area's ids (unless indented under a set), then the item's id or "text", then an optional [label]. */
const VENN_TEXT = new RegExp(String.raw`^text\s+(?:(${VENN_IDS})\s+)?("[^"]*"|${VENN_NUM}|[A-Za-z_][A-Za-z0-9\-_]*)(\s*)(${VENN_LABEL})?\s*$`);
const VENN_STYLE = new RegExp(String.raw`^style\s+(${VENN_IDS})\s+(.+)$`);

/** An area's key, as Mermaid matches styles and text to areas: its sets, unquoted and sorted. */
const vennKey = (ids: string) => ids.split(",").map((id) => unquote(id.trim())).sort().join("|");
const vennLabel = (bracket: string | undefined) => (bracket ? unquote(bracket.slice(1, -1)) : "");
/** A label in brackets, quoted (so it can hold anything but a double quote). */
const vennBracket = (v: string) => `["${oneLine(v).replace(/"/g, "'")}"]`;

/** The `style` statement's fields for one area, from its last style line. */
function vennStyle(body: Line[], key: string): { line?: Line; fields: [string, string][] } {
  const line = [...body].reverse().find((l) => { const m = VENN_STYLE.exec(l.text); return m && vennKey(m[1]) === key; });
  if (!line) return { fields: [] };
  const fields = VENN_STYLE.exec(line.text)![2].split(/,(?![^(]*\))/).map((f) => f.split(":").map((x) => x.trim()) as [string, string]);
  return { line, fields: fields.filter((f) => f.length === 2 && f[0]) };
}

/**
 * An area's fill. On a set Mermaid draws it faintly, with a full outline and darker text; on an
 * overlap it is solid, so the text is given a readable colour too.
 */
function vennColour(body: Line[], key: string, ids: string, overlap: boolean): Field {
  const style = vennStyle(body, key);
  const fill = style.fields.find(([k]) => k === "fill")?.[1] ?? "";
  return {
    key: "colour", label: "Colour", kind: "colour", value: HEX.test(fill) ? fill.toLowerCase() : "", swatches: "fill",
    set: (lines, v) => {
      if (v && !HEX.test(v)) return false;
      if (!HEX.test(fill) && fill) return false; // an rgb() or named fill: left to the code
      const drop = overlap ? ["fill", "color"] : ["fill"];
      const kept = style.fields.filter(([k]) => !drop.includes(k));
      const next: [string, string][] = v ? [["fill", v], ...(overlap ? [["color", textColorFor(v)] as [string, string]] : []), ...kept] : kept;
      const text = next.map(([k, x]) => `${k}: ${x}`).join(", ");
      if (style.line) {
        if (text) put(lines, style.line, `style ${VENN_STYLE.exec(style.line.text)![1]} ${text}`);
        else lines.splice(style.line.i, 1);
      } else if (text) {
        const last = body[body.length - 1];
        lines.splice(last.i + 1, 0, `${body[1]?.indent ?? "    "}style ${ids} ${text}${lines[last.i].endsWith("\r") ? "\r" : ""}`);
      }
      return true;
    },
  };
}

function readVenn(body: Line[]): Item[] {
  const items: Item[] = [];
  let sets = 0, unions = 0, texts = 0;
  for (const line of body.slice(1)) {
    const t = line.text;
    if (/^title\s/.test(t)) {
      const item = afterKeyword(line, "title", "Title", (v) => (oneLine(v) && !/[#;]/.test(v) ? oneLine(v) : null));
      item.fields[0].label = "Title";
      items.push(item);
      continue;
    }
    const area = VENN_AREA.exec(t);
    if (area) {
      const [, word, gap, ids, space, bracket, , size] = area;
      const key = vennKey(ids);
      const overlap = word === "union";
      const id = overlap ? `union:${unions++}` : `set:${sets++}`;
      const shown = vennLabel(bracket) || (overlap ? "" : unquote(ids));
      const rewrite = (label: string, sz: string) => `${word}${gap}${ids}${label ? space : ""}${label}${sz ? `: ${sz}` : ""}`;
      const writeLabel = bracket ?? "", writeSize = size ?? "";
      items.push({
        id, heading: `${overlap ? "Overlap" : "Set"} "${shown || ids.replace(/\s/g, "")}"`, text: shown, fields: [
          text("text", "Label", vennLabel(bracket), (lines, v) => { put(lines, line, rewrite(oneLine(v) ? vennBracket(v) : "", writeSize)); return true; }),
          { key: "size", label: "Size", kind: "number", value: writeSize, min: 0,
            set: (lines, v) => { if (v.trim() && !(Number(v) > 0)) return false; put(lines, line, rewrite(writeLabel, v.trim())); return true; } },
          vennColour(body, key, ids, overlap),
        ],
      });
      continue;
    }
    const item = VENN_TEXT.exec(t);
    if (item) {
      const [, , name, , bracket] = item;
      const shown = vennLabel(bracket) || unquote(name);
      items.push({
        id: `text:${texts++}`, heading: `Text "${shown}"`, text: shown,
        fields: [text("text", "Text", shown, (lines, v) => {
          const clean = oneLine(v);
          if (!clean) return false;
          // Lines are trimmed, so the label (or else the name) ends the line. A quoted name is
          // the text itself; a plain name is an id, and gets a label after it.
          if (bracket) put(lines, line, t.slice(0, -bracket.length) + vennBracket(clean));
          else if (name.startsWith('"')) put(lines, line, `${t.slice(0, -name.length)}"${clean.replace(/"/g, "'")}"`);
          else put(lines, line, t + vennBracket(clean));
          return true;
        })],
      });
    }
  }
  return items;
}

function read(code: string): Item[] {
  const { body } = statements(code);
  switch (labelType(body[0]?.text ?? "")) {
    case "timeline": return readTimeline(code, body);
    case "kanban": return readKanban(code, body);
    case "journey": return readJourney(body);
    case "treeview": return readLines(body, () => "Item", false);
    case "fishbone": return readLines(body, (n) => (n === 0 ? "Problem" : "Cause"), false);
    case "architecture": return readArchitecture(body);
    case "mindmap": return readMindmap(code, body);
    case "git": return readGit(code, body);
    case "sankey": return readSankey(body);
    case "venn": return readVenn(body);
    default: return [];
  }
}

export function labelPart(code: string, id: string): ChartPart | null {
  const item = read(code).find((i) => i.id === id);
  return item ? { title: item.heading, fields: item.fields.map(({ set: _set, ...f }) => f) } : null;
}

export function setLabelField(code: string, id: string, key: string, value: string | null): string | null {
  const f = read(code).find((i) => i.id === id)?.fields.find((x) => x.key === key);
  if (!f) return null;
  const lines = code.split("\n");
  return f.set(lines, value ?? "") ? lines.join("\n") : null;
}

/** The parts in order, to check that a change kept them all. */
export function labelShape(code: string): string {
  return read(code).map((i) => i.id.replace(/:.*/, "")).join(",");
}

/** Tags a drawn Venn diagram: sets and overlaps by the sets they name, text in drawing order. */
function markVenn(code: string, items: Item[], out: Element, mark: (el: Element | null | undefined, id: string, name: string) => void) {
  const squash = (x: string | null | undefined) => (x ?? "").replace(/\s+/g, "");
  const title = items.find((i) => i.id === "title");
  const drawnTitle = out.querySelector("text.venn-title");
  if (title && drawnTitle && squash(drawnTitle.textContent) === squash(title.text)) mark(drawnTitle, "title", title.heading);

  // Each area's key, and each text item's area, as the code gives them.
  const areaIds: Record<string, string> = {};
  const textAreas: string[] = [];
  let sets = 0, unions = 0, current = "";
  for (const line of statements(code).body.slice(1)) {
    const area = VENN_AREA.exec(line.text);
    if (area) {
      current = vennKey(area[3]);
      areaIds[area[1] === "union" ? `union:${unions++}` : `set:${sets++}`] = current;
      continue;
    }
    const text = VENN_TEXT.exec(line.text);
    if (text) textAreas.push(text[1] && !line.indent ? vennKey(text[1]) : current);
  }
  for (const g of out.querySelectorAll("g[data-venn-sets]")) {
    const key = (g.getAttribute("data-venn-sets") ?? "").split("_").sort().join("|");
    const id = Object.keys(areaIds).find((k) => areaIds[k] === key);
    const item = id && items.find((i) => i.id === id);
    if (item) mark(g, item.id, item.heading);
  }
  // Text is drawn area by area, in the order each area first has text, keeping the code's order within one.
  const texts = items.filter((i) => i.id.startsWith("text:"));
  const order = [...new Set(textAreas)].flatMap((key) => texts.filter((_, n) => textAreas[n] === key));
  const drawn = [...out.querySelectorAll(".venn-text-node")];
  if (drawn.length === order.length && drawn.every((el, n) => squash(el.textContent) === squash(order[n].text))) {
    drawn.forEach((el, n) => mark(el.closest("foreignObject") ?? el, order[n].id, order[n].heading));
  }
}

/** Tags the drawn labels with their part ids, where the drawing matches the source. */
export function markLabels(code: string, out: Element, mark: (el: Element | null | undefined, id: string, name: string) => void): void {
  const items = read(code);
  const type = labelType(statements(code).body[0]?.text ?? "");
  const squash = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "");
  const same = (el: Element, item: Item) => squash(el.textContent) === squash(item.text);
  /** Pairs drawn elements with items of one kind, in order, if every text matches. */
  const inOrder = (els: Element[], kind: string, target: (el: Element) => Element = (el) => el) => {
    const these = items.filter((i) => i.id.startsWith(`${kind}:`));
    if (els.length !== these.length || !els.every((el, n) => same(el, these[n]))) return;
    els.forEach((el, n) => mark(target(el), these[n].id, these[n].heading));
  };
  const title = items.find((i) => i.id === "title");
  if (title) mark([...out.querySelectorAll('text[font-weight="bold"]')].find((t) => same(t, title)), "title", "Title");

  switch (type) {
    case "timeline": {
      const nodes = [...out.querySelectorAll("g.timeline-node")];
      const where = (g: Element) => (g.closest("g.eventWrapper") ? "event" : g.closest("g.taskWrapper") ? "period" : "section");
      for (const kind of ["section", "period", "event"]) inOrder(nodes.filter((g) => where(g) === kind), kind);
      break;
    }
    case "kanban":
      inOrder([...out.querySelectorAll("g.cluster")].map((g) => g.querySelector(".cluster-label") ?? g), "column", (el) => el.closest("g.cluster")!);
      inOrder([...out.querySelectorAll("g.node")].map((g) => g.querySelector(".nodeLabel") ?? g), "card", (el) => el.closest("g.node")!);
      break;
    case "journey":
      inOrder([...out.querySelectorAll("text.journey-section")], "section");
      inOrder([...out.querySelectorAll("text.task")], "task");
      break;
    case "treeview": {
      const labels = [...out.querySelectorAll("text.treeView-node-label")];
      inOrder(labels.length === items.length + 1 ? labels.slice(1) : labels, "node");
      break;
    }
    case "fishbone":
      inOrder([...out.querySelectorAll("text.ishikawa-head-label, text.ishikawa-label")], "node");
      break;
    case "architecture":
      for (const item of items.filter((i) => i.id.startsWith("service:"))) {
        const g = [...out.querySelectorAll("g.architecture-service")].find((s) => s.id.replace(/^mf-mmd-\d+-/, "") === `service-${item.id.slice(8)}`);
        mark(g, item.id, item.heading);
      }
      inOrder([...out.querySelectorAll(".architecture-groups text")], "group", (el) => el.parentElement ?? el);
      break;
    case "mindmap":
      for (const g of out.querySelectorAll("g.node.mindmap-node")) {
        const item = items.find((i) => i.id === `node:${/node_(\d+)$/.exec(g.id)?.[1]}`);
        if (item && same(g, item)) mark(g, item.id, item.heading);
      }
      break;
    case "git": markGit(code, items, out, mark);
      break;
    case "venn": markVenn(code, items, out, mark);
      break;
    case "sankey": {
      const nodes = items.filter((i) => i.id.startsWith("node:"));
      const named = (name: string) => nodes.find((i) => i.text === name);
      // Each box and its label, by the name on the label's first line.
      const labels = [...out.querySelectorAll("g.node-labels text")];
      const boxes = [...out.querySelectorAll("g.nodes g.node")];
      labels.forEach((t, n) => {
        const item = named((t.textContent ?? "").split("\n")[0].trim());
        if (!item) return;
        mark(t, item.id, item.heading);
        if (boxes.length === labels.length) { mark(boxes[n], item.id, item.heading); boxes[n].removeAttribute("tabindex"); }
      });
      // Flows are drawn in the order written, each as wide as its amount.
      const flows = items.filter((i) => i.id.startsWith("flow:"));
      const links = [...out.querySelectorAll("g.links g.link")];
      const widths = links.map((g, n) => Number(g.querySelector("path")?.getAttribute("stroke-width")) / Number(flows[n]?.text));
      if (links.length === flows.length && widths.every((w) => Number.isFinite(w) && Math.abs(w - widths[0]) < 0.01 * widths[0])) {
        links.forEach((g, n) => mark(g, flows[n].id, flows[n].heading));
      }
      break;
    }
  }
}

/** Commits are drawn in the order made: each one's shapes carry its id as a class. */
function markGit(code: string, items: Item[], out: Element, mark: (el: Element | null | undefined, id: string, name: string) => void) {
  const idOf = (el: Element) => [...el.classList].find((c) => c !== "commit" && c !== "commit-merge" && !/^commit(\d|-highlight|-reverse|-bullets)/.test(c));
  const shapes = [...out.querySelectorAll(".commit-bullets .commit")];
  const order: string[] = [];
  for (const s of shapes) { const id = idOf(s); if (id && !order.includes(id)) order.push(id); }
  const commits = items.filter((i) => i.id.startsWith("commit:"));
  // Cherry-picks make commits too, though they are not edited here.
  const total = statements(code).body.filter((l) => /^(commit\b|merge\s|cherry-pick\b)/.test(l.text)).length;
  if (order.length === total) {
    for (const c of commits) {
      const drawn = order[Number(c.id.slice(7))];
      const own = shapes.filter((s) => idOf(s) === drawn);
      own.forEach((s, k) => { mark(s, c.id, c.heading); if (k) s.removeAttribute("tabindex"); });
      const label = [...out.querySelectorAll("g.commit-labels text.commit-label")].find((t) => t.textContent === drawn);
      mark(label?.parentElement, c.id, c.heading);
    }
  }
  const branches = items.filter((i) => i.id.startsWith("branch:"));
  out.querySelectorAll("g.branchLabel").forEach((g) => {
    const item = branches.find((b) => b.text === g.textContent?.trim());
    if (item) mark(g, item.id, item.heading);
  });
}
