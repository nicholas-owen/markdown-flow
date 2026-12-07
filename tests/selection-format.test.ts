import { afterEach, describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { TextSelection } from "@milkdown/kit/prose/state";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";
import {
  formatsAt, hasFormattableSelection, insertBlock, onEmptyLine, setLevel, toggleInline, toggleList, toggleQuote,
} from "../src/editor/selectionFormat";

let editor: Editor | null = null;
afterEach(async () => { await editor?.destroy(); editor = null; });

async function open(md: string) {
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.createElement("div"));
      ctx.set(defaultValueCtx, md);
      configureMarkdownStyle(ctx);
    })
    .use(commonmark)
    .use(gfm)
    .create();
  const e = editor;
  const view = e.action((ctx) => ctx.get(editorViewCtx));
  return {
    view,
    markdown: () => e.action(getMarkdown()),
    select(text: string) {
      let from = -1;
      view.state.doc.descendants((node, pos) => {
        if (from < 0 && node.isText && node.text!.includes(text)) from = pos + node.text!.indexOf(text);
      });
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + text.length)));
    },
  };
}

describe("floating toolbar formats", () => {
  it("switches bold, italic, strikethrough and code on and off", async () => {
    const d = await open("one two three\n");
    d.select("two");
    expect(hasFormattableSelection(d.view.state)).toBe(true);
    for (const [mark, written] of [["strong", "**two**"], ["emphasis", "*two*"], ["strike_through", "~~two~~"], ["inlineCode", "`two`"]] as const) {
      toggleInline(d.view, mark);
      expect(d.markdown()).toBe(`one ${written} three\n`);
      expect(formatsAt(d.view.state).marks.has(mark)).toBe(true);
      toggleInline(d.view, mark);
      expect(d.markdown()).toBe("one two three\n");
    }
  });

  it("changes between text and headings", async () => {
    const d = await open("Title\n");
    d.select("Title");
    setLevel(d.view, 2);
    expect(d.markdown()).toBe("## Title\n");
    expect(formatsAt(d.view.state).level).toBe(2);
    setLevel(d.view, 0);
    expect(d.markdown()).toBe("Title\n");
  });

  it("makes a list, changes its kind and takes it out again", async () => {
    const d = await open("Item\n");
    d.select("Item");
    toggleList(d.view, "bullet_list");
    expect(d.markdown()).toBe("- Item\n");
    toggleList(d.view, "ordered_list");
    expect(d.markdown()).toBe("1. Item\n");
    toggleList(d.view, "bullet_list");
    expect(d.markdown()).toBe("- Item\n");
    toggleList(d.view, "bullet_list");
    expect(d.markdown()).toBe("Item\n");
  });

  it("turns a heading into a list item", async () => {
    const d = await open("# Item\n");
    d.select("Item");
    toggleList(d.view, "bullet_list");
    expect(d.markdown()).toBe("- Item\n");
  });

  it("quotes and unquotes", async () => {
    const d = await open("Said\n");
    d.select("Said");
    toggleQuote(d.view);
    expect(d.markdown()).toBe("> Said\n");
    toggleQuote(d.view);
    expect(d.markdown()).toBe("Said\n");
  });

  it("offers nothing for a bare cursor or text inside a code block", async () => {
    const d = await open("```\ncode\n```\n");
    expect(hasFormattableSelection(d.view.state)).toBe(false);
    d.select("code");
    expect(hasFormattableSelection(d.view.state)).toBe(false);
  });
});

describe("inserting on an empty line", () => {
  /** A document with "Above" and then an empty line holding the cursor. */
  async function emptyLine() {
    const d = await open("Above\n");
    const end = d.view.state.doc.content.size;
    const tr = d.view.state.tr.insert(end, d.view.state.schema.nodes.paragraph.create());
    d.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)));
    expect(onEmptyLine(d.view.state)).toBe(true);
    return d;
  }

  it("inserts a three-column table and puts the cursor in its first cell", async () => {
    const d = await emptyLine();
    insertBlock(d.view, "table");
    const lines = d.markdown().trim().split("\n");
    expect(lines[0]).toBe("Above");
    const rows = lines.filter((l) => l.startsWith("|"));
    expect(rows).toHaveLength(4); // heading, the dashes, two rows
    expect(rows[0].split("|")).toHaveLength(5);
    expect(formatsAt(d.view.state).inTable).toBe(true);
    d.view.dispatch(d.view.state.tr.insertText("Name"));
    expect(d.markdown()).toContain("| Name |");
  });

  it("inserts a divider and leaves a line to type on", async () => {
    const d = await emptyLine();
    insertBlock(d.view, "divider");
    d.view.dispatch(d.view.state.tr.insertText("Below"));
    expect(d.markdown()).toMatch(/^Above\n\n(---|\*\*\*|___)\n\nBelow\n$/);
  });

  it("takes the place of an empty line in the middle, adding no stray markup", async () => {
    const d = await open("Above\n\nBelow\n");
    const at = d.view.state.doc.child(0).nodeSize;
    const tr = d.view.state.tr.insert(at, d.view.state.schema.nodes.paragraph.create());
    d.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)));
    insertBlock(d.view, "divider");
    expect(d.markdown()).toMatch(/^Above\n\n(---|\*\*\*|___)\n\nBelow\n$/);
  });

  it("starts a code block", async () => {
    const d = await emptyLine();
    insertBlock(d.view, "code");
    d.view.dispatch(d.view.state.tr.insertText("x = 1"));
    expect(d.markdown()).toBe("Above\n\n```\nx = 1\n```\n");
  });
});

describe("inserting from a right-click", () => {
  it("goes after the block clicked in, without splitting it", async () => {
    const d = await open("One two\n\nThree\n");
    insertBlock(d.view, "diagram", 3);
    expect(d.markdown()).toBe("One two\n\n```mermaid\nflowchart TD\n    A[Start] --> B[Next step]\n```\n\nThree\n");
  });

  it("leaves a line to type on after something added at the very end", async () => {
    const d = await open("Only\n");
    insertBlock(d.view, "divider", 2);
    d.view.dispatch(d.view.state.tr.insertText("After"));
    expect(d.markdown()).toMatch(/^Only\n\n(---|\*\*\*|___)\n\nAfter\n$/);
  });
});
