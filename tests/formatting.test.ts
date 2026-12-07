import { afterEach, describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { TextSelection } from "@milkdown/kit/prose/state";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";
import { activeFormats, applyFormat, type FormatId } from "../src/editor/formatting";

let editor: Editor | null = null;
afterEach(async () => { await editor?.destroy(); editor = null; });

/** A visual editor holding `md`, with `text` selected (or the cursor at its start, if `collapse`). */
async function open(md: string, text: string, collapse = false): Promise<Editor> {
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.createElement("div"));
      ctx.set(defaultValueCtx, md);
      configureMarkdownStyle(ctx);
    })
    .use(commonmark)
    .use(gfm)
    .create();
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  let from = -1;
  view.state.doc.descendants((node, pos) => {
    if (from < 0 && node.isText && node.text!.includes(text)) from = pos + node.text!.indexOf(text);
  });
  if (from < 0) throw new Error(`"${text}" not found`);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, collapse ? from : from + text.length)));
  return editor;
}

const format = (e: Editor, id: FormatId) => { applyFormat(e, id); return e.action(getMarkdown()); };
const active = (e: Editor) => activeFormats(e.action((ctx) => ctx.get(editorViewCtx)).state);

describe("visual editor formatting", () => {
  it("turns a paragraph into a heading and writes the Markdown for it", async () => {
    const e = await open("Hello world\n", "Hello", true);
    expect(format(e, "h1")).toBe("# Hello world\n");
    expect(active(e).has("h1")).toBe(true);
    expect(format(e, "h2")).toBe("## Hello world\n");
  });

  it("pressing the same heading again turns it back into normal text", async () => {
    const e = await open("# Title\n", "Title", true);
    expect(format(e, "h1")).toBe("Title\n");
    expect(active(e).has("paragraph")).toBe(true);
  });

  it("toggles inline marks on the selection", async () => {
    const e = await open("one two three\n", "two");
    expect(format(e, "bold")).toBe("one **two** three\n");
    expect(active(e).has("bold")).toBe(true);
    expect(format(e, "bold")).toBe("one two three\n");
    expect(format(e, "italic")).toBe("one *two* three\n");
    expect(format(e, "italic")).toBe("one two three\n");
    expect(format(e, "strike")).toBe("one ~~two~~ three\n");
    expect(format(e, "strike")).toBe("one two three\n");
    expect(format(e, "code")).toBe("one `two` three\n");
  });

  it("wraps in a list, switches its kind, and takes it back out", async () => {
    const e = await open("Item\n", "Item", true);
    expect(format(e, "bullet")).toBe("- Item\n");
    expect(active(e).has("bullet")).toBe(true);
    expect(format(e, "ordered")).toBe("1. Item\n");
    expect(active(e).has("ordered")).toBe(true);
    expect(format(e, "ordered")).toBe("Item\n");
  });

  it("wraps in a quote and takes it back out", async () => {
    const e = await open("Said\n", "Said", true);
    expect(format(e, "quote")).toBe("> Said\n");
    expect(active(e).has("quote")).toBe(true);
    expect(format(e, "quote")).toBe("Said\n");
  });

  it("makes a code block and turns it back into text", async () => {
    const e = await open("x = 1\n", "x = 1", true);
    expect(format(e, "codeBlock")).toBe("```\nx = 1\n```\n");
    expect(active(e).has("codeBlock")).toBe(true);
    expect(format(e, "codeBlock")).toBe("x = 1\n");
  });
});
