import { describe, expect, it } from "vitest";
import { formatKeys, matches } from "../src/commands/keys";
import { fuzzyMatch, rank } from "../src/commands/fuzzy";
import { findInText, searchFiles, type FileResult } from "../src/search/folderSearch";
import { stripIconTokens } from "../src/export/renderDiagram";
import { buildHtmlDocument, formatExportDate, markdownToHtml, stripFrontMatter } from "../src/export/markdownToHtml";

const ev = (key: string, o: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) =>
  ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });

describe("keyboard shortcuts", () => {
  it("matches Mod+key as Ctrl on Windows/Linux and Cmd on macOS", () => {
    expect(matches(ev("s", { ctrlKey: true }), "Mod+S", false)).toBe(true);
    expect(matches(ev("s", { metaKey: true }), "Mod+S", false)).toBe(false);
    expect(matches(ev("s", { metaKey: true }), "Mod+S", true)).toBe(true);
  });
  it("requires exactly the listed modifiers", () => {
    expect(matches(ev("P", { ctrlKey: true, shiftKey: true }), "Mod+Shift+P", false)).toBe(true);
    expect(matches(ev("p", { ctrlKey: true }), "Mod+Shift+P", false)).toBe(false);
    expect(matches(ev("p", { ctrlKey: true, shiftKey: true }), "Mod+P", false)).toBe(false);
    expect(matches(ev("t", { ctrlKey: true, altKey: true }), "Mod+Alt+T", false)).toBe(true);
  });
  it("handles named keys", () => {
    expect(matches(ev("Tab", { ctrlKey: true }), "Mod+Tab", false)).toBe(true);
    expect(matches(ev("Tab", { ctrlKey: true, shiftKey: true }), "Mod+Shift+Tab", false)).toBe(true);
  });
  it("formats for display", () => {
    expect(formatKeys("Mod+Shift+P", false)).toBe("Ctrl+Shift+P");
    expect(formatKeys("Mod+Shift+P", true)).toBe("⌘⇧P");
    expect(formatKeys("Mod+Tab", false)).toBe("Ctrl+Tab");
  });
});

describe("fuzzy matching", () => {
  it("matches scattered characters in order, not out of order", () => {
    expect(fuzzyMatch("rdm", "README.md")).not.toBeNull();
    expect(fuzzyMatch("mdr", "README.md")).toBeNull();
  });
  it("returns the matched positions", () => {
    expect(fuzzyMatch("md", "notes.md")!.indexes).toEqual([6, 7]);
  });
  it("ranks a substring and a word start above a scattered match", () => {
    const r = rank(["architecture.md", "road-map.md", "roadmap.md"], "road", (s) => s);
    expect(r[0].item).toBe("roadmap.md");
    expect(r.map((x) => x.item)).toContain("road-map.md");
    expect(r.map((x) => x.item)).not.toContain("architecture.md");
  });
  it("matches everything for an empty query", () => {
    expect(rank(["a", "b"], "", (s) => s)).toHaveLength(2);
  });
});

describe("findInText", () => {
  const text = "# Title\n\nFirst line about Cats.\nNothing here\nMore CATS and cats\n";
  it("is case-insensitive and reports one hit per line with line numbers", () => {
    const hits = findInText(text, "cats");
    expect(hits.map((h) => h.line)).toEqual([2, 4]);
    expect(hits[0].snippet.slice(hits[0].start, hits[0].start + hits[0].length)).toBe("Cats");
  });
  it("finds nothing for an empty query", () => {
    expect(findInText(text, "")).toEqual([]);
  });
  it("shortens very long lines around the match", () => {
    const long = "x".repeat(400) + " needle " + "y".repeat(400);
    const [hit] = findInText(long, "needle");
    expect(hit.snippet.length).toBeLessThanOrEqual(140);
    expect(hit.snippet.slice(hit.start, hit.start + 6)).toBe("needle");
  });
});

describe("HTML export", () => {
  it("converts headings, emphasis, tables and task lists", async () => {
    const html = await markdownToHtml("# Hi\n\n**bold** and *it*\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n");
    expect(html).toContain("<h1>Hi</h1>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<table>");
    expect(html).toContain('type="checkbox"');
  });
  it("drops raw HTML so exported pages cannot run script", async () => {
    const html = await markdownToHtml("hello <script>alert(1)</script>\n\n<img src=x onerror=alert(1)>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
  });
  it("renders maths as MathML, so the page needs no fonts or stylesheet", async () => {
    const html = await markdownToHtml("Inline $x^2$ and\n\n$$\n\\frac{1}{3}\n$$\n");
    expect(html).toContain("<math");
    expect(html).not.toContain("katex-html");
  });
  it("leaves prices alone", async () => {
    const html = await markdownToHtml("It costs $5 and $10 today.");
    expect(html).not.toContain("<math");
    expect(html).toContain("$5 and $10");
  });
  it("replaces mermaid blocks with the rendered diagram when a renderer is given", async () => {
    const md = "```mermaid\ngraph TD\n  A-->B\n```\n\n```js\nlet a = 1 < 2;\n```\n";
    const seen: string[] = [];
    const html = await markdownToHtml(md, { renderDiagram: async (code) => { seen.push(code); return "<svg>ok</svg>"; } });
    expect(seen).toEqual(["graph TD\n  A-->B\n"]);
    expect(html).toContain('<div class="diagram"><svg>ok</svg></div>');
    expect(html).toContain("language-js"); // other code blocks untouched
  });
  it("hands the diagram over exactly as written", async () => {
    const code = `classDiagram\n  Animal <|-- Dog : "a & b" -> 'c' &lt; &#60;\n`;
    const seen: string[] = [];
    await markdownToHtml("```mermaid\n" + code + "```\n", { renderDiagram: async (c) => { seen.push(c); return "<svg/>"; } });
    expect(seen).toEqual([code]);
  });
  it("keeps a diagram as source when it cannot be drawn", async () => {
    const html = await markdownToHtml("```mermaid\nnot valid\n```", { renderDiagram: async () => { throw new Error("bad"); } });
    expect(html).toContain("language-mermaid");
  });
  it("adds a footer with the file name, date and source app when asked", async () => {
    const date = new Date(2026, 11, 5);
    const page = await buildHtmlDocument("T", "# x", { footer: { fileName: "My <notes>.md", date } });
    expect(page).toContain('<footer class="export-footer">');
    expect(page).toContain("My &lt;notes&gt;.md");
    expect(page).toContain(formatExportDate(date));
    expect(page).toMatch(/Exported from markdown-flow \d+\.\d+\.\d+<\/footer>/);
    expect(formatExportDate(new Date(2026, 11, 5, 14, 7))).toContain(":07");
    expect(page).toContain("@page { margin: 0; }"); // no date and title lines from the print dialog
    expect(page.indexOf("<h1>x</h1>")).toBeLessThan(page.indexOf("export-footer\">"));
  });
  it("has no footer by default", async () => {
    expect(await buildHtmlDocument("T", "# x")).not.toContain('<footer class="export-footer">');
  });
  it("strips Font Awesome icon tokens from diagram labels", () => {
    expect(stripIconTokens("C -->|Three| F[fa:fa-car Car]")).toBe("C -->|Three| F[Car]");
    expect(stripIconTokens("A[fas:fa-user-circle Bob]")).toBe("A[Bob]");
    expect(stripIconTokens("A[Plain label]")).toBe("A[Plain label]");
  });
  it("removes YAML front matter", () => {
    expect(stripFrontMatter("---\ntitle: X\n---\n# Body")).toBe("# Body");
    expect(stripFrontMatter("# No front matter")).toBe("# No front matter");
  });
  it("builds a complete page with an escaped title", async () => {
    const page = await buildHtmlDocument('A "quoted" <title>', "# x");
    expect(page.startsWith("<!doctype html>")).toBe(true);
    expect(page).toContain("<title>A &quot;quoted&quot; &lt;title&gt;</title>");
    expect(page).toContain("<h1>x</h1>");
  });
});

describe("searchFiles", () => {
  const files = ["a.md", "b.md", "c.md"].map((n) => ({ name: n, path: `/r/${n}`, isDir: false }));
  const disk: Record<string, string> = { "/r/a.md": "alpha\nneedle one", "/r/b.md": "nothing", "/r/c.md": "NEEDLE two" };
  const run = async (overrides = new Map<string, string>(), cancelled = () => false) => {
    const out: FileResult[] = [];
    await searchFiles(files, "needle", {
      overrides, cancelled, rel: (p) => p.replace("/r/", ""),
      read: async (p) => disk[p],
      onResult: (r) => out.push(r),
    });
    return out.sort((a, b) => a.rel.localeCompare(b.rel));
  };

  it("reports only files with matches", async () => {
    const r = await run();
    expect(r.map((x) => x.rel)).toEqual(["a.md", "c.md"]);
    expect(r[0].hits[0].line).toBe(1);
  });
  it("prefers unsaved text of open documents over the file on disk", async () => {
    const r = await run(new Map([["/r/b.md", "now has a needle"]]));
    expect(r.map((x) => x.rel)).toEqual(["a.md", "b.md", "c.md"]);
  });
  it("stops reading when cancelled", async () => {
    expect(await run(new Map(), () => true)).toEqual([]);
  });
});

describe("the literal Control key", () => {
  const ev = (key: string, m: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }>) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });
  it("is Control on macOS too, so Cmd+Tab is left to the system", () => {
    expect(matches(ev("Tab", { ctrlKey: true }), "Ctrl+Tab", true)).toBe(true);
    expect(matches(ev("Tab", { metaKey: true }), "Ctrl+Tab", true)).toBe(false);
    expect(matches(ev("Tab", { ctrlKey: true }), "Ctrl+Tab", false)).toBe(true);
    expect(formatKeys("Ctrl+Shift+Tab", true)).toBe("⌃⇧Tab");
    expect(formatKeys("Ctrl+Tab", false)).toBe("Ctrl+Tab");
  });
  it("shows the backslash shortcut", () => {
    expect(matches(ev("\\", { ctrlKey: true }), "Mod+\\", false)).toBe(true);
    expect(formatKeys("Mod+\\", false)).toBe("Ctrl+\\");
  });
});
