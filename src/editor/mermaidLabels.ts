/**
 * Text editing for diagrams that are mostly labels: timeline, kanban, user journey, tree view,
 * fishbone and architecture. Each clickable part has an id such as "task:2", and a few fields;
 * every field knows the spot in its line where its value is written.
 */
import { put, statements, type ChartField, type ChartPart } from "./mermaidCharts";

export type LabelType = "timeline" | "kanban" | "journey" | "treeview" | "fishbone" | "architecture";

type Line = ReturnType<typeof statements>["body"][number];

/** Which of these a diagram is, from its header line. */
export function labelType(head: string): LabelType | null {
  if (/^timeline\b/.test(head)) return "timeline";
  if (/^kanban\b/.test(head)) return "kanban";
  if (/^journey\b/.test(head)) return "journey";
  if (/^treeView(-beta)?\b/.test(head)) return "treeview";
  if (/^ishikawa(-beta)?\b/.test(head)) return "fishbone";
  if (/^architecture(-beta)?\b/.test(head)) return "architecture";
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

function readTimeline(body: Line[]): Item[] {
  const items: Item[] = [];
  let sections = 0, periods = 0, events = 0;
  for (const line of body.slice(1)) {
    const t = line.text;
    if (/^title\s/.test(t)) items.push(afterKeyword(line, "title", "Title"));
    else if (/^section\s/.test(t)) { const s = afterKeyword(line, `section:${sections++}`, "Section", noColon); s.heading = `Section "${s.text}"`; items.push(s); }
    else if (/^acc(Title|Descr)\b/.test(t)) continue;
    else {
      pieces(t).forEach((p, n) => {
        if (n === 0 && !p.value) return; // a line of more events for the period above
        const id = n === 0 ? `period:${periods++}` : `event:${events++}`;
        items.push({ id, heading: `${n === 0 ? "Period" : "Event"} "${p.value}"`, text: p.value, fields: [text("text", "Text", p.value, spot(line, p.from, p.to, noColon))] });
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

function readKanban(body: Line[]): Item[] {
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

function read(code: string): Item[] {
  const { body } = statements(code);
  switch (labelType(body[0]?.text ?? "")) {
    case "timeline": return readTimeline(body);
    case "kanban": return readKanban(body);
    case "journey": return readJourney(body);
    case "treeview": return readLines(body, () => "Item", false);
    case "fishbone": return readLines(body, (n) => (n === 0 ? "Problem" : "Cause"), false);
    case "architecture": return readArchitecture(body);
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
  }
}
