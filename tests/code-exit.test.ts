import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { trailing } from "@milkdown/kit/plugin/trailing";
import { getMarkdown } from "@milkdown/kit/utils";
import { TextSelection } from "@milkdown/kit/prose/state";
import { codeBlockExit } from "../src/editor/codeBlockExit";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";

async function make(md: string) {
  const root = document.createElement("div");
  const editor = await Editor.make()
    .config((ctx) => { ctx.set(rootCtx, root); ctx.set(defaultValueCtx, md); configureMarkdownStyle(ctx); })
    .use(commonmark).use(gfm).use(trailing).use(codeBlockExit)
    .create();
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  const md$ = () => editor.action(getMarkdown());
  /** Put the cursor at the very end of the (last) code block's text. */
  const cursorAtCodeEnd = () => {
    let end = -1;
    view.state.doc.descendants((node, pos) => { if (node.type.name === "code_block") end = pos + node.nodeSize - 1; });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
  };
  const typeTick = () => {
    const pos = view.state.selection.from;
    return view.someProp("handleTextInput", (f) => f(view, pos, pos, "`"));
  };
  return { editor, view, root, md$, cursorAtCodeEnd, typeTick };
}

describe("leaving a code block in the visual editor", () => {
  it("keeps an empty paragraph after a final code block, without changing the Markdown", async () => {
    const src = "# T\n\n```py\nx = 1\n```\n";
    const { root, md$, editor } = await make(src);
    const kids = Array.from(root.querySelector(".ProseMirror")!.children).map((c) => c.tagName);
    expect(kids).toEqual(["H1", "PRE", "P"]);
    expect(md$()).toBe(src);
    await editor.destroy();
  });

  it("ends the block when the third backtick is typed on a line with two", async () => {
    const { view, md$, cursorAtCodeEnd, typeTick, editor } = await make("# T\n\n```py\nx = 1\n```\n");
    cursorAtCodeEnd();
    view.dispatch(view.state.tr.insertText("\n``"));
    expect(typeTick()).toBe(true);
    expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
    view.dispatch(view.state.tr.insertText("after the code"));
    expect(md$()).toBe("# T\n\n```py\nx = 1\n```\n\nafter the code\n");
    await editor.destroy();
  });

  it("works on the first line of an empty block too", async () => {
    const { view, md$, typeTick, editor } = await make("```py\n```\n");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    view.dispatch(view.state.tr.insertText("``"));
    expect(typeTick()).toBe(true);
    view.dispatch(view.state.tr.insertText("text"));
    expect(md$()).toContain("text");
    expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
    await editor.destroy();
  });

  it("ignores single or double backticks and backticks outside a code block", async () => {
    const { view, typeTick, cursorAtCodeEnd, editor } = await make("plain\n\n```py\nx\n```\n");
    cursorAtCodeEnd();
    view.dispatch(view.state.tr.insertText("\n`"));
    expect(typeTick()).toBeFalsy();          // only one backtick on the line so far
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
    expect(typeTick()).toBeFalsy();          // in a paragraph
    await editor.destroy();
  });

  it("leaves the block with Ctrl+Enter", async () => {
    const { view, cursorAtCodeEnd, editor } = await make("```py\nx\n```\n");
    cursorAtCodeEnd();
    const handled = view.someProp("handleKeyDown", (f) => f(view, new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true })));
    expect(handled).toBe(true);
    expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
    await editor.destroy();
  });
});
