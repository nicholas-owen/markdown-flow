/**
 * Text editing for diagrams that are mostly labels: timeline, kanban, user journey, tree view,
 * fishbone and architecture. Each clickable part has an id such as "task:2", and a few fields;
 * every field knows the spot in its line where its value is written.
 */
import { put, statements, type ChartField, type ChartPart } from "./mermaidCharts";
import { getThemeVariable, setThemeVariable } from "./mermaidInit";
import { readCss, writeCss } from "./mermaidSequenceStyle";
import { textColorFor } from "./mermaidStyle";

export type LabelType = "timeline" | "kanban" | "journey" | "treeview" | "fishbone" | "architecture" | "mindmap" | "git" | "sankey";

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

/**
 * A colour as CSS rules in the front matter, for the parts under one class `prefix`: `shapes`
 * are filled, and `text` gets a readable colour (by `textProp`, "fill" for SVG text). Used where
 * Mermaid's own theme colours are lightened, darkened or share one text colour, so a dark
 * colour would get dark text.
 */
function cssColour(code: string, prefix: string, shapes: string[], text: string, textProp: "fill" | "color"): Field {
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mine = new RegExp(`${esc(prefix)} [^{}]*\\{[^{}]*\\}\\s*`, "g");
  const value = new RegExp(`${esc(prefix)} ${esc(shapes[0])}[^{]*\\{ fill: (#[0-9a-fA-F]{3,8})`).exec(readCss(code) ?? "")?.[1] ?? "";
  return {
    key: "colour", label: "Colour", kind: "colour", value, swatches: "fill",
    set: (lines, v) => {
      const now = lines.join("\n");
      const css = readCss(now);
      if (css === null || v && !/^#[0-9a-fA-F]{3,8}$/.test(v)) return false;
      const rules = v
        ? `${shapes.map((s) => `${prefix} ${s}`).join(", ")} { fill: ${v} !important; stroke: ${v} !important; } ${prefix} ${text} { ${textProp}: ${textColorFor(v)} !important; }`
        : "";
      const next = writeCss(now, `${css.replace(mine, "").trim()} ${rules}`.trim());
      lines.splice(0, lines.length, ...next.split("\n"));
      return true;
    },
  };
}

/** A kanban column's colour. Mermaid numbers columns from 1. */
const columnColour = (code: string, n: number) => cssColour(code, `.section-${n + 1}`, ["rect"], ".cluster-label", "color");

/**
 * A timeline section's colour (or a period's, in a timeline without sections), with its
 * periods and events. Mermaid numbers them from -1, and reuses its 12 colours after that.
 */
const timelineColour = (code: string, n: number) =>
  cssColour(code, `.timeline-node.section-${n - 1}`, ["rect", "path", "circle"], "text", "fill");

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

function readMindmap(body: Line[]): Item[] {
  return body.slice(1).filter((l) => !l.text.startsWith("::")).map((line, n) => {
    const node = readMindNode(line.text);
    const write = (shape: string, text: string) => spot(line, 0, line.text.length, () => writeMindNode(node.name, shape, text));
    return {
      id: `node:${n}`, heading: `${n === 0 ? "Centre" : "Idea"} "${node.text}"`, text: node.text,
      fields: [
        text("text", "Text", node.text, (lines, v) => write(node.shape, v)(lines, v)),
        { key: "shape", label: "Shape", kind: "choice", value: node.shape, options: MIND_CHOICES,
          set: (lines, v) => MIND_CHOICES.some(([k]) => k === v) && write(v, node.text)(lines, v) },
      ],
    };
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

function read(code: string): Item[] {
  const { body } = statements(code);
  switch (labelType(body[0]?.text ?? "")) {
    case "timeline": return readTimeline(code, body);
    case "kanban": return readKanban(code, body);
    case "journey": return readJourney(body);
    case "treeview": return readLines(body, () => "Item", false);
    case "fishbone": return readLines(body, (n) => (n === 0 ? "Problem" : "Cause"), false);
    case "architecture": return readArchitecture(body);
    case "mindmap": return readMindmap(body);
    case "git": return readGit(code, body);
    case "sankey": return readSankey(body);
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
