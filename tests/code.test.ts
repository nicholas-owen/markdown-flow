import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { highlightRanges, isKnownLanguage, languageName, plugins as codePlugins } from "../src/editor/codeHighlight";
import { detectNeeds } from "../src/editor/extras";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";
import { markdownToHtml } from "../src/export/markdownToHtml";

describe("language names", () => {
  it("reduces a fence line to the language", () => {
    expect(languageName("TS")).toBe("ts");
    expect(languageName("python title=x")).toBe("python");
    expect(languageName("js {1,3}")).toBe("js");
    expect(languageName("")).toBe("");
  });
  it("knows common languages and their aliases, not made-up ones", () => {
    expect(isKnownLanguage("typescript")).toBe(true);
    expect(isKnownLanguage("ts")).toBe(true);
    expect(isKnownLanguage("py")).toBe(true);
    expect(isKnownLanguage("sh")).toBe(true);
    expect(isKnownLanguage("klingon")).toBe(false);
    expect(isKnownLanguage("")).toBe(false);
  });
});

describe("highlightRanges", () => {
  const code = 'const x = "hi"; // note';
  it("returns offsets of tokens inside the code", () => {
    const r = highlightRanges(code, "js");
    const text = (cls: string) => r.filter((t) => t.cls.includes(cls)).map((t) => code.slice(t.from, t.to));
    expect(text("hljs-keyword")).toContain("const");
    expect(text("hljs-string")).toContain('"hi"');
    expect(text("hljs-comment")).toContain("// note");
  });
  it("gives nothing for an unknown or missing language", () => {
    expect(highlightRanges(code, "klingon")).toEqual([]);
    expect(highlightRanges(code, "")).toEqual([]);
  });
  it("keeps every range inside the code", () => {
    for (const t of highlightRanges(code, "js")) {
      expect(t.from).toBeGreaterThanOrEqual(0);
      expect(t.to).toBeLessThanOrEqual(code.length);
      expect(t.to).toBeGreaterThan(t.from);
    }
  });
});

describe("detectNeeds for code", () => {
  it("wants the highlighter for a fence with a language", () => {
    expect(detectNeeds("```ts\nlet x\n```").code).toBe(true);
    expect(detectNeeds("~~~python\nx=1\n~~~").code).toBe(true);
  });
  it("does not for a bare fence, plain text, or mermaid", () => {
    expect(detectNeeds("```\nplain\n```").code).toBe(false);
    expect(detectNeeds("no code here").code).toBe(false);
    expect(detectNeeds("```mermaid\ngraph TD\n```").code).toBe(false);
  });
});

describe("code in the visual editor", () => {
  const src = "```ts\nconst x = 1; // hi\n```\n";
  it("colours tokens without changing the Markdown", async () => {
    const root = document.createElement("div");
    const editor = await Editor.make()
      .config((ctx) => { ctx.set(rootCtx, root); ctx.set(defaultValueCtx, src); configureMarkdownStyle(ctx); })
      .use(commonmark).use(gfm).use(codePlugins)
      .create();
    const out = editor.action(getMarkdown());
    const html = root.innerHTML;
    await editor.destroy();
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("hljs-comment");
    expect(out).toBe(src);
  });
});

describe("code in exports", () => {
  it("colours fenced code by language", async () => {
    const html = await markdownToHtml('```ts\nconst x: number = 1;\n```\n');
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("language-ts");
  });
  it("leaves unknown languages as plain code", async () => {
    const html = await markdownToHtml("```klingon\nqapla\n```\n");
    expect(html).toContain("qapla");
    expect(html).not.toContain("hljs-");
  });
  it("still turns mermaid blocks into diagrams", async () => {
    const html = await markdownToHtml("```mermaid\ngraph TD\n A-->B\n```\n", { renderDiagram: async () => "<svg>ok</svg>" });
    expect(html).toContain('<div class="diagram"><svg>ok</svg></div>');
  });
  it("escapes code so it cannot inject markup", async () => {
    const html = await markdownToHtml("```html\n<script>alert(1)</script>\n```\n");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&#x3C;");
  });
});

describe("extra languages", () => {
  it("highlights the added languages and their aliases", () => {
    for (const l of ["julia", "powershell", "ps1", "scala", "dart", "clojure", "clj", "dockerfile", "docker", "rust"]) {
      expect(isKnownLanguage(l), l).toBe(true);
    }
    expect(highlightRanges("function f(x)\n  return x\nend", "julia").length).toBeGreaterThan(0);
  });
  it("highlights them in exports", async () => {
    expect(await markdownToHtml("```julia\nfunction f(x)\n  x\nend\n```\n")).toContain("hljs-keyword");
  });
});
