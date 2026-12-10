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

describe("dollar signs written back from the visual editor", () => {
  /** Writes the note, then reads what was written and writes it again: it must not change. */
  async function stable(src: string) {
    const first = await roundTrip(src);
    const second = await roundTrip(first.out);
    expect(second.out).toBe(first.out);
    return first;
  }

  it("leaves prices as they were typed, not as \\$5", async () => {
    for (const src of [
      "Maths $x^2$ here.\n\nIt costs $5 and $10 today.\n",
      "Maths $x^2$ here.\n\nIt costs $5 and **cheap**.\n",
      "Maths $x^2$ here.\n\n# Prices from $5\n",
      "Maths $x^2$ here.\n\n| Item | Cost |\n| ---- | ---- |\n| Tea  | $2   |\n",
      "Maths $x^2$ here.\n\nPrices in $\n",
    ]) {
      expect((await stable(src)).out).toBe(src);
    }
  });

  it("escapes a dollar that could pair with another one", async () => {
    // A formula in the same paragraph: a bare $ before it would join up with its first $.
    const withMath = await stable("Maths $x$ costs $5 today.\n");
    expect(withMath.out).toBe("Maths $x$ costs \\$5 today.\n");
    // Dollars on both sides of emphasis would be read as one formula, losing the emphasis.
    const split = await stable("Costs \\$5 *and* \\$10.\n");
    expect(split.out).toBe("Costs \\$5 *and* \\$10.\n");
    expect((await roundTrip(split.out)).html).toContain("<em>");
    // No space just inside the pair, so this is a formula: the source said "$5,$" as text.
    expect((await stable("Pay \\$5,\\$10 now.\n")).out).toBe("Pay \\$5,\\$10 now.\n");
    // $$ can start a formula block.
    expect((await stable("Maths $x$.\n\nCosts $$5.\n")).out).toBe("Maths $x$.\n\nCosts \\$\\$5.\n");
  });

  it("writes a typed \\$5 as $5 when that reads back the same", async () => {
    // The editor keeps the text "$5", not how it was typed; both read as plain "$5".
    expect((await stable("Maths $x$.\n\nIt costs \\$5 today.\n")).out).toBe("Maths $x$.\n\nIt costs $5 today.\n");
  });
});
