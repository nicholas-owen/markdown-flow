import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import VisualEditor from "../src/editor/VisualEditor";

/** Run once, while the editor is being built and has already read its starting text. */
const during = vi.hoisted(() => ({ build: null as null | (() => void) }));
vi.mock("../src/editor/markdownStyle", async (original) => {
  const real = await original<typeof import("../src/editor/markdownStyle")>();
  return {
    ...real,
    configureMarkdownStyle: (ctx: Parameters<typeof real.configureMarkdownStyle>[0]) => {
      real.configureMarkdownStyle(ctx);
      const run = during.build;
      during.build = null;
      if (run) queueMicrotask(run);
    },
  };
});

describe("the Visual editor while it is still loading", () => {
  it("shows text that arrives before it is ready, without sending anything back", async () => {
    vi.stubGlobal("CSS", {}); // the test page has no highlight registry
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const onChange = vi.fn();
    const render = (value: string) => flushSync(() => root.render(createElement(VisualEditor, { value, onChange })));

    let arrived = false;
    during.build = () => { arrived = true; render("<!-- mf-note: a note --> New words\n"); };
    render("Old words\n");
    await new Promise((r) => setTimeout(r, 800));

    expect(arrived).toBe(true);
    const page = host.querySelector(".ProseMirror")!;
    expect(page.textContent).toContain("New words");
    expect(page.textContent).not.toContain("Old words");
    expect(page.querySelectorAll(".mf-note")).toHaveLength(1);
    expect(onChange).not.toHaveBeenCalled();

    root.unmount();
    host.remove();
  });
});
