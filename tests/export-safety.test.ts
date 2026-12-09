import { describe, expect, it } from "vitest";
import { buildHtmlDocument, EXPORT_CSP, markdownToHtml } from "../src/export/markdownToHtml";

describe("exported pages carry nothing that runs", () => {
  it("drops javascript: and other script links", async () => {
    const html = await markdownToHtml(
      "[a](javascript:alert(1)) [b](JaVaScRiPt:alert(1)) [c](vbscript:x) [d](data:text/html,<script>alert(1)</script>)\n",
    );
    expect(html).not.toMatch(/javascript:|vbscript:|data:/i);
    expect(html).toContain(">a</a>"); // the text stays, without an address
  });

  it("keeps web, mail and in-page links", async () => {
    const html = await markdownToHtml("[w](https://example.com/x?y=1) [m](mailto:a@b.c) [h](#part) [r](notes/a.md)\n");
    expect(html).toContain('href="https://example.com/x?y=1"');
    expect(html).toContain('href="mailto:a@b.c"');
    expect(html).toContain('href="#part"');
    expect(html).toContain('href="notes/a.md"');
  });

  it("drops script and data image addresses, keeps web images", async () => {
    const html = await markdownToHtml("![x](javascript:alert(1)) ![y](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=) ![z](https://example.com/z.png)\n");
    expect(html).toContain('<img alt="y">');
    expect(html).not.toMatch(/javascript:|data:/i);
    expect(html).toContain('src="https://example.com/z.png"');
  });

  it("still drops raw HTML", async () => {
    const html = await markdownToHtml('<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n\nText <b onclick="x()">bold</b>\n');
    expect(html).not.toMatch(/onerror|onclick|<script/i);
  });

  it("keeps equations as MathML", async () => {
    const html = await markdownToHtml("$$\n\\frac{a}{b} + \\sqrt[3]{x} \\color{red}{y}\n$$\n");
    expect(html).toContain('<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">');
    expect(html).toContain("<mfrac>");
    expect(html).toContain("<mroot>");
    expect(html).toContain('mathcolor="red"');
  });

  it("keeps code colouring and language labels", async () => {
    const html = await markdownToHtml("```ts\nconst x = 1;\n```\n");
    expect(html).toContain('<pre data-language="ts"><code class="hljs language-ts">');
    expect(html).toContain('class="hljs-keyword"');
  });

  it("keeps task lists and working footnotes", async () => {
    const html = await markdownToHtml("- [x] done\n- [ ] todo\n\nSee[^1].\n\n[^1]: Note.\n");
    expect(html).toContain('<input type="checkbox" checked disabled>');
    const ref = /href="#(user-content-fn-1)"/.exec(html)?.[1];
    expect(ref).toBeTruthy();
    expect(html).toContain(`id="${ref}"`); // the footnote link still lands on its footnote
  });

  it("gives the page a policy that allows no scripts, frames or forms", async () => {
    const page = await buildHtmlDocument("t", "# t\n");
    expect(page).toContain(`<meta http-equiv="Content-Security-Policy" content="${EXPORT_CSP}">`);
    expect(EXPORT_CSP).toContain("default-src 'none'");
    expect(EXPORT_CSP).not.toMatch(/script-src|frame-src|unsafe-eval/);
  });
});
