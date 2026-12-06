import { describe, expect, it } from "vitest";
import { markdownToHtml } from "../src/export/markdownToHtml";

describe("language label on code blocks in exports", () => {
  it("puts the code's language on the block", async () => {
    const html = await markdownToHtml("```python\nx = 1\n```\n");
    expect(html).toContain('<pre data-language="python">');
  });

  it("leaves a block without a language alone", async () => {
    expect(await markdownToHtml("```\nplain\n```\n")).not.toContain("data-language");
  });

  it("still turns mermaid blocks into diagrams", async () => {
    const html = await markdownToHtml("```mermaid\ngraph TD\n A-->B\n```\n", { renderDiagram: async () => "<svg>ok</svg>" });
    expect(html).toContain('<div class="diagram"><svg>ok</svg></div>');
  });
});
