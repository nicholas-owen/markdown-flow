import { describe, expect, it, vi } from "vitest";
import { buildHtmlDocument, EXPORT_CSP_SELF_CONTAINED, markdownToHtml } from "../src/export/markdownToHtml";
import { classifyImage, resolveBeside } from "../src/workspace/images";
import { inertMarkup } from "../src/export/inertMarkup";

describe("where a picture comes from", () => {
  const note = "C:\\notes\\day\\a.md";

  it("web pictures are web pictures, with their host", () => {
    expect(classifyImage("https://tracker.example/p.gif?u=1", note)).toEqual({ kind: "web", url: "https://tracker.example/p.gif?u=1", host: "tracker.example" });
  });

  it("pictures beside the note are read from disk", () => {
    expect(classifyImage("img/cat.png", note)).toEqual({ kind: "local", path: "C:\\notes\\day\\img\\cat.png" });
    expect(classifyImage("../pic%20one.png", note)).toEqual({ kind: "local", path: "C:\\notes\\pic one.png" });
    expect(classifyImage("file:///C:/pics/a.png", note)).toEqual({ kind: "local", path: "C:\\pics\\a.png" });
  });

  it("network shares, other schemes and unsaved notes are not shown", () => {
    expect(classifyImage("\\\\server\\share\\a.png", note).kind).toBe("none");
    expect(classifyImage("//server/share/a.png", note).kind).toBe("none");
    expect(classifyImage("file://server/share/a.png", note).kind).toBe("none");
    expect(classifyImage("javascript:alert(1)", note).kind).toBe("none");
    expect(classifyImage("img/cat.png", null).kind).toBe("none");
    expect(classifyImage("img/cat.png", "github://o/r@main/a.md").kind).toBe("none");
  });

  it("does not climb above the drive", () => {
    expect(resolveBeside("C:\\a.md", "../../x.png")).toBeNull();
    expect(resolveBeside("/home/u/a.md", "./x.png")).toBe("/home/u/x.png");
  });

  it("pictures written into the note show as they are", () => {
    expect(classifyImage("data:image/png;base64,AAAA", note)).toEqual({ kind: "inline", src: "data:image/png;base64,AAAA" });
    expect(classifyImage("data:text/html,<b>x</b>", note).kind).toBe("none");
  });
});

describe("pictures in exported pages", () => {
  it("embeds what the loader gives, and links the rest", async () => {
    const load = vi.fn(async (src: string) => (src.endsWith("ok.png") ? "data:image/png;base64,AAAA" : null));
    const html = await markdownToHtml("![ok](https://a.example/ok.png) ![Tracker](https://t.example/p.gif) ![local](x.png)", { embedImages: load });
    expect(html).toContain('<img src="data:image/png;base64,AAAA" alt="ok">');
    expect(html).toContain('<a href="https://t.example/p.gif" class="img-omitted">[Tracker]</a>');
    expect(html).toContain('<span class="img-omitted">[local]</span>');
    expect(html).not.toMatch(/<img[^>]+src="https?:/);
  });

  it("never writes anything but a data:image URL into a picture", async () => {
    const html = await markdownToHtml("![x](https://a.example/a.png)", { embedImages: async () => "javascript:alert(1)" });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<img");
  });

  it("a failed load becomes a link, not an error", async () => {
    const html = await markdownToHtml("![x](https://a.example/a.png)", { embedImages: async () => { throw new Error("offline"); } });
    expect(html).toContain('class="img-omitted"');
  });

  it("a self-contained page may load nothing from the web", async () => {
    const page = await buildHtmlDocument("T", "![x](https://a.example/a.png)", { embedImages: async () => null });
    expect(page).toContain(`content="${EXPORT_CSP_SELF_CONTAINED}"`);
    expect(EXPORT_CSP_SELF_CONTAINED).toContain("img-src data:;");
    expect(EXPORT_CSP_SELF_CONTAINED).not.toMatch(/https?:/);
  });
});

describe("parsing diagram SVG", () => {
  it("does not fetch pictures or run handlers", () => {
    const errors = vi.fn();
    (window as unknown as { __hit: () => void }).__hit = errors;
    const t = inertMarkup('<svg><image href="https://t.example/x.png"/></svg><img src="x" onerror="window.__hit()">');
    expect(t.content.querySelector("svg")).not.toBeNull();
    // Nothing in a template's content belongs to a document with a window.
    expect(t.content.ownerDocument.defaultView).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });
});
