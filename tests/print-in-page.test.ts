import { afterEach, describe, expect, it, vi } from "vitest";
import { printInPage, shadowCss } from "../src/export/exportDoc";
import { buildHtmlDocument } from "../src/export/markdownToHtml";

afterEach(() => {
  document.getElementById("mf-print")?.remove();
  document.getElementById("mf-print-page")?.remove();
  vi.restoreAllMocks();
});

describe("printing on macOS", () => {
  it("moves the page's html and body rules to the shadow root's host", () => {
    const css = ":root { color-scheme: light; }\nbody { margin: 40px auto; }\n@media print { body { margin: 0; } pre, body.x { a: b } }\n.hljs-title { color: red; }";
    const out = shadowCss(css);
    expect(out).toContain(":host { color-scheme: light; }");
    expect(out).toContain(":host { margin: 40px auto; }");
    expect(out).toContain("@media print { :host { margin: 0; } pre, :host.x { a: b } }");
    expect(out).toContain(".hljs-title { color: red; }");
  });

  it("prints a hidden copy of the exported page from the app's own page", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const html = await buildHtmlDocument("Notes", "# Notes\n\nHello **there**.", { footer: { fileName: "notes.md", date: new Date(2026, 11, 15) } });
    await printInPage(html);

    expect(print).toHaveBeenCalledTimes(1);
    const host = document.getElementById("mf-print")!;
    expect(host.parentElement).toBe(document.body);
    const root = host.shadowRoot!;
    expect(root.querySelector("h1")?.textContent).toBe("Notes");
    expect(root.querySelector("strong")?.textContent).toBe("there");
    expect(root.querySelector(".export-footer")?.textContent).toContain("notes.md");
    expect(root.querySelector("style")?.textContent).toContain(":host {");
    // Hidden on screen; alone, on margin-free sheets, in print.
    const page = document.getElementById("mf-print-page")!.textContent!;
    expect(page).toContain("#mf-print { display: none; }");
    expect(page).toContain("body > :not(#mf-print) { display: none !important; }");
    expect(page).toContain("@page { margin: 0; }");
  });

  it("keeps one copy, replaced by the next export", async () => {
    vi.spyOn(window, "print").mockImplementation(() => undefined);
    await printInPage(await buildHtmlDocument("A", "first"));
    await printInPage(await buildHtmlDocument("B", "second"));
    expect(document.querySelectorAll("#mf-print")).toHaveLength(1);
    expect(document.querySelectorAll("#mf-print-page")).toHaveLength(1);
    expect(document.getElementById("mf-print")!.shadowRoot!.textContent).toContain("second");
  });

  it("runs nothing from the page while copying it", async () => {
    vi.spyOn(window, "print").mockImplementation(() => undefined);
    const ran = vi.fn();
    (window as unknown as { __ran: () => void }).__ran = ran;
    await printInPage(`<!doctype html><html><head><style>p{}</style></head><body><p>x</p><script>window.__ran()</script></body></html>`);
    expect(ran).not.toHaveBeenCalled();
    expect(document.getElementById("mf-print")!.shadowRoot!.querySelector("script")).toBeNull();
  });
});
