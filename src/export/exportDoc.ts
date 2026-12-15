import type { HtmlOptions } from "./markdownToHtml";
import { downloadWeb, isTauri, pickSavePath, writeText } from "../workspace/fs";
import { isMac } from "../commands/keys";
import { classifyImage, isHostAllowed, localImage, webImage } from "../workspace/images";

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

const EXPORT_IMAGES_KEY = "mf-export-web-images";

/** Whether exports embed every web picture, or only those from websites the user chose to show. */
export function exportsEmbedAllWebImages(): boolean {
  try { return localStorage.getItem(EXPORT_IMAGES_KEY) === "all"; } catch { return false; }
}
export function setExportsEmbedAllWebImages(on: boolean) {
  try { localStorage.setItem(EXPORT_IMAGES_KEY, on ? "all" : "shown"); } catch { /* ignore */ }
}

/**
 * In the desktop app, every picture is put into the exported page itself, so the page loads
 * nothing when opened. Pictures beside the note are read from disk; web pictures are fetched
 * by the app if their website was shown in the editor (or the Privacy setting says all), and
 * otherwise become a link.
 */
async function pictureLoader(doc: ExportSource): Promise<HtmlOptions["embedImages"]> {
  if (!isTauri()) return undefined; // the web version keeps addresses, as browsers handle them
  const all = exportsEmbedAllWebImages();
  return async (src) => {
    const source = classifyImage(src, doc.path);
    switch (source.kind) {
      case "inline": return source.src;
      case "local": return localImage(source.path);
      case "web": return all || isHostAllowed(source.host) ? webImage(source.url) : null;
      default: return null;
    }
  };
}

/** The HTML page for a document. The converter (and KaTeX) load only when someone exports. */
async function renderPage(doc: ExportSource): Promise<string> {
  const { buildHtmlDocument } = await import("./markdownToHtml");
  return buildHtmlDocument(titleOf(doc), doc.text, {
    ...htmlOptions,
    footer: { fileName: doc.name, date: new Date() },
    embedImages: await pictureLoader(doc),
  });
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
  if (isTauri() && isMac()) return printInPage(html);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  // A frame made from srcdoc shares the app's origin, so nothing in it may run: no scripts.
  // Same origin lets this page call print() on it; modals let that print dialog open.
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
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

/** Where the macOS print copy of a document sits in the app's own page. */
const PRINT_ID = "mf-print";

/**
 * The export page's styles, rewritten for a shadow root: its `html` and `body` rules apply to
 * the root's host instead. `@page` rules cannot apply inside one, so they are left to the app.
 */
export function shadowCss(css: string): string {
  return css.replace(/(^|[\s,{}])(?::root|html|body)(?=[\s,{:.\[]|$)/g, "$1:host");
}

/** Shown only in print while a copy is waiting there: the copy, on plain white sheets. */
const PRINT_PAGE_CSS = `
  #${PRINT_ID} { display: none; }
  @media print {
    @page { margin: 0; }
    html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
    body > :not(#${PRINT_ID}) { display: none !important; }
    #${PRINT_ID} { display: block; }
  }
`;

/**
 * macOS: the web view there has no print() of its own, and Tauri can print only the app's main
 * page, not a frame in it. So the rendered page is copied into the main page, hidden on
 * screen and alone in print, and the main page is printed. The copy stays until the next
 * export: printing goes on after this returns, while the dialog is open, and there is no
 * sign of when it closes. The page is parsed without running anything; it was already
 * cleaned of scripts and event handlers, and the app's own CSP forbids inline script anyway.
 */
export async function printInPage(html: string): Promise<void> {
  document.getElementById(PRINT_ID)?.remove();
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.querySelectorAll("script, iframe, object, embed").forEach((n) => n.remove());
  const css = [...parsed.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");
  const host = document.createElement("div");
  host.id = PRINT_ID;
  host.setAttribute("aria-hidden", "true");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = shadowCss(css);
  root.append(style, ...[...parsed.body.childNodes].map((n) => document.importNode(n, true)));
  if (!document.getElementById(`${PRINT_ID}-page`)) {
    const page = document.createElement("style");
    page.id = `${PRINT_ID}-page`;
    page.textContent = PRINT_PAGE_CSS;
    document.head.append(page);
  }
  document.body.append(host);
  // Tauri swaps window.print on macOS for its own print command, which returns a promise.
  await (window.print() as unknown as Promise<void> | undefined);
}
