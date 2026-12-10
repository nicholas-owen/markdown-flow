/**
 * Colouring one participant of a sequence diagram. Mermaid has no statement for this, so the
 * colours are CSS rules naming the participant, kept in the diagram's front matter:
 *
 *   ---
 *   config:
 *     themeCSS: "rect.actor[name='Bob'] { fill: #d0ebff !important; }"
 *   ---
 *
 * (An %%{init}%% line would not do: Mermaid drops these selectors from one.)
 */
import { textColorFor, type NodeStyle, type StyleChange } from "./mermaidStyle";

const FRONT = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const THEME_CSS = /^([ \t]+)themeCSS:[ \t]*(.*?)[ \t]*\r?$/m;

/** The CSS in the front matter: "" if none, null if written in a way not handled here. */
export function readCss(code: string): string | null {
  const value = THEME_CSS.exec(FRONT.exec(code)?.[1] ?? "")?.[2];
  if (value === undefined) return "";
  const quoted = /^"((?:[^"\\]|\\.)*)"$/.exec(value);
  return quoted ? quoted[1].replace(/\\(["\\])/g, "$1") : null;
}

/** The source with the front matter's CSS replaced; removed when `css` is empty. */
export function writeCss(code: string, css: string): string {
  const front = FRONT.exec(code);
  const body = front ? code.slice(front[0].length) : code;
  const lines = front ? front[1].split("\n").map((l) => l.replace(/\r$/, "")) : [];
  const value = `"${css.replace(/["\\]/g, "\\$&")}"`;
  const old = lines.findIndex((l) => THEME_CSS.test(l));
  let config = lines.findIndex((l) => /^config:[ \t]*$/.test(l));
  if (old >= 0) {
    if (css) lines[old] = `${THEME_CSS.exec(lines[old])![1]}themeCSS: ${value}`;
    else lines.splice(old, 1);
  } else if (css) {
    if (config < 0) config = lines.push("config:") - 1;
    const indent = /^[ \t]+/.exec(lines[config + 1] ?? "")?.[0] ?? "  ";
    lines.splice(config + 1, 0, `${indent}themeCSS: ${value}`);
  }
  // A "config:" left with nothing under it goes, and so does empty front matter.
  config = lines.findIndex((l) => /^config:[ \t]*$/.test(l));
  if (config >= 0 && !/^[ \t]+\S/.test(lines[config + 1] ?? "")) lines.splice(config, 1);
  return lines.some((l) => l.trim()) ? `---\n${lines.join("\n")}\n---\n${body}` : body;
}

/** Names that can be written inside a quoted CSS selector. */
export const canColour = (name: string) => !/['"\\{}[\]]/.test(name);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Every rule that names this participant. */
const rulesFor = (name: string) => new RegExp(`[^{}]*\\[name='${escapeRe(name)}'\\][^{}]*\\{[^{}]*\\}`, "g");

function declarations(css: string, selector: string): Map<string, string> {
  const rule = new RegExp(`${escapeRe(selector)}[ \\t]*\\{([^{}]*)\\}`).exec(css);
  return new Map((rule?.[1] ?? "").split(";").map((d) => d.split(":"))
    .filter((d) => d.length === 2)
    .map(([k, v]) => [k.trim(), v.replace("!important", "").trim()]));
}

const selectors = (name: string) => ({ box: `rect.actor[name='${name}']`, life: `line.actor-line[name='${name}']` });

export function getActorStyle(code: string, name: string): NodeStyle {
  const css = readCss(code) ?? "";
  const { box, life } = selectors(name);
  const out: NodeStyle = {};
  const shape = declarations(css, box);
  for (const key of ["fill", "stroke", "stroke-width", "stroke-dasharray"] as const) {
    if (shape.has(key)) out[key] = shape.get(key);
  }
  const line = declarations(css, life).get("stroke");
  if (line) out.lifeline = line;
  return out;
}

const rule = (selector: string, props: [string, string][]) =>
  `${selector} { ${props.map(([k, v]) => `${k}: ${v} !important;`).join(" ")} }`;

/** The source with one participant's colours changed; null if its CSS cannot be rewritten. */
export function setActorStyle(code: string, name: string, change: StyleChange): string | null {
  const css = readCss(code);
  if (css === null || !canColour(name)) return null;
  const style = getActorStyle(code, name);
  for (const key of ["fill", "stroke", "stroke-width", "stroke-dasharray", "lifeline"] as const) {
    const value = change[key];
    if (value === null) delete style[key];
    else if (value !== undefined) style[key] = value;
  }
  const { box, life } = selectors(name);
  const man = `g.actor-man[name='${name}']`;
  const shape = (["fill", "stroke", "stroke-width", "stroke-dasharray"] as const)
    .flatMap((k): [string, string][] => (style[k] ? [[k, style[k]!]] : []));
  const rules: string[] = [];
  if (shape.length) {
    rules.push(rule(box, shape));
    // The "actor" kind is drawn as a figure of lines and a circle, with its name underneath.
    rules.push(rule(`${man} line, ${man} circle`, shape.filter(([k]) => k !== "fill")));
    if (style.fill) {
      rules.push(rule(`${man} circle`, [["fill", style.fill]]));
      rules.push(rule(`${box} ~ text, ${box} ~ text tspan`, [["fill", textColorFor(style.fill)]]));
    }
  }
  if (style.lifeline) rules.push(rule(life, [["stroke", style.lifeline]]));
  const others = css.replace(rulesFor(name), "").trim();
  return writeCss(code, [others, ...rules.filter((r) => !/\{\s*\}$/.test(r))].filter(Boolean).join(" "));
}
