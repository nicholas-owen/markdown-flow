import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";
import { noteLines, noteView } from "../src/editor/noteView";
import { markdownToHtml } from "../src/export/markdownToHtml";

async function open(md: string) {
  const editor = await Editor.make()
    .config((ctx) => { ctx.set(rootCtx, document.createElement("div")); ctx.set(defaultValueCtx, md); configureMarkdownStyle(ctx); })
    .use(commonmark).use(gfm).use(noteLines).use(noteView).create();
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  const result = {
    text: view.state.doc.textContent,
    notes: view.dom.querySelectorAll(".mf-note").length,
    bold: view.dom.querySelectorAll("strong").length,
    out: editor.action(getMarkdown()),
  };
  await editor.destroy();
  return result;
}

describe("text after a comment on the same line", () => {
  it("is ordinary text in Visual, and the file is unchanged", async () => {
    for (const md of [
      "<!-- mf-note: looks off --> Not sure what we are doing.\n",
      "<!-- mf-note: a --> Some **bold** and a [link](x.md).\n",
      "- <!-- mf-note: a --> in a list\n",
      "> <!-- mf-note: a --> quoted\n",
      "Before.\n\n<!-- mf-note: a --> After. <!-- mf-note: b -->\n",
    ]) {
      const r = await open(md);
      expect(r.out, md).toBe(md);
      expect(r.notes, md).toBeGreaterThan(0);
      expect(r.text, md).not.toContain("<!--");
    }
    expect((await open("<!-- mf-note: a --> Some **bold**.\n")).bold).toBe(1);
  });

  it("shows two comments together as two notes", async () => {
    const r = await open("<!-- mf-note: a --> <!-- mf-note: b -->\n");
    expect(r.notes).toBe(2);
    expect(r.out).toBe("<!-- mf-note: a --> <!-- mf-note: b -->\n");
  });

  it("is kept in exports, without the note", async () => {
    const html = await markdownToHtml("<!-- mf-note: secret --> Not sure what we are doing.\n");
    expect(html).toContain("Not sure what we are doing.</p>");
    expect(html).not.toContain("secret");
  });

  it("works the same after an ordinary comment, which stays as written", async () => {
    const r = await open("<!-- prettier-ignore --> Not sure what we are doing.\n");
    expect(r.notes).toBe(0);
    expect(r.text).toContain("Not sure what we are doing.");
    expect(r.out).toBe("<!-- prettier-ignore --> Not sure what we are doing.\n");
  });

  it("leaves other HTML as it was", async () => {
    const r = await open("<!-- mf-note: a --><br>\n");
    expect(r.notes).toBe(0);
    expect(r.out).toBe("<!-- mf-note: a --><br>\n");
  });
});
