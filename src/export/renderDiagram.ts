let counter = 0;
let elkRegistered = false;

/** Colours for boxes, lines and label chips, matched to the app's light and dark themes. */
export function diagramThemeVariables(dark: boolean) {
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

/**
 * Removes Font Awesome icon tokens such as `fa:fa-car`. Mermaid only draws them when the
 * icon font is loaded, which it is not here; plain SVG labels would show the raw token.
 */
export function stripIconTokens(code: string): string {
  return code.replace(/\bfa[srblk]?:fa-[\w-]+\s*/g, "");
}

/** Mermaid source to SVG, cleaning up the scratch elements Mermaid leaves in the page. */
export async function renderMermaid(code: string, opts: DiagramOptions = {}): Promise<string> {
  const { theme = "default", htmlLabels = true, layout = "dagre" } = opts;
  const mermaid = (await import("mermaid")).default;
  // ELK is a separate chunk, fetched only when something asks for it (here, or in front matter).
  if (!elkRegistered && (layout === "elk" || /^\s*layout:\s*elk\b/m.test(code))) {
    mermaid.registerLayoutLoaders((await import("@mermaid-js/layout-elk")).default);
    elkRegistered = true;
  }
  const id = `mf-mmd-${++counter}`;
  // The init directive sets these for this one diagram without touching global config.
  const init = JSON.stringify({
    theme: "base",
    themeVariables: diagramThemeVariables(theme === "dark"),
    htmlLabels,
    flowchart: { htmlLabels },
    ...(elkRegistered ? { layout } : {}),
  });
  try {
    const { svg } = await mermaid.render(id, withInit(stripIconTokens(code), init));
    return svg;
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
  const mermaid = (await import("mermaid")).default;
  const diagram = await mermaid.mermaidAPI.getDiagramFromText(stripIconTokens(code));
  const db = diagram.db as unknown as { getEdges?: () => { id?: string; start?: string; end?: string }[] };
  return db.getEdges?.().map((e) => ({ id: e.id ?? "", start: e.start ?? "", end: e.end ?? "" })) ?? [];
}

/** The boxes (subgraphs) Mermaid reads from the source, with the shapes inside each. */
export async function flowchartGroups(code: string): Promise<{ id: string; nodes: string[] }[]> {
  const mermaid = (await import("mermaid")).default;
  const diagram = await mermaid.mermaidAPI.getDiagramFromText(stripIconTokens(code));
  const db = diagram.db as unknown as { getSubGraphs?: () => { id: string; nodes: string[] }[] };
  return db.getSubGraphs?.() ?? [];
}
