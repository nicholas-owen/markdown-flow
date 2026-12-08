import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { languages } from "../editor/languages";
import { dollarsBackToText } from "../editor/dollarFix";
import { remarkNoteLines } from "../editor/noteLines";
import { APP } from "../about/info";
import { splitFrontMatter } from "../properties/frontMatter";

/** Removes a leading YAML front-matter block, which is metadata and not page content. */
export function stripFrontMatter(md: string): string {
  return splitFrontMatter(md).body;
}

export interface HtmlOptions {
  /** Turns Mermaid source into SVG. Without it, diagrams stay as code blocks. */
  renderDiagram?: (code: string) => Promise<string>;
  /** Adds a closing line: file name, export date and time, and the app and version that made it. */
  footer?: { fileName: string; date: Date };
}

/** Copies a code block's language onto its <pre>, so the page can show it as a small label. */
function labelCodeLanguage() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (tree: any) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const walk = (n: any) => {
      if (n.type === "element" && n.tagName === "pre") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const code = n.children?.find((c: any) => c.type === "element" && c.tagName === "code");
        const classes: string[] = (code?.properties?.className ?? []).map(String);
        const lang = classes.find((c) => c.startsWith("language-"))?.slice("language-".length);
        // Mermaid blocks become diagrams, and are matched by their plain <pre> below.
        if (lang && lang !== "mermaid") n.properties = { ...n.properties, dataLanguage: lang };
      }
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
/** Back to the text as written. The HTML writer encodes "<" and "&" by number ("&#x3C;"). */
const unescapeHtml = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, hex, dec, name) =>
    name ? NAMED[name.toLowerCase()] : String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10)));

/**
 * Markdown (CommonMark + GFM + maths) to an HTML fragment. Equations become MathML, which
 * needs no fonts or stylesheet. Raw HTML in the source is dropped.
 */
export async function markdownToHtml(md: string, opts: HtmlOptions = {}): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkNoteLines)
    .use(() => (tree) => dollarsBackToText(tree as never))
    .use(remarkRehype)
    .use(rehypeKatex, { output: "mathml" as const, throwOnError: false } as never)
    // Colour code by its fence language; mermaid is drawn as a diagram, so leave it alone.
    .use(rehypeHighlight, { languages, detect: false, ignoreMissing: true, plainText: ["mermaid"] })
    .use(labelCodeLanguage)
    .use(rehypeStringify)
    .process(stripFrontMatter(md));
  let html = String(file);

  if (opts.renderDiagram) {
    const render = opts.renderDiagram;
    const re = /<pre><code class="[^"]*language-mermaid[^"]*">([\s\S]*?)<\/code><\/pre>/g;
    const jobs = [...html.matchAll(re)].map(async (m) => {
      try { return `<div class="diagram">${await render(unescapeHtml(m[1]))}</div>`; }
      catch { return m[0]; } // a diagram that will not draw stays as its source
    });
    const out = await Promise.all(jobs);
    let i = 0;
    html = html.replace(re, () => out[i++]);
  }
  return html;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STYLE = `
  :root { color-scheme: light; }
  body { font: 16px/1.7 -apple-system, "Segoe UI", system-ui, sans-serif; color: #1a1b25; max-width: 760px; margin: 40px auto; padding: 0 24px; }
  h1, h2, h3, h4 { line-height: 1.25; letter-spacing: -0.01em; margin: 1.6em 0 .5em; }
  h1 { font-size: 2em; margin-top: 0; } h2 { font-size: 1.5em; } h3 { font-size: 1.2em; }
  a { color: #3c3fa8; }
  code { font: .9em ui-monospace, "Cascadia Code", Consolas, monospace; background: #eef0fb; color: #3c3fa8; padding: .15em .4em; border-radius: 6px; }
  pre { background: #f3f4f8; padding: 14px 16px; border-radius: 10px; overflow: auto; }
  pre code { background: none; color: inherit; padding: 0; }
  pre[data-language] { position: relative; }
  pre[data-language]::after { content: attr(data-language); position: absolute; top: 6px; right: 12px; font: 600 11px/1 ui-monospace, "Cascadia Code", Consolas, monospace; letter-spacing: .03em; color: #3c3fa8; }
  .hljs-keyword, .hljs-selector-tag, .hljs-doctag { color: #7e22ce; }
  .hljs-string, .hljs-regexp, .hljs-addition { color: #0f766e; }
  .hljs-number, .hljs-literal, .hljs-symbol, .hljs-bullet { color: #b45309; }
  .hljs-comment, .hljs-quote { color: #5f647c; font-style: italic; }
  .hljs-title, .hljs-title.function_ { color: #1d4ed8; }
  .hljs-built_in, .hljs-type, .hljs-title.class_ { color: #0e7490; }
  .hljs-attr, .hljs-attribute, .hljs-property, .hljs-variable, .hljs-params, .hljs-template-variable { color: #9a3412; }
  .hljs-tag, .hljs-name, .hljs-selector-class, .hljs-selector-id, .hljs-meta { color: #be123c; }
  .hljs-deletion { color: #be123c; text-decoration: line-through; }
  .hljs-strong { font-weight: 700; } .hljs-emphasis { font-style: italic; }
  blockquote { margin: 1em 0; padding: .4em 1em; background: #eef0fb; border-radius: 10px; }
  blockquote p { margin: .4em 0; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  th, td { border: 1px solid #d9dbe8; padding: 8px 12px; text-align: left; }
  th { background: #f3f4f8; }
  img { max-width: 100%; }
  .diagram { margin: 1.2em 0; text-align: center; }
  .diagram svg { max-width: 100%; height: auto; line-height: normal; }
  /* Diagrams with icons have HTML labels, whose boxes were measured with tighter lines. */
  .diagram foreignObject { overflow: visible; }
  .diagram foreignObject div, .diagram foreignObject p { line-height: 1.15 !important; margin: 0; }
  math[display="block"] { display: block; margin: 1em 0; text-align: center; }
  hr { border: 0; border-top: 1px solid #d9dbe8; margin: 2em 0; }
  ul.contains-task-list { list-style: none; padding-left: 1.2em; }
  @media print { body { margin: 0; max-width: none; } pre, blockquote, table, img { break-inside: avoid; } }
`;

/**
 * Added to a page that has a footer. On screen the footer sits at the foot of the window, or
 * after the text when that is longer. In print it sits at the foot of every sheet.
 */
const FOOTER_STYLE = `
  body { display: flex; flex-direction: column; min-height: calc(100vh - 80px); }
  .export-sheet { margin: 0 0 3em; break-inside: auto; }
  .export-sheet > * > tr > td { border: 0; padding: 0; }
  .export-footer { margin-top: auto; padding-top: 12px; border-top: 1px solid #d9dbe8; font-size: 12px; color: #5b5f73; background: #fff; }
  @media print {
    /* No page margin leaves the print dialog nowhere to add its own date and title lines. */
    @page { margin: 0; }
    body { display: block; min-height: 0; padding: 0 16mm; }
    .export-sheet { margin: 0; break-inside: auto; }
    /* The table's head and foot repeat on every sheet, which keeps the text clear of the edges. */
    .export-sheet > thead, .export-sheet > tfoot { break-inside: avoid; }
    .export-head-space { height: 16mm; }
    .export-foot-space { height: 24mm; }
    .export-footer { position: fixed; left: 16mm; right: 16mm; bottom: 10mm; }
  }
`;

/** "5 December 2026 at 14:05", in the reader's own language and order. */
export const formatExportDate = (d: Date) =>
  d.toLocaleString(undefined, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The small line at the foot of an exported page. */
function footerHtml(f: NonNullable<HtmlOptions["footer"]>): string {
  return `<footer class="export-footer">${esc(f.fileName)} · ${esc(formatExportDate(f.date))} · Exported from ${esc(APP.name)} ${esc(APP.version)}</footer>`;
}

/** A complete, self-contained HTML page for a document. */
export async function buildHtmlDocument(title: string, md: string, opts: HtmlOptions = {}): Promise<string> {
  const body = await markdownToHtml(md, opts);
  const content = !opts.footer ? body : `<table class="export-sheet" role="presentation">
<thead><tr><td><div class="export-head-space"></div></td></tr></thead>
<tbody><tr><td>
${body}
</td></tr></tbody>
<tfoot><tr><td><div class="export-foot-space"></div></td></tr></tfoot>
</table>
${footerHtml(opts.footer)}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${STYLE}${opts.footer ? FOOTER_STYLE : ""}</style>
</head>
<body>
${content}
</body>
</html>
`;
}
