import type { HtmlOptions } from "./markdownToHtml";
import { downloadWeb, isTauri, pickSavePath, writeText } from "../workspace/fs";

interface ExportSource {
  name: string;
  path: string | null;
  text: string;
}

// Exported pages are always light. Mermaid is only loaded if the document has a diagram.
const htmlOptions: HtmlOptions = {
  renderDiagram: async (code) => (await import("./renderDiagram")).renderMermaid(code, { theme: "default", htmlLabels: false, layout: (await import("../editor/diagramLayout")).getDiagramLayout() }),
};

const stem = (name: string) => name.replace(/\.[^.]+$/, "");

/** The HTML page for a document. The converter (and KaTeX) load only when someone exports. */
async function renderPage(doc: ExportSource): Promise<string> {
  const { buildHtmlDocument } = await import("./markdownToHtml");
  return buildHtmlDocument(titleOf(doc), doc.text, { ...htmlOptions, footer: { fileName: doc.name, date: new Date() } });
}

/** Page title: the first heading, else the file name. */
function titleOf(doc: ExportSource): string {
  const m = /^#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(doc.text);
  return m ? m[1] : stem(doc.name);
}

/** Saves the document as a standalone .html file next to the original (or via a download). */
export async function exportHtml(doc: ExportSource): Promise<string | null> {
  const html = await renderPage(doc);
  const fileName = `${stem(doc.name)}.html`;
  if (!isTauri()) {
    downloadWeb(fileName, html);
    return fileName;
  }
  const suggested = doc.path ? doc.path.replace(/\.[^.\\/]+$/, "") + ".html" : fileName;
  const path = await pickSavePath(suggested, [{ name: "HTML page", extensions: ["html"] }]);
  if (!path) return null;
  await writeText(path, html);
  return path;
}

/**
 * Opens the system print dialog for the rendered document. Choosing "Save as PDF" (or
 * "Microsoft Print to PDF") there produces the PDF, so no PDF engine needs to be bundled.
 */
export async function exportPdf(doc: ExportSource): Promise<void> {
  const html = await renderPage(doc);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.srcdoc = html;
  await new Promise<void>((resolve) => {
    frame.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      resolve();
    };
    document.body.appendChild(frame);
  });
  // Keep the frame alive while the dialog is open, then tidy up.
  window.setTimeout(() => frame.remove(), 120_000);
}
