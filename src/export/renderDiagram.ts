import { registerFontAwesome, usesIcons } from "./fontAwesome";
import { inertMarkup } from "./inertMarkup";
import { textColorFor } from "../editor/mermaidStyle";
import { parse as parseYaml } from "yaml";

let counter = 0;
let elkRegistered = false;

/**
 * Settings a diagram cannot change from inside, with its own `%%{init}%%` line or `config:`
 * front matter. Mermaid's own list, plus the sanitiser's settings, so a shared note cannot
 * loosen what Mermaid strips from its drawing.
 */
export const LOCKED_SETTINGS = ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges", "dompurifyConfig"];

/** How Mermaid is set up, once, before the first diagram. */
export const MERMAID_SETTINGS = {
  startOnLoad: false,
  // Labels are escaped, click handlers that run code are dropped, and the drawing is
  // sanitised. Links ("click A href ...") survive, but never navigate the app (linkGuard.ts).
  securityLevel: "strict",
  secure: LOCKED_SETTINGS,
  // Mermaid's own limits, stated so a diagram cannot raise them: very large diagrams are
  // refused rather than freezing the editor while they are laid out.
  maxTextSize: 50_000,
  maxEdges: 500,
} as const;

let initialized = false;

/** Mermaid, set up with `MERMAID_SETTINGS` the first time it is asked for. */
export async function loadMermaid() {
  const mermaid = (await import("mermaid")).default;
  if (!initialized) {
    mermaid.initialize({ ...MERMAID_SETTINGS, secure: [...LOCKED_SETTINGS] });
    initialized = true;
  }
  return mermaid;
}

/** The colours of an XY chart's bars and lines, in order, in the light or dark theme. */
export function xySeriesColours(dark: boolean): string[] {
  return dark ? ["#8b93e8", "#4fc0ad", "#d9924a"] : ["#6d72c9", "#2f8f80", "#b5712f"];
}

/**
 * Charts and branch diagrams need several colours that stand apart. Mermaid derives them from
 * the box colour, which in our themes gives near-identical shades.
 */
function seriesColours(dark: boolean) {
  const colours = dark
    ? ["#6d72c9", "#2f8f80", "#b5712f", "#a84f79", "#4a7fc2", "#6f943c", "#8a60b6", "#b04f4f"]
    : ["#c7cbf5", "#bfe5de", "#f5d9bd", "#efc9da", "#c6dcf4", "#d9e8c2", "#ddccf0", "#f2c6c6"];
  const text = dark ? "#ffffff" : "#1a1b25";
  const line = dark ? "#9aa0bf" : "#5b5f73";
  const vars: Record<string, unknown> = {
    pieTitleTextColor: dark ? "#e8e9f2" : "#1a1b25", pieLegendTextColor: dark ? "#e8e9f2" : "#1a1b25",
    pieSectionTextColor: text, pieStrokeColor: dark ? "#0d0e12" : "#ffffff", pieOuterStrokeColor: line, pieOpacity: "1",
    vennSetTextColor: dark ? "#e8e9f2" : "#1a1b25", vennTitleTextColor: dark ? "#e8e9f2" : "#1a1b25",
    commitLabelColor: dark ? "#e8e9f2" : "#1a1b25", commitLabelBackground: dark ? "#262938" : "#eef0fb",
    archEdgeColor: line, archEdgeArrowColor: line, archGroupBorderColor: line,
    treeView: { labelColor: dark ? "#e8e9f2" : "#1a1b25", lineColor: line },
    xyChart: { plotColorPalette: xySeriesColours(dark).join(",") },
    // Mermaid works this one out with lighten() and darken() but no amount, which gives
    // "hsl(…, NaN%)", so points with no colour of their own were drawn near-black.
    quadrantPointFill: dark ? "#8b93e8" : "#5b5fd6",
  };
  for (let i = 0; i < 12; i++) {
    const c = colours[i % colours.length];
    vars[`pie${i + 1}`] = c;
    vars[`cScale${i}`] = c;
    vars[`cScaleLabel${i}`] = text;
    if (i < 8) {
      vars[`venn${i + 1}`] = c;
      vars[`git${i}`] = c;
      vars[`gitBranchLabel${i}`] = text;
    }
  }
  return vars;
}

/** Colours for boxes, lines and label chips, matched to the app's light and dark themes. */
export function diagramThemeVariables(dark: boolean) {
  return { ...seriesColours(dark), ...baseColours(dark) };
}

function baseColours(dark: boolean) {
  return dark
    ? {
        darkMode: true, background: "#0d0e12", fontFamily: "Inter Variable, Inter, system-ui, sans-serif",
        primaryColor: "#1a1c26", primaryTextColor: "#e8e9f2", primaryBorderColor: "#8b93c9",
        secondaryColor: "#20222e", tertiaryColor: "#15161d", lineColor: "#9aa0bf", textColor: "#e8e9f2",
        edgeLabelBackground: "#262938", clusterBkg: "#15161d", clusterBorder: "#3a3d52", noteBkgColor: "#262938", noteTextColor: "#e8e9f2",
      }
    : {
        background: "#ffffff", fontFamily: "Inter Variable, Inter, system-ui, sans-serif",
        primaryColor: "#eef0fb", primaryTextColor: "#1a1b25", primaryBorderColor: "#5b5fd6",
        secondaryColor: "#f3f4f8", tertiaryColor: "#ffffff", lineColor: "#5b5f73", textColor: "#1a1b25",
        edgeLabelBackground: "#ffffff", clusterBkg: "#f7f8fc", clusterBorder: "#c9cce0", noteBkgColor: "#fff8d6", noteTextColor: "#1a1b25",
      };
}

const FRONT_MATTER = /^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/;

/**
 * Adds an init directive for this one diagram. A diagram with its own `---` front matter
 * must keep it first, so the directive goes after it.
 */
export function withInit(code: string, init: string): string {
  const head = FRONT_MATTER.exec(code)?.[0] ?? "";
  return `${head}%%{init: ${init}}%%\n${code.slice(head.length)}`;
}

type Settings = Record<string, unknown>;
const isSettings = (v: unknown): v is Settings => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Keeps theme values that are plain text, numbers or yes/no (or groups of them), and drops any
 * that could end the init line they are copied into, or open markup.
 */
function plainValues(vars: Settings): Settings {
  const out: Settings = {};
  for (const [key, value] of Object.entries(vars)) {
    if (isSettings(value)) out[key] = plainValues(value);
    else if (typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (typeof value === "string" && !/[%{}<>\r\n]/.test(value)) out[key] = value;
  }
  return out;
}

/**
 * The theme a diagram's front matter asks for (`config: theme:` and `config: themeVariables:`).
 * The app's own init line would otherwise override them, as an init line wins over front matter.
 */
export function frontMatterTheme(code: string): { theme?: string; themeVariables?: Settings } {
  const head = FRONT_MATTER.exec(code)?.[0];
  if (!head) return {};
  let data: unknown;
  try {
    data = parseYaml(head.replace(/^\s*---\r?\n/, "").replace(/\r?\n---[ \t]*\r?\n$/, ""));
  } catch {
    return {}; // Mermaid reports front matter it can't read
  }
  const config = isSettings(data) && isSettings(data.config) ? data.config : {};
  return {
    theme: typeof config.theme === "string" && /^[\w-]+$/.test(config.theme) ? config.theme : undefined,
    themeVariables: isSettings(config.themeVariables) ? plainValues(config.themeVariables) : undefined,
  };
}

/** The app's colours with the diagram's own on top; groups such as `xyChart` are merged too. */
export function mergeThemeVariables(app: Settings, own: Settings = {}): Settings {
  const out: Settings = { ...app };
  for (const [key, value] of Object.entries(own)) {
    const base = out[key];
    out[key] = isSettings(base) && isSettings(value) ? { ...base, ...value } : value;
  }
  return out;
}

export interface DiagramOptions {
  theme?: "default" | "dark";
  /**
   * Draw labels as HTML inside the SVG (the default, used in the editor) or as plain SVG
   * text. Exported pages use plain SVG text: HTML labels are sized for the font and line
   * height of the page they were measured in, and get clipped in a page that styles text
   * differently.
   */
  htmlLabels?: boolean;
  /** Layout engine. A diagram's own `layout:` front matter still wins. */
  layout?: "dagre" | "elk";
}

/** Removes Font Awesome icon tokens such as `fa:fa-car`, for reading a diagram's structure. */
export function stripIconTokens(code: string): string {
  return code.replace(/\bfa[srblk]?:fa-[\w-]+\s*/g, "");
}

/**
 * A pie writes every slice's percentage in one colour, which can't be read on a slice the
 * diagram gave a pale or deep colour of its own. Each gets dark or white text to suit its slice.
 */
export function readablePieText(svg: string): string {
  const box = inertMarkup(svg);
  const slices = [...box.content.querySelectorAll("path.pieCircle")];
  const texts = [...box.content.querySelectorAll("text.slice")];
  if (!slices.length || slices.length !== texts.length) return svg;
  texts.forEach((t, i) => {
    t.setAttribute("style", `${t.getAttribute("style") ?? ""};fill:${textColorFor(slices[i].getAttribute("fill") ?? "")}`);
  });
  return box.innerHTML;
}

/** Mermaid's fixed colour for C4 connectors and their text, which no theme setting changes. */
const C4_GREY = "#444444";

/**
 * C4 connectors and their labels are drawn in a fixed dark grey, unreadable on the dark theme.
 * They get the theme's line and text colours. A colour set with UpdateRelStyle is kept.
 */
export function themedC4Relations(svg: string, dark: boolean): string {
  const box = inertMarkup(svg);
  const { lineColor, textColor } = baseColours(dark);
  let changed = false;
  for (const el of box.content.querySelectorAll("line, path")) {
    if (el.getAttribute("stroke")?.toLowerCase() === C4_GREY) { el.setAttribute("stroke", lineColor); changed = true; }
  }
  for (const el of box.content.querySelectorAll("text")) {
    if (el.getAttribute("fill")?.toLowerCase() === C4_GREY) { el.setAttribute("fill", textColor); changed = true; }
  }
  return changed ? box.innerHTML : svg;
}

/**
 * Sankey flows are blended with "multiply", which darkens them into a near-black background.
 * On the dark theme they are drawn as they are, still half see-through.
 */
export function visibleSankeyLinks(svg: string): string {
  // Set both in Mermaid's style rule and on each flow; nothing else in a sankey uses it.
  return svg.replace(/mix-blend-mode:\s*multiply/g, "mix-blend-mode: normal");
}

/**
 * Mermaid colours an entity's header and every other row, but leaves the rows between at the
 * theme colour, where the text colour chosen for the fill cannot be read. They get the fill too.
 */
export function fillEntityRows(svg: string): string {
  const box = inertMarkup(svg);
  let changed = false;
  box.content.querySelectorAll("g.node").forEach((node) => {
    // A `style` line marks the group; the colour itself is on the shape inside it.
    const outer = node.querySelector(".outer-path");
    const fill = outer?.getAttribute("style")?.includes("fill:") ? outer.querySelector("path")?.getAttribute("fill") : null;
    if (!fill) return;
    node.querySelectorAll(".row-rect-odd > path:first-child").forEach((row) => {
      row.setAttribute("style", `${row.getAttribute("style") ?? ""};fill:${fill} !important`);
      changed = true;
    });
  });
  return changed ? box.innerHTML : svg;
}

/**
 * As plain SVG text, state and use case labels start beside the middle of their shapes. They
 * are moved to the middle and centred on it.
 */
export function centreLabels(svg: string): string {
  const box = inertMarkup(svg);
  box.content.querySelectorAll("g.node g.label").forEach((label) => {
    const at = /^translate\(\s*[-\d.e]+[ ,]+([-\d.e]+)\s*\)$/.exec(label.getAttribute("transform") ?? "");
    const texts = label.querySelectorAll("text");
    if (!at || !texts.length) return;
    label.setAttribute("transform", `translate(0, ${at[1]})`);
    texts.forEach((t) => t.setAttribute("style", `${t.getAttribute("style") ?? ""};text-anchor:middle`));
  });
  return box.innerHTML;
}

/** Mermaid source to SVG, cleaning up the scratch elements Mermaid leaves in the page. */
export async function renderMermaid(code: string, opts: DiagramOptions = {}): Promise<string> {
  const { theme = "default", htmlLabels = true, layout = "dagre" } = opts;
  const mermaid = await loadMermaid();
  const icons = usesIcons(code);
  if (icons) registerFontAwesome(mermaid);
  // Icons are drawings inside HTML labels; plain SVG text cannot hold them.
  const asHtml = htmlLabels || icons;
  // ELK is a separate chunk, fetched only when something asks for it (here, or in front matter).
  if (!elkRegistered && (layout === "elk" || /^\s*layout:\s*elk\b/m.test(code))) {
    mermaid.registerLayoutLoaders((await import("@mermaid-js/layout-elk")).default);
    elkRegistered = true;
  }
  const id = `mf-mmd-${++counter}`;
  // A theme named in the front matter is used as it is; otherwise the app's colours, with
  // any the front matter sets on top.
  const own = frontMatterTheme(code);
  const ownTheme = own.theme && own.theme !== "base" ? own.theme : undefined;
  // The init directive sets these for this one diagram without touching global config.
  const init = JSON.stringify({
    theme: ownTheme ?? "base",
    themeVariables: ownTheme ? own.themeVariables ?? {} : mergeThemeVariables(diagramThemeVariables(theme === "dark"), own.themeVariables),
    htmlLabels: asHtml,
    flowchart: { htmlLabels: asHtml },
    ...(elkRegistered ? { layout } : {}),
    // The ELK package carries its own, empty, icon list, so diagrams with icons use Dagre.
    ...(icons && elkRegistered ? { layout: "dagre" } : {}),
    // Mermaid's own mindmap arrangement, and ELK, both fail here; the tree layout draws it.
    ...(/^\s*mindmap\b/m.test(code) ? { layout: "dagre" } : {}),
  });
  try {
    const { svg } = await mermaid.render(id, withInit(code, init));
    let filled = /\brow-rect-odd\b/.test(svg) ? fillEntityRows(svg) : svg;
    // Only a pie with slice colours of its own: the app's colours suit its text already.
    const ownSlices = /%%\{[\s\S]*?\bpie\d+\b[\s\S]*?\}%%/.test(code) || Object.keys(own.themeVariables ?? {}).some((k) => /^pie\d+$/.test(k));
    if (/^\s*pie\b/m.test(code) && (ownSlices || ownTheme)) filled = readablePieText(filled);
    // A theme the diagram names keeps Mermaid's own look.
    if (!ownTheme && /^\s*C4\w*\b/m.test(code)) filled = themedC4Relations(filled, theme === "dark");
    if (!ownTheme && theme === "dark" && /^\s*sankey/m.test(code)) filled = visibleSankeyLinks(filled);
    return !asHtml && /^\s*(stateDiagram|usecase)/m.test(code) ? centreLabels(filled) : filled;
  } finally {
    document.getElementById(id)?.remove();
    document.getElementById(`d${id}`)?.remove();
  }
}

/**
 * A flowchart's connector ids in the order Mermaid numbers them for `linkStyle`. The same ids
 * are on the drawn lines (`data-id`), so a clicked line can be traced back to its number.
 */
export async function flowchartEdgeIds(code: string): Promise<string[]> {
  return (await flowchartEdges(code)).map((e) => e.id);
}

/** The connectors Mermaid reads from the source, in its numbering order. */
export async function flowchartEdges(code: string): Promise<{ id: string; start: string; end: string }[]> {
  const mermaid = await loadMermaid();
  const diagram = await mermaid.mermaidAPI.getDiagramFromText(stripIconTokens(code));
  const db = diagram.db as unknown as { getEdges?: () => { id?: string; start?: string; end?: string }[] };
  return db.getEdges?.().map((e) => ({ id: e.id ?? "", start: e.start ?? "", end: e.end ?? "" })) ?? [];
}

/** The boxes (subgraphs) Mermaid reads from the source, with the shapes inside each. */
export async function flowchartGroups(code: string): Promise<{ id: string; nodes: string[] }[]> {
  const mermaid = await loadMermaid();
  const diagram = await mermaid.mermaidAPI.getDiagramFromText(stripIconTokens(code));
  const db = diagram.db as unknown as { getSubGraphs?: () => { id: string; nodes: string[] }[] };
  return db.getSubGraphs?.() ?? [];
}
