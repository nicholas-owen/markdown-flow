import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";
import { plugins as mathPlugins } from "../src/editor/math";
import { detectNeeds } from "../src/editor/extras";

async function roundTrip(md: string) {
  const root = document.createElement("div");
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, md);
      configureMarkdownStyle(ctx);
    })
    .use(commonmark)
    .use(gfm)
    .use(mathPlugins)
    .create();
  const out = editor.action(getMarkdown());
  const html = root.innerHTML;
  await editor.destroy();
  return { out, html };
}

describe("detectNeeds", () => {
  it("finds inline and block math", () => {
    expect(detectNeeds("Euler: $e^{i\\pi}+1=0$ done").math).toBe(true);
    expect(detectNeeds("$$\nx\n$$").math).toBe(true);
    expect(detectNeeds("single $x$ char").math).toBe(true);
  });
  it("ignores prices and plain dollars", () => {
    expect(detectNeeds("It costs $5 and $10 today").math).toBe(false);
    expect(detectNeeds("just one $ sign").math).toBe(false);
    expect(detectNeeds("escaped \\$5 and \\$6").math).toBe(false);
  });
  it("finds mermaid fences only", () => {
    expect(detectNeeds("```mermaid\ngraph TD\n```").diagram).toBe(true);
    expect(detectNeeds("~~~mermaid\ngraph TD\n~~~").diagram).toBe(true);
    expect(detectNeeds("```js\nlet x\n```").diagram).toBe(false);
    expect(detectNeeds("a mermaid swims").diagram).toBe(false);
  });
});

describe("math in the visual editor", () => {
  it("renders inline and block math with KaTeX and writes the same Markdown back", async () => {
    const src = "Euler: $e^{i\\pi}+1=0$ here.\n\n$$\n\\int_0^1 x^2 dx\n$$\n";
    const { out, html } = await roundTrip(src);
    expect(html).toContain("katex");
    expect(out).toBe(src);
  });

  it("shows a mistake in one formula in red and still draws the rest of the note", async () => {
    // Before: KaTeX threw on an unknown command and the whole visual view stayed empty.
    const src = "Before $\\notacommand{x}$ after.\n\n$$\n\\frac{1}{\n$$\n\nGood: $a^2$ and the end.\n";
    const { out, html } = await roundTrip(src);
    expect(html).toContain("katex-error");
    expect(html).toContain("Good:");
    expect(html).toContain("the end.");
    expect(html).toMatch(/class="katex"/);
    expect(out).toBe(src);
  });

  it("keeps prices as plain text, not equations", async () => {
    const { html } = await roundTrip("It costs $5 and $10 today.\n");
    expect(html).not.toContain("katex");
    expect(html).toContain("costs $5 and $10 today");
  });
});
