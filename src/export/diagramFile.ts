/** One diagram saved as an .svg file of its own, to open or place in other programs. */
import { downloadWeb, isTauri, pickSavePath, writeText } from "../workspace/fs";

const SVG_NS = "http://www.w3.org/2000/svg";
/** The diagram font is the app's own, which other programs lack, so name ones they have. */
const FONTS = 'text, tspan { font-family: Inter, "Segoe UI", system-ui, -apple-system, Arial, sans-serif; }';
/** Diagrams with icons have HTML labels, whose boxes were measured with tighter lines. */
const ICON_LABELS = "foreignObject { overflow: visible; } foreignObject div, foreignObject p { line-height: 1.15 !important; margin: 0; }";

/**
 * Turns Mermaid's SVG, made to stretch inside a web page, into a file that stands alone: its
 * real size, a white background, and well-formed XML.
 */
export function standaloneSvg(svg: string): string {
  const box = document.createElement("div");
  box.innerHTML = svg;
  const root = box.querySelector("svg");
  if (!root) throw new Error("Nothing was drawn");

  const view = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (view.length === 4 && view.every(Number.isFinite)) {
    const [x, y, width, height] = view;
    root.setAttribute("width", String(Math.ceil(width)));
    root.setAttribute("height", String(Math.ceil(height)));
    root.style.removeProperty("max-width");
    const paper = document.createElementNS(SVG_NS, "rect");
    for (const [k, v] of Object.entries({ x, y, width, height })) paper.setAttribute(k, String(v));
    paper.setAttribute("style", "fill:#ffffff !important;stroke:none !important");
    root.prepend(paper);
  }
  const style = document.createElementNS(SVG_NS, "style");
  style.textContent = root.querySelector("foreignObject") ? `${FONTS} ${ICON_LABELS}` : FONTS;
  root.prepend(style);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(root)}\n`;
}

/** A file name from the diagram's title, if it has one. */
export function svgFileName(code: string): string {
  const title = /^[ \t]*title:?[ \t]+(.+?)[ \t]*\r?$/m.exec(code)?.[1] ?? "";
  const safe = title.replace(/^["']|["']$/g, "").replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  return `${safe.slice(0, 60).replace(/[. ]+$/, "") || "diagram"}.svg`;
}

/** Asks where to save, then writes the diagram. Resolves to where it went, or null if cancelled. */
export async function exportSvg(code: string): Promise<string | null> {
  const { renderMermaid } = await import("./renderDiagram");
  const { getDiagramLayout } = await import("../editor/diagramLayout");
  // Light, like the other exports, with labels as SVG text so other programs can read them.
  const svg = standaloneSvg(await renderMermaid(code, { theme: "default", htmlLabels: false, layout: getDiagramLayout() }));
  const name = svgFileName(code);
  if (!isTauri()) {
    downloadWeb(name, svg, "image/svg+xml");
    return name;
  }
  const path = await pickSavePath(name, [{ name: "SVG image", extensions: ["svg"] }]);
  if (!path) return null;
  await writeText(path, svg);
  return path;
}
