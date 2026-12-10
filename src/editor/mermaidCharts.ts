/**
 * Editing quadrant, XY and pie charts by clicking them. Each drawn part (a point, a bar, a
 * slice, a title...) is tagged with a part id such as "point:0" or "bar:1:2"; a part has fields
 * (text, numbers, colours) read from and written back to its line of the source. Colours Mermaid
 * has no statement for go into the diagram's own init line (see mermaidInit).
 */
import { labelPart, labelShape, labelType, markLabels, setLabelField, type LabelType } from "./mermaidLabels";
import { getThemeVariable, setThemeVariable } from "./mermaidInit";
import { textColorFor } from "./mermaidStyle";

export type ChartType = "quadrant" | "xy" | "pie" | "radar" | "treemap" | "gantt" | LabelType;

export interface ChartField {
  key: string;
  label: string;
  kind: "text" | "number" | "colour" | "choice";
  value: string;
  /** For a choice: each option's value and name. */
  options?: [string, string][];
  /** For colours: the full set of fills, or the few strong outline colours. */
  swatches?: "fill" | "outline";
  min?: number;
  max?: number;
}

export interface ChartPart {
  /** A heading for the palette, such as `Point "Task A"`. */
  title: string;
  fields: ChartField[];
}

export interface ChartContext {
  /** The app's own XY series colours in the current theme, used where the diagram sets none. */
  seriesColours: string[];
}

// ---- Lines

const FRONT = /^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/;
const blank = (m: string) => m.replace(/[^\n]/g, " ");

interface Line { i: number; text: string; indent: string }

/** The diagram's lines, numbered, without front matter, directives and comments. The first is the header. */
export function statements(code: string): { lines: string[]; body: Line[] } {
  const lines = code.split("\n");
  const masked = code.replace(FRONT, blank).replace(/%%\{[\s\S]*?\}%%/g, blank).split("\n");
  const body: Line[] = [];
  masked.forEach((m, i) => {
    const text = m.replace(/\r$/, "").trim();
    if (text && !text.startsWith("%%")) body.push({ i, text, indent: /^[ \t]*/.exec(lines[i])![0] });
  });
  return { lines, body };
}

/** Puts a line back with its indent (and a carriage return, if it had one). */
export const put = (lines: string[], line: Line, text: string) => {
  lines[line.i] = `${line.indent}${text}${lines[line.i].endsWith("\r") ? "\r" : ""}`;
};
/** A new line straight after the header, indented like the line after it. */
const insertAfterHeader = (lines: string[], body: Line[], text: string) => {
  const indent = body[1]?.indent || "    ";
  lines.splice(body[0].i + 1, 0, `${indent}${text}${lines[body[0].i].endsWith("\r") ? "\r" : ""}`);
};

export function chartType(code: string): ChartType | null {
  const head = statements(code).body[0]?.text ?? "";
  if (/^quadrantChart\b/.test(head)) return "quadrant";
  if (/^xychart(-beta)?\b/.test(head)) return "xy";
  if (/^pie\b/.test(head)) return "pie";
  if (/^radar(-beta)?\b/.test(head)) return "radar";
  if (/^treemap(-beta)?\b/.test(head)) return "treemap";
  if (/^gantt\b/.test(head)) return "gantt";
  return labelType(head);
}

// ---- Text and numbers

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
const unquote = (s: string) => { const t = s.trim(); return t.length > 1 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t; };
const quoted = (s: string) => `"${oneLine(s).replace(/"/g, "'")}"`;
/** Plain words stay as they are; anything else is quoted. */
const label = (s: string) => (/^[\p{L}\p{N} ]+$/u.test(oneLine(s)) ? oneLine(s) : quoted(s));
/** A number as Mermaid reads it, or null. */
const number = (s: string, min = -Infinity, max = Infinity) => {
  const t = s.trim();
  const n = Number(t);
  return t !== "" && Number.isFinite(n) && n >= min && n <= max ? String(n) : null;
};
/** Splits a [a, "b, c", d] list on the commas outside quotes. */
const splitList = (s: string) => {
  if (!s.trim()) return [];
  const items = [""];
  let inQuotes = false;
  for (const ch of s) {
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === "," && !inQuotes) items.push("");
    else items[items.length - 1] += ch;
  }
  return items.map(unquote);
};

const field = (key: string, labelText: string, value: string, extra: Partial<ChartField> = {}): ChartField =>
  ({ key, label: labelText, kind: "text", value, ...extra });
const colour = (key: string, labelText: string, value: string | undefined, swatches: "fill" | "outline" = "fill"): ChartField =>
  ({ key, label: labelText, kind: "colour", value: value ?? "", swatches });

// ---- Quadrant charts

interface QuadrantPoint { line: Line; name: string; cls: string; x: string; y: string; styles: [string, string][] }
interface Quadrant { title?: Line; x?: Line; y?: Line; quadrants: (Line | undefined)[]; points: QuadrantPoint[] }

const POINT = /^(.+?)(:::[\w-]+)?\s*:\s*\[\s*([^,\]]*?)\s*,\s*([^\]]*?)\s*\]\s*(.*)$/;
const parseStyles = (s: string): [string, string][] =>
  s.split(",").map((p) => p.split(":")).filter((p) => p.length === 2 && p[0].trim()).map(([k, v]) => [k.trim(), v.trim()]);

function readQuadrant(body: Line[]): Quadrant {
  const q: Quadrant = { quadrants: [], points: [] };
  for (const line of body.slice(1)) {
    const t = line.text;
    let m: RegExpExecArray | null;
    if (/^title\s/.test(t)) q.title = line;
    else if ((m = /^([xy])-axis\b/.exec(t))) q[m[1] as "x" | "y"] = line;
    else if ((m = /^quadrant-([1-4])\b/.exec(t))) q.quadrants[Number(m[1])] = line;
    else if (/^classDef\b/.test(t)) continue;
    else if ((m = POINT.exec(t))) q.points.push({ line, name: unquote(m[1]), cls: m[2] ?? "", x: m[3], y: m[4], styles: parseStyles(m[5]) });
  }
  return q;
}

/** An axis line's two labels: "Low effort --> High effort". */
const quadrantAxis = (line?: Line) => {
  const [from = "", to = ""] = (line?.text.replace(/^[xy]-axis\b\s*/, "") ?? "").split("-->");
  return { from: unquote(from), to: unquote(to) };
};
const afterKeyword = (line?: Line) => line?.text.replace(/^\S+\s*/, "") ?? "";

function quadrantPart(code: string, q: Quadrant, id: string): ChartPart | null {
  if (id === "title") return { title: "Title", fields: [field("text", "Title", afterKeyword(q.title))] };
  if (id === "x-axis" || id === "y-axis") {
    const a = quadrantAxis(id === "x-axis" ? q.x : q.y);
    const [from, to] = id === "x-axis" ? ["Left", "Right"] : ["Bottom", "Top"];
    return { title: id === "x-axis" ? "Across" : "Up", fields: [field("from", from, a.from), field("to", to, a.to)] };
  }
  let m = /^quadrant:([1-4])$/.exec(id);
  if (m) {
    return {
      title: `Quadrant ${m[1]}`,
      fields: [field("text", "Text", unquote(afterKeyword(q.quadrants[Number(m[1])]))), colour("fill", "Fill", getThemeVariable(code, [`quadrant${m[1]}Fill`]))],
    };
  }
  m = /^point:(\d+)$/.exec(id);
  const p = m ? q.points[Number(m[1])] : undefined;
  if (!p) return null;
  const style = (k: string) => p.styles.find(([key]) => key === k)?.[1];
  return {
    title: `Point "${p.name}"`,
    fields: [
      field("name", "Name", p.name),
      field("x", "Across", p.x, { kind: "number", min: 0, max: 1 }),
      field("y", "Up", p.y, { kind: "number", min: 0, max: 1 }),
      colour("color", "Fill", style("color")),
      colour("stroke-color", "Outline", style("stroke-color"), "outline"),
    ],
  };
}

function setQuadrant(code: string, id: string, key: string, value: string | null): string | null {
  const { lines, body } = statements(code);
  const q = readQuadrant(body);
  const text = oneLine(value ?? "");
  // A line that is set, removed when emptied, or added after the header.
  const line = (at: Line | undefined, next: string | null) => {
    if (at && next === null) lines.splice(at.i, 1);
    else if (at) put(lines, at, next!);
    else if (next !== null) insertAfterHeader(lines, body, next);
  };

  if (id === "title") line(q.title, text ? `title ${text}` : null);
  else if (id === "x-axis" || id === "y-axis") {
    const at = id === "x-axis" ? q.x : q.y;
    const a = { ...quadrantAxis(at), [key]: text };
    if (!a.from && a.to) return null; // the second label needs the first
    line(at, a.from ? `${id} ${label(a.from)}${a.to ? ` --> ${label(a.to)}` : ""}` : null);
  } else if (id.startsWith("quadrant:")) {
    const n = id.slice(9);
    if (key === "fill") {
      // The quadrant's label gets dark or white text to suit its fill.
      const filled = setThemeVariable(code, [`quadrant${n}Fill`], value || null);
      return filled && setThemeVariable(filled, [`quadrant${n}TextFill`], value ? textColorFor(value) : null);
    }
    line(q.quadrants[Number(n)], text ? `quadrant-${n} ${label(text)}` : null);
  } else {
    const p = q.points[Number(/^point:(\d+)$/.exec(id)?.[1] ?? NaN)];
    if (!p) return null;
    let { name, x, y } = p;
    const styles = p.styles.filter(([k]) => k !== key);
    if (key === "name") { if (!text) return null; name = text; }
    else if (key === "x" || key === "y") {
      const n = number(value ?? "", 0, 1);
      if (n === null) return null;
      if (key === "x") x = n; else y = n;
    } else if (key === "color" || key === "stroke-color") {
      if (value) styles.push([key, value]);
      // An outline needs a width: points are drawn without one.
      const width = styles.findIndex(([k]) => k === "stroke-width");
      if (key === "stroke-color" && value && width < 0) styles.push(["stroke-width", "2px"]);
      if (key === "stroke-color" && !value && width >= 0 && styles[width][1] === "2px") styles.splice(width, 1);
    } else return null;
    const rest = styles.map(([k, v]) => `${k}: ${v}`).join(", ");
    put(lines, p.line, `${label(name)}${p.cls}: [${x}, ${y}]${rest ? ` ${rest}` : ""}`);
  }
  return lines.join("\n");
}

// ---- XY charts

interface Series { line: Line; kind: "bar" | "line"; name: string; values: string[] }
interface Axis { title: string; list?: string[]; min?: string; max?: string }
interface Xy { horizontal: boolean; title?: Line; x?: Line; y?: Line; series: Series[] }

const SERIES = /^(bar|line)\b\s*(.*?)\s*\[(.*)\]\s*$/;

function readXy(body: Line[]): Xy {
  const xy: Xy = { horizontal: /\bhorizontal\b/.test(body[0]?.text ?? ""), series: [] };
  for (const line of body.slice(1)) {
    const t = line.text;
    let m: RegExpExecArray | null;
    if (/^title\b/.test(t)) xy.title = line;
    else if ((m = /^([xy])-axis\b/.exec(t))) xy[m[1] as "x" | "y"] = line;
    else if ((m = SERIES.exec(t))) xy.series.push({ line, kind: m[1] as "bar" | "line", name: m[2], values: m[3].split(",").map((v) => v.trim()) });
  }
  return xy;
}

function readAxis(line?: Line): Axis {
  const rest = line?.text.replace(/^[xy]-axis\b\s*/, "") ?? "";
  const open = rest.indexOf("[");
  if (open >= 0 && rest.endsWith("]")) return { title: unquote(rest.slice(0, open)), list: splitList(rest.slice(open + 1, -1)) };
  const range = /^(.*?)\s*(-?[\d.]+)\s*-->\s*(-?[\d.]+)$/.exec(rest);
  if (range) return { title: unquote(range[1]), min: range[2], max: range[3] };
  return { title: unquote(rest) };
}

function writeAxis(name: "x" | "y", a: Axis): string | null {
  const parts = [`${name}-axis`];
  if (a.title) parts.push(quoted(a.title));
  if (a.list) parts.push(`[${a.list.map((s) => (/^[\p{L}\p{N}_]+$/u.test(s) ? s : quoted(s))).join(", ")}]`);
  else if (a.min !== undefined && a.max !== undefined) parts.push(`${a.min} --> ${a.max}`);
  return parts.length > 1 ? parts.join(" ") : null;
}

/** The colour each series is drawn in: the diagram's own list, else the app's, both repeating. */
function seriesColours(code: string, count: number, ctx: ChartContext) {
  const raw = getThemeVariable(code, ["xyChart", "plotColorPalette"]);
  const own = raw ? raw.split(",").map((c) => c.trim()) : [];
  const app = ctx.seriesColours.length ? ctx.seriesColours : ["#6d72c9"];
  const shown = (i: number) => (own.length ? own[i % own.length] : "") || app[i % app.length];
  return { own, app, shown, count: Math.max(count, own.length) };
}

function xyPart(code: string, xy: Xy, id: string): ChartPart | null {
  const x = readAxis(xy.x);
  const y = readAxis(xy.y);
  if (id === "title") return { title: "Title", fields: [field("text", "Title", unquote(afterKeyword(xy.title)))] };
  if (id === "x-axis") {
    const range = x.list ? [] : [field("min", "From", x.min ?? "", { kind: "number" }), field("max", "To", x.max ?? "", { kind: "number" })];
    return { title: "Categories axis", fields: [field("title", "Title", x.title), ...range] };
  }
  if (id === "y-axis") {
    return { title: "Values axis", fields: [field("title", "Title", y.title), field("min", "From", y.min ?? "", { kind: "number" }), field("max", "To", y.max ?? "", { kind: "number" })] };
  }
  let m = /^category:(\d+)$/.exec(id);
  if (m) return x.list && Number(m[1]) < x.list.length ? { title: "Category", fields: [field("text", "Label", x.list[Number(m[1])])] } : null;
  m = /^(?:series:(\d+)|bar:(\d+):(\d+))$/.exec(id);
  const k = Number(m?.[1] ?? m?.[2]);
  const s = xy.series[k];
  if (!m || !s) return null;
  const own = seriesColours(code, xy.series.length, { seriesColours: [] }).own;
  const shade = colour("colour", "Colour", own.length ? own[k % own.length] : "");
  const name = unquote(s.name);
  const what = `${s.kind === "bar" ? "Bars" : "Line"}${name ? ` "${name}"` : ` ${k + 1}`}`;
  if (m[1] !== undefined) return { title: what, fields: [field("values", "Values", s.values.join(", ")), shade] };
  const j = Number(m[3]);
  if (j >= s.values.length) return null;
  const category = x.list && j < x.list.length ? [field("label", "Label", x.list[j])] : [];
  return { title: `${what}, bar ${j + 1}`, fields: [field("value", "Value", s.values[j], { kind: "number" }), ...category, shade] };
}

function setXy(code: string, id: string, key: string, value: string | null, ctx: ChartContext): string | null {
  const { lines, body } = statements(code);
  const xy = readXy(body);
  const text = oneLine(value ?? "");
  const setAxis = (name: "x" | "y", change: (a: Axis) => boolean) => {
    const at = name === "x" ? xy.x : xy.y;
    const a = readAxis(at);
    if (!change(a)) return false;
    const next = writeAxis(name, a);
    if (at && next === null) lines.splice(at.i, 1);
    else if (at) put(lines, at, next!);
    else if (next !== null) insertAfterHeader(lines, body, next);
    return true;
  };
  /**
   * From and To are set one at a time. Clearing either removes the range; setting To where
   * there is no range starts it at 0.
   */
  const setRange = (a: Axis) => {
    if (!text) { delete a.min; delete a.max; return true; }
    const range = { min: a.min ?? (key === "max" ? "0" : ""), max: a.max ?? "", [key]: text };
    const min = number(range.min);
    const max = number(range.max);
    if (min === null || max === null) return false;
    a.min = min;
    a.max = max;
    return true;
  };

  let m: RegExpExecArray | null;
  if (id === "title") {
    if (xy.title && !text) lines.splice(xy.title.i, 1);
    else if (xy.title) put(lines, xy.title, `title ${quoted(text)}`);
    else if (text) insertAfterHeader(lines, body, `title ${quoted(text)}`);
  } else if (id === "x-axis" || id === "y-axis") {
    const name = id[0] as "x" | "y";
    const ok = setAxis(name, (a) => (key === "title" ? ((a.title = text), true) : !a.list && setRange(a)));
    if (!ok) return null;
  } else if ((m = /^category:(\d+)$/.exec(id))) {
    if (!text || !setAxis("x", (a) => !!a.list && Number(m![1]) < a.list.length && ((a.list[Number(m![1])] = text), true))) return null;
  } else if ((m = /^(?:series:(\d+)|bar:(\d+):(\d+))$/.exec(id))) {
    const k = Number(m[1] ?? m[2]);
    const s = xy.series[k];
    if (!s) return null;
    if (key === "colour") {
      const { shown, app, count } = seriesColours(code, xy.series.length, ctx);
      const all = Array.from({ length: count }, (_, i) => shown(i));
      all[k] = value || app[k % app.length];
      const isApp = all.every((c, i) => c.toLowerCase() === app[i % app.length].toLowerCase());
      return setThemeVariable(code, ["xyChart", "plotColorPalette"], isApp ? null : all.join(","));
    }
    const values = [...s.values];
    if (key === "values") {
      const list = text.split(",").map((v) => number(v));
      if (!list.length || list.some((v) => v === null)) return null;
      values.splice(0, values.length, ...(list as string[]));
    } else if (key === "value" && m[3] !== undefined) {
      const n = number(text);
      if (n === null) return null;
      values[Number(m[3])] = n;
    } else if (key === "label" && m[3] !== undefined) {
      const j = Number(m[3]);
      if (!text || !setAxis("x", (a) => !!a.list && j < a.list.length && ((a.list[j] = text), true))) return null;
      return lines.join("\n");
    } else return null;
    put(lines, s.line, `${s.kind}${s.name ? ` ${s.name}` : ""} [${values.join(", ")}]`);
  } else return null;
  return lines.join("\n");
}

// ---- Pie charts

interface Slice { line: Line; label: string; value: string }
interface Pie { title?: Line; titleInHeader: boolean; slices: Slice[] }

const SLICE = /^"([^"]*)"\s*:\s*(\S+)$/;

function readPie(body: Line[]): Pie {
  const pie: Pie = { titleInHeader: /^pie\b.*\btitle\s/.test(body[0]?.text ?? ""), slices: [] };
  for (const line of body.slice(1)) {
    const m = SLICE.exec(line.text);
    if (/^title\s/.test(line.text)) pie.title = line;
    else if (m) pie.slices.push({ line, label: m[1], value: m[2] });
  }
  return pie;
}

const pieTitle = (body: Line[], pie: Pie) =>
  pie.titleInHeader ? /\btitle\s+(.*)$/.exec(body[0].text)![1] : afterKeyword(pie.title);
const pieColour = (k: number) => `pie${(k % 12) + 1}`;

function piePart(code: string, body: Line[], pie: Pie, id: string): ChartPart | null {
  if (id === "title") return { title: "Title", fields: [field("text", "Title", pieTitle(body, pie))] };
  const s = pie.slices[Number(/^slice:(\d+)$/.exec(id)?.[1] ?? NaN)];
  if (!s) return null;
  const k = pie.slices.indexOf(s);
  return {
    title: `Slice "${s.label}"`,
    fields: [field("label", "Label", s.label), field("value", "Value", s.value, { kind: "number", min: 0 }), colour("colour", "Colour", getThemeVariable(code, [pieColour(k)]))],
  };
}

function setPie(code: string, id: string, key: string, value: string | null): string | null {
  const { lines, body } = statements(code);
  const pie = readPie(body);
  const text = oneLine(value ?? "");
  if (id === "title") {
    if (pie.titleInHeader) {
      const head = /\bshowData\b/.test(body[0].text) ? "pie showData" : "pie";
      put(lines, body[0], text ? `${head} title ${text}` : head);
    } else if (pie.title && !text) lines.splice(pie.title.i, 1);
    else if (pie.title) put(lines, pie.title, `title ${text}`);
    else if (text) insertAfterHeader(lines, body, `title ${text}`);
    return lines.join("\n");
  }
  const k = Number(/^slice:(\d+)$/.exec(id)?.[1] ?? NaN);
  const s = pie.slices[k];
  if (!s) return null;
  if (key === "colour") return setThemeVariable(code, [pieColour(k)], value || null);
  let { label: name, value: amount } = s;
  if (key === "label") {
    name = text.replace(/"/g, "'");
    // Two slices with one label are drawn as one.
    if (!name || pie.slices.some((o, i) => i !== k && o.label === name)) return null;
  } else if (key === "value") {
    const n = number(text, 0);
    if (n === null) return null;
    amount = n;
  } else return null;
  put(lines, s.line, `"${name}" : ${amount}`);
  return lines.join("\n");
}

// ---- Radar charts

/** An axis or curve, and where it sits in its line (a line can hold several). */
interface RadarItem { line: Line; start: number; end: number; id: string; label?: string; values?: string }
interface Radar { title?: Line; axes: RadarItem[]; curves: RadarItem[]; max?: Line; min?: Line }

function radarItems(line: Line, curve: boolean): RadarItem[] {
  const re = curve ? /([A-Za-z_][\w-]*)\s*(?:\[\s*"([^"]*)"\s*\])?\s*\{([^}]*)\}/g : /([A-Za-z_][\w-]*)\s*(?:\[\s*"([^"]*)"\s*\])?/g;
  re.lastIndex = curve ? 5 : 4; // after the keyword
  const items: RadarItem[] = [];
  for (let m = re.exec(line.text); m; m = re.exec(line.text)) {
    items.push({ line, start: m.index, end: m.index + m[0].length, id: m[1], label: m[2], values: m[3] });
  }
  return items;
}

function readRadar(body: Line[]): Radar {
  const r: Radar = { axes: [], curves: [] };
  for (const line of body.slice(1)) {
    const t = line.text;
    if (/^title\s/.test(t)) r.title = line;
    else if (/^axis\s/.test(t)) r.axes.push(...radarItems(line, false));
    else if (/^curve\s/.test(t)) r.curves.push(...radarItems(line, true));
    else if (/^max\s/.test(t)) r.max = line;
    else if (/^min\s/.test(t)) r.min = line;
  }
  return r;
}

const radarName = (item: RadarItem) => item.label ?? item.id;
/** "4, 3, 2" or "w: 4, e: 3": all plain numbers, or all named. Null if neither. */
function radarValues(text: string): string | null {
  const items = text.split(",").map((s) => s.trim());
  if (items.every((v) => number(v) !== null)) return items.map((v) => number(v)).join(", ");
  const named = items.map((v) => /^([A-Za-z_][\w-]*)\s*:\s*(\S+)$/.exec(v));
  if (named.every((m) => m && number(m[2]) !== null)) return named.map((m) => `${m![1]}: ${number(m![2])}`).join(", ");
  return null;
}

function radarPart(code: string, r: Radar, id: string): ChartPart | null {
  if (id === "title") return { title: "Title", fields: [field("text", "Title", afterKeyword(r.title))] };
  if (id === "scale") {
    return { title: "Scale", fields: [field("max", "Largest", afterKeyword(r.max), { kind: "number" }), field("min", "Smallest", afterKeyword(r.min), { kind: "number" })] };
  }
  let m = /^axis:(\d+)$/.exec(id);
  const axis = m ? r.axes[Number(m[1])] : undefined;
  if (axis) return { title: `Axis "${radarName(axis)}"`, fields: [field("label", "Label", radarName(axis))] };
  m = /^curve:(\d+)$/.exec(id);
  const k = Number(m?.[1]);
  const curve = r.curves[k];
  if (!m || !curve) return null;
  return {
    title: `Curve "${radarName(curve)}"`,
    fields: [
      field("label", "Name", radarName(curve)),
      field("values", "Values", radarValues(curve.values ?? "") ?? (curve.values ?? "").trim()),
      colour("colour", "Colour", getThemeVariable(code, [`cScale${k % 12}`])),
    ],
  };
}

function setRadar(code: string, id: string, key: string, value: string | null): string | null {
  const { lines, body } = statements(code);
  const r = readRadar(body);
  const text = oneLine(value ?? "");
  const setLine = (at: Line | undefined, next: string | null) => {
    if (at && next === null) lines.splice(at.i, 1);
    else if (at) put(lines, at, next!);
    else if (next !== null) insertAfterHeader(lines, body, next);
  };
  /** Rewrites one axis or curve, leaving the others on its line as they are. */
  const setItem = (item: RadarItem, labelText: string | undefined, values?: string) => {
    // No label is needed when it would only repeat the id.
    const named = labelText && !(labelText === item.id && item.label === undefined) ? `["${labelText.replace(/"/g, "'")}"]` : "";
    const written = `${item.id}${named}${values !== undefined ? `{${values}}` : ""}`;
    put(lines, item.line, item.line.text.slice(0, item.start) + written + item.line.text.slice(item.end));
  };

  if (id === "title") setLine(r.title, text ? `title ${text}` : null);
  else if (id === "scale") {
    if (key !== "max" && key !== "min") return null;
    const n = text ? number(text) : null;
    if (text && n === null) return null;
    setLine(r[key], n === null ? null : `${key} ${n}`);
  } else if (id.startsWith("axis:")) {
    const axis = r.axes[Number(id.slice(5))];
    if (!axis || key !== "label") return null;
    setItem(axis, text || undefined);
  } else {
    const k = Number(/^curve:(\d+)$/.exec(id)?.[1] ?? NaN);
    const curve = r.curves[k];
    if (!curve) return null;
    if (key === "colour") return setThemeVariable(code, [`cScale${k % 12}`], value || null);
    if (key === "label") setItem(curve, text || undefined, curve.values);
    else if (key === "values") {
      const values = radarValues(text);
      if (values === null) return null;
      setItem(curve, curve.label, values);
    } else return null;
  }
  return lines.join("\n");
}

// ---- Treemaps

interface TreeNode { line: Line; name: string; value?: string; cls?: string }

const TREE_NODE = /^"([^"]*)"\s*(?::\s*(-?[\d.]+))?\s*(?::::([\w-]+))?$/;
/** The classes added here for colours, one per colour: fill_ff8787. */
const OUR_FILL = /^fill_([0-9a-f]{6})$/i;

function readTreemap(body: Line[]): TreeNode[] {
  return body.slice(1).flatMap((line) => {
    const m = TREE_NODE.exec(line.text);
    return m ? [{ line, name: m[1], value: m[2], cls: m[3] }] : [];
  });
}

function treemapPart(nodes: TreeNode[], id: string): ChartPart | null {
  const n = nodes[Number(/^node:(\d+)$/.exec(id)?.[1] ?? NaN)];
  if (!n) return null;
  const ours = OUR_FILL.exec(n.cls ?? "");
  return {
    title: `${n.value === undefined ? "Group" : "Box"} "${n.name}"`,
    fields: [
      field("name", "Name", n.name),
      ...(n.value !== undefined ? [field("value", "Value", n.value, { kind: "number", min: 0 })] : []),
      // A class of the diagram's own is left alone.
      ...(n.cls && !ours ? [] : [colour("colour", "Colour", ours ? `#${ours[1].toLowerCase()}` : "")]),
    ],
  };
}

/** Adds the colour classes in use and removes those no longer used. */
function tidyFills(code: string): string {
  const { lines, body } = statements(code);
  const used = new Set(readTreemap(body).map((n) => n.cls).filter((c): c is string => !!c && OUR_FILL.test(c)));
  const defined = new Set<string>();
  for (let j = body.length - 1; j >= 0; j--) {
    const m = /^classDef\s+(fill_[0-9a-f]{6})\b/i.exec(body[j].text);
    if (!m) continue;
    if (!used.has(m[1]) || defined.has(m[1])) lines.splice(body[j].i, 1);
    else defined.add(m[1]);
  }
  const missing = [...used].filter((c) => !defined.has(c));
  if (!missing.length) return lines.join("\n");
  let last = lines.length - 1;
  while (last > 0 && !lines[last].trim()) last--;
  const eol = lines[0]?.endsWith("\r") ? "\r" : "";
  lines.splice(last + 1, 0, ...missing.map((c) => {
    const fill = `#${OUR_FILL.exec(c)![1].toLowerCase()}`;
    return `classDef ${c} fill:${fill},color:${textColorFor(fill)}${eol}`;
  }));
  return lines.join("\n");
}

function setTreemap(code: string, id: string, key: string, value: string | null): string | null {
  const { lines, body } = statements(code);
  const n = readTreemap(body)[Number(/^node:(\d+)$/.exec(id)?.[1] ?? NaN)];
  if (!n) return null;
  let { name, value: amount, cls } = n;
  const text = oneLine(value ?? "");
  if (key === "name") {
    name = text.replace(/"/g, "'");
    if (!name) return null;
  } else if (key === "value") {
    const v = number(text, 0);
    if (amount === undefined || v === null) return null;
    amount = v;
  } else if (key === "colour") {
    if ((cls && !OUR_FILL.test(cls)) || (value && !/^#[0-9a-f]{6}$/i.test(value))) return null;
    cls = value ? `fill_${value.slice(1).toLowerCase()}` : undefined;
  } else return null;
  put(lines, n.line, `"${name}"${amount !== undefined ? `: ${amount}` : ""}${cls ? `:::${cls}` : ""}`);
  return tidyFills(lines.join("\n"));
}

// ---- Gantt charts

interface Task { line: Line; name: string; tags: string[]; id?: string; start?: string; end: string; drawnId: string; known: boolean }
interface Gantt { title?: Line; sections: Line[]; tasks: Task[] }

const GANTT_TAGS = new Set(["active", "done", "crit", "milestone"]);
const GANTT_SETTING = /^(title|dateFormat|axisFormat|tickInterval|excludes|includes|todayMarker|weekday|weekend|inclusiveEndDates|topAxis|displayMode|click|accTitle|accDescr|section)\b/;

function readGantt(body: Line[]): Gantt {
  const g: Gantt = { sections: [], tasks: [] };
  let auto = 0;
  for (const line of body.slice(1)) {
    const t = line.text;
    if (/^title\s/.test(t)) g.title = line;
    else if (/^section\s/.test(t)) g.sections.push(line);
    else if (!GANTT_SETTING.test(t)) {
      const m = /^([^:]+?)\s*:\s*(.*)$/.exec(t);
      if (!m) continue;
      const items = m[2].split(",").map((s) => s.trim());
      const tags: string[] = [];
      while (items.length > 1 && GANTT_TAGS.has(items[0])) tags.push(items.shift()!);
      // Mermaid reads one item as the end, two as start and end, three as id, start and end;
      // tasks without an id are drawn as task1, task2...
      const known = items.length >= 1 && items.length <= 3 && items.every(Boolean);
      g.tasks.push({
        line, name: m[1], tags, known,
        id: items.length >= 3 ? items[0] : undefined,
        start: items.length >= 2 ? items[items.length - 2] : undefined,
        end: items[items.length - 1] ?? "",
        drawnId: items.length >= 3 ? items[0] : `task${++auto}`,
      });
    }
  }
  return g;
}

const yesNo = (yes: string): [string, string][] => [["", "No"], [yes, "Yes"]];

function ganttPart(g: Gantt, id: string): ChartPart | null {
  if (id === "title") return { title: "Title", fields: [field("text", "Title", afterKeyword(g.title))] };
  let m = /^section:(\d+)$/.exec(id);
  const section = m ? g.sections[Number(m[1])] : undefined;
  if (section) return { title: "Section", fields: [field("text", "Name", afterKeyword(section))] };
  m = /^task:(\d+)$/.exec(id);
  const t = m ? g.tasks[Number(m[1])] : undefined;
  if (!t?.known) return null;
  const has = (tag: string) => (t.tags.includes(tag) ? tag : "");
  return {
    title: `Task "${t.name}"`,
    fields: [
      field("name", "Name", t.name),
      field("status", "Status", has("done") || has("active"), { kind: "choice", options: [["", "To do"], ["active", "In progress"], ["done", "Done"]] }),
      field("crit", "Critical", has("crit"), { kind: "choice", options: yesNo("crit") }),
      field("milestone", "Milestone", has("milestone"), { kind: "choice", options: yesNo("milestone") }),
      field("start", "Start", t.start ?? ""),
      field("end", "End", t.end),
    ],
  };
}

function setGantt(code: string, id: string, key: string, value: string | null): string | null {
  const { lines, body } = statements(code);
  const g = readGantt(body);
  const text = oneLine(value ?? "");
  if (id === "title") {
    if (g.title && !text) lines.splice(g.title.i, 1);
    else if (g.title) put(lines, g.title, `title ${text}`);
    else if (text) insertAfterHeader(lines, body, `title ${text}`);
    return lines.join("\n");
  }
  let m = /^section:(\d+)$/.exec(id);
  if (m) {
    const section = g.sections[Number(m[1])];
    if (!section || !text) return null;
    put(lines, section, `section ${text}`);
    return lines.join("\n");
  }
  m = /^task:(\d+)$/.exec(id);
  const t = m ? g.tasks[Number(m[1])] : undefined;
  if (!t?.known) return null;
  let { name, tags, start, end } = t;
  const toggle = (tag: string, on: boolean) => { tags = [...tags.filter((x) => x !== tag), ...(on ? [tag] : [])]; };
  // A comma would start a new item, a colon a new name.
  if (/[,]/.test(text) || (key === "name" && /:/.test(text))) return null;
  if (key === "name") { if (!text) return null; name = text; }
  else if (key === "status") { toggle("active", value === "active"); toggle("done", value === "done"); }
  else if (key === "crit" || key === "milestone") toggle(key, !!value);
  else if (key === "start") {
    if (!text && t.id) return null; // with an id, Mermaid needs all three
    start = text || undefined;
  } else if (key === "end") { if (!text) return null; end = text; }
  else return null;
  put(lines, t.line, `${name} : ${[...tags, ...(t.id ? [t.id] : []), ...(start ? [start] : []), end].join(", ")}`);
  return lines.join("\n");
}

// ---- What the diagram view uses

/** The fields of one part of a chart, or null if there is no such part. */
export function chartPart(code: string, id: string): ChartPart | null {
  const { body } = statements(code);
  switch (chartType(code)) {
    case "quadrant": return quadrantPart(code, readQuadrant(body), id);
    case "xy": return xyPart(code, readXy(body), id);
    case "pie": return piePart(code, body, readPie(body), id);
    case "radar": return radarPart(code, readRadar(body), id);
    case "treemap": return treemapPart(readTreemap(body), id);
    case "gantt": return ganttPart(readGantt(body), id);
    case null: return null;
    default: return labelPart(code, id);
  }
}

/**
 * Sets one field of one part. An empty value clears a text or a colour. Null if the value
 * can't be written (not a number, out of range, a label two slices would share...).
 */
export function setChartField(code: string, id: string, key: string, value: string | null, ctx: ChartContext): string | null {
  switch (chartType(code)) {
    case "quadrant": return setQuadrant(code, id, key, value);
    case "xy": return setXy(code, id, key, value, ctx);
    case "pie": return setPie(code, id, key, value);
    case "radar": return setRadar(code, id, key, value);
    case "treemap": return setTreemap(code, id, key, value);
    case "gantt": return setGantt(code, id, key, value);
    case null: return null;
    default: return setLabelField(code, id, key, value);
  }
}

/** How many points, series or slices a chart has, to check that a change kept them all. */
export function chartShape(code: string): string {
  const { body } = statements(code);
  switch (chartType(code)) {
    case "quadrant": return `points ${readQuadrant(body).points.length}`;
    case "xy": return `series ${readXy(body).series.map((s) => s.kind).join(",")}`;
    case "pie": return `slices ${readPie(body).slices.length}`;
    case "radar": { const r = readRadar(body); return `axes ${r.axes.length} curves ${r.curves.length}`; }
    case "treemap": return `nodes ${readTreemap(body).length}`;
    case "gantt": { const g = readGantt(body); return `tasks ${g.tasks.length} sections ${g.sections.length}`; }
    case null: return "";
    default: return labelShape(code);
  }
}

/**
 * Tags the drawn parts of a chart with their part ids (`data-chart`), so a click can be traced
 * to its line. A part is left untagged when the drawing does not match the source as expected.
 */
export function markChart(code: string, out: Element): void {
  const { body } = statements(code);
  const mark = (el: Element | null | undefined, id: string, name: string) => {
    if (!el) return;
    el.setAttribute("data-chart", id);
    el.setAttribute("tabindex", "0");
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", name);
  };
  const type = chartType(code);
  if (type && labelType(body[0]?.text ?? "")) { markLabels(code, out, mark); return; }

  if (type === "quadrant") {
    const q = readQuadrant(body);
    if (q.title) mark(out.querySelector("g.title"), "title", "Title");
    out.querySelectorAll("g.quadrants > g.quadrant").forEach((g, i) => { if (i < 4) mark(g, `quadrant:${i + 1}`, `Quadrant ${i + 1}`); });
    // Points are drawn last first.
    const drawn = [...out.querySelectorAll("g.data-points > g.data-point")];
    if (drawn.length === q.points.length) {
      drawn.forEach((g, j) => {
        const p = q.points[q.points.length - 1 - j];
        if (g.textContent?.trim() === p.name.trim()) mark(g, `point:${q.points.length - 1 - j}`, `Point ${p.name}`);
      });
    }
    const count = (a: { from: string; to: string }) => (a.from ? 1 : 0) + (a.to ? 1 : 0);
    const across = count(quadrantAxis(q.x));
    const labels = [...out.querySelectorAll("g.labels > g.label")];
    if (labels.length === across + count(quadrantAxis(q.y))) {
      labels.forEach((g, j) => mark(g, j < across ? "x-axis" : "y-axis", j < across ? "Across axis" : "Up axis"));
    }
  } else if (type === "xy") {
    const xy = readXy(body);
    const x = readAxis(xy.x);
    if (xy.title) mark(out.querySelector("g.chart-title"), "title", "Title");
    out.querySelectorAll("g.plot > g").forEach((g) => {
      const m = /^(bar|line)-plot-(\d+)$/.exec(g.getAttribute("class") ?? "");
      const k = Number(m?.[2]);
      const s = xy.series[k];
      if (!m || !s || s.kind !== m[1]) return;
      if (s.kind === "line") { g.querySelectorAll("path").forEach((p) => mark(p, `series:${k}`, `Line ${k + 1}`)); return; }
      const bars = g.querySelectorAll("rect");
      if (bars.length === s.values.length) bars.forEach((r, j) => mark(r, `bar:${k}:${j}`, `Bar ${j + 1} of series ${k + 1}`));
    });
    // Horizontal charts put the categories on the left and the values along the top.
    const categories = out.querySelector(xy.horizontal ? "g.left-axis" : "g.bottom-axis");
    const values = out.querySelector(xy.horizontal ? "g.top-axis" : "g.left-axis");
    const names = [...(categories?.querySelectorAll(":scope > g.label text") ?? [])];
    names.forEach((t, j) => mark(t, x.list && names.length === x.list.length ? `category:${j}` : "x-axis", x.list ? `Category ${j + 1}` : "Categories axis"));
    mark(categories?.querySelector(":scope > g.title"), "x-axis", "Categories axis");
    mark(values?.querySelector(":scope > g.label"), "y-axis", "Values axis");
    mark(values?.querySelector(":scope > g.title"), "y-axis", "Values axis");
  } else if (type === "pie") {
    const pie = readPie(body);
    if (pie.titleInHeader || pie.title) mark(out.querySelector("text.pieTitleText"), "title", "Title");
    const labels = pie.slices.map((s) => s.label);
    if (new Set(labels).size !== labels.length) return; // Mermaid merges slices that share a label
    out.querySelectorAll("g.legend").forEach((g, k) => { if (k < labels.length) mark(g, `slice:${k}`, `Slice ${labels[k]}`); });
    // Slices under 1% are not drawn.
    const amounts = pie.slices.map((s) => Number(s.value));
    const sum = amounts.reduce((a, b) => a + b, 0);
    const drawn = amounts.map((v, k) => (v / sum * 100 >= 1 && (v / sum * 100).toFixed(0) !== "0" ? k : -1)).filter((k) => k >= 0);
    for (const selector of ["path.pieCircle", "text.slice"]) {
      const els = out.querySelectorAll(selector);
      if (els.length === drawn.length) els.forEach((el, j) => mark(el, `slice:${drawn[j]}`, `Slice ${labels[drawn[j]]}`));
    }
  } else if (type === "radar") {
    const r = readRadar(body);
    if (r.title) mark(out.querySelector("text.radarTitle"), "title", "Title");
    const labels = out.querySelectorAll("text.radarAxisLabel");
    if (labels.length === r.axes.length) labels.forEach((t, i) => mark(t, `axis:${i}`, `Axis ${radarName(r.axes[i])}`));
    // Curves and their legend entries are numbered in their classes, in the order written.
    const curveOf = (el: Element, name: string) => Number(new RegExp(`\\b${name}-(\\d+)\\b`).exec(el.getAttribute("class") ?? "")?.[1] ?? NaN);
    out.querySelectorAll("path").forEach((p) => {
      const k = curveOf(p, "radarCurve");
      if (k < r.curves.length) mark(p, `curve:${k}`, `Curve ${radarName(r.curves[k])}`);
    });
    out.querySelectorAll("rect").forEach((box) => {
      const k = curveOf(box, "radarLegendBox");
      if (k < r.curves.length) mark(box.parentElement, `curve:${k}`, `Curve ${radarName(r.curves[k])}`);
    });
    // The rings set the scale; one of them is enough to reach by keyboard.
    out.querySelectorAll(".radarGraticule").forEach((ring, j) => {
      mark(ring, "scale", "Scale");
      if (j) ring.removeAttribute("tabindex");
    });
  } else if (type === "treemap") {
    const nodes = readTreemap(body);
    // Boxes are drawn largest first, so they are found by name; a name cut short to fit ends in "…".
    const find = (name: string, leaf: boolean) => {
      const kind = nodes.map((n, i) => ({ n, i })).filter(({ n }) => (n.value !== undefined) === leaf);
      const exact = kind.filter(({ n }) => n.name === name);
      if (exact.length) return exact.length === 1 ? exact[0].i : -1;
      const cut = /^(.*?)(?:…|\.\.\.)$/.exec(name)?.[1];
      const loose = cut ? kind.filter(({ n }) => n.name.startsWith(cut)) : [];
      return loose.length === 1 ? loose[0].i : -1;
    };
    const tag = (g: Element, label: string | null | undefined, leaf: boolean) => {
      const i = label ? find(label, leaf) : -1;
      if (i >= 0) mark(g, `node:${i}`, `${leaf ? "Box" : "Group"} ${nodes[i].name}`);
    };
    out.querySelectorAll("g.treemapSection").forEach((g) => tag(g, g.querySelector(".treemapSectionLabel")?.textContent, false));
    out.querySelectorAll("g.treemapLeafGroup").forEach((g) => tag(g, g.querySelector(".treemapLabel")?.textContent, true));
  } else if (type === "gantt") {
    const g = readGantt(body);
    if (g.title) mark(out.querySelector("text.titleText"), "title", "Title");
    const titles = out.querySelectorAll("text.sectionTitle");
    if (titles.length === g.sections.length) titles.forEach((t, i) => mark(t, `section:${i}`, `Section ${afterKeyword(g.sections[i])}`));
    // Bars are drawn by date, each with its task's id after the diagram's own.
    const byId = new Map(g.tasks.map((t, i) => [t.drawnId, i]));
    out.querySelectorAll("rect.task, text[id$='-text']").forEach((el) => {
      const i = byId.get(el.id.replace(/^mf-mmd-\d+-/, "").replace(/-text$/, ""));
      if (i !== undefined && g.tasks[i].known) mark(el, `task:${i}`, `Task ${g.tasks[i].name}`);
    });
  }
}
