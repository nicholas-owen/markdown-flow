import { afterEach, describe, expect, it } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import type { EditorView as ProseView } from "@milkdown/kit/prose/view";
import { getMarkdown } from "@milkdown/kit/utils";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";
import { isNote, listNotes, noteHtml, noteText, stripNotes } from "../src/editor/notes";
import { shortcutAllowed } from "../src/commands/keyContext";
import { deleteNote, insertNote, noteView, showNote } from "../src/editor/noteView";
import { insertMarkdown } from "../src/editor/sourceInsert";
import { countWords } from "../src/focus/helpers";
import { markdownToHtml } from "../src/export/markdownToHtml";

describe("what a note is", () => {
  it("is one whole comment", () => {
    expect(isNote("<!-- a -->")).toBe(true);
    expect(isNote("<!--\nlines\n-->")).toBe(true);
    expect(isNote("<br />")).toBe(false);
    expect(isNote("<!-- a --><br><!-- b -->")).toBe(false);
    expect(noteText("<!--  check this  -->")).toBe("check this");
  });

  it("cannot be ended early by its own text, and stays on one line where it must", () => {
    expect(noteHtml("a --> b", { alone: true, inTable: false })).toBe("<!-- a -- > b -->");
    expect(noteHtml("one\ntwo", { alone: true, inTable: false })).toBe("<!-- one\ntwo -->");
    expect(noteHtml("one\n- two", { alone: false, inTable: false })).toBe("<!-- one - two -->");
    expect(noteHtml("a | b", { alone: false, inTable: true })).toBe("<!-- a / b -->");
  });

  it("is not counted as words, except where it is part of code", () => {
    expect(countWords("Two words <!-- not these three -->")).toBe(2);
    expect(countWords("a\n\n<!-- b\n\nc -->\n\nd")).toBe(2);
    expect(stripNotes("```html\n<!-- kept -->\n```\nand `<!-- this -->` <!-- gone -->")).toBe("```html\n<!-- kept -->\n```\nand `<!-- this -->`  ");
  });

  it("is left out of exports", async () => {
    const html = await markdownToHtml("Text <!-- secret -->\n\n<!-- also secret -->\n");
    expect(html).not.toContain("secret");
  });
});

describe("listing notes", () => {
  it("gives each one its line and text, leaving code alone", () => {
    const md = "# T <!-- a -->\n\n```html\n<!-- code -->\n```\n<!-- two\nlines --> and <!-- a -->\n";
    expect(listNotes(md)).toEqual([
      { line: 0, text: "a", nth: 0 },
      { line: 5, text: "two\nlines", nth: 0 },
      { line: 6, text: "a", nth: 1 },
    ]);
    expect(listNotes("none")).toEqual([]);
  });

  it("does not add one while typing in a box", () => {
    expect(shortcutAllowed("edit.note", "editor")).toBe(true);
    expect(shortcutAllowed("edit.note", "field")).toBe(false);
    expect(shortcutAllowed("edit.note", "dialog")).toBe(false);
  });
});

describe("adding a note in Source", () => {
  let view: EditorView;
  afterEach(() => view.destroy());
  const add = (doc: string) => {
    const pos = doc.indexOf("^");
    view = new EditorView({ parent: document.body, state: EditorState.create({ doc: doc.replace("^", ""), extensions: [markdown({ base: markdownLanguage })] }) });
    insertMarkdown(view, "note", pos);
    const at = view.state.selection.main.head;
    return view.state.sliceDoc(0, at) + "^" + view.state.sliceDoc(at);
  };

  it("goes after the word clicked, with the cursor inside", () => {
    expect(add("Hel^lo there\n")).toBe("Hello <!-- ^ --> there\n");
    expect(add("^")).toBe("<!-- ^ -->");
  });

  it("stays outside code and front matter", () => {
    expect(add("```js\na^\n```\n")).toBe("```js\na\n```\n\n<!-- ^ -->\n");
    expect(add("---\nti^tle: x\n---\n\nBody\n")).toBe("---\ntitle: x\n---\n\n<!-- ^ -->\n\nBody\n");
  });
});

describe("notes in Visual", () => {
  let editor: Editor;
  afterEach(async () => {
    document.querySelector(".note-pop")?.remove();
    await editor.destroy();
  });
  const open = async (md: string) => {
    const root = document.body.appendChild(document.createElement("div"));
    editor = await Editor.make()
      .config((ctx) => { ctx.set(rootCtx, root); ctx.set(defaultValueCtx, md); configureMarkdownStyle(ctx); })
      .use(commonmark).use(gfm).use(noteView).create();
    return editor.action((ctx) => ctx.get(editorViewCtx));
  };
  const out = () => editor.action(getMarkdown());
  const notePos = (view: ProseView) => {
    let found = -1;
    view.state.doc.descendants((n, pos) => { if (n.type.name === "html") found = pos; });
    return found;
  };
  const type = (text: string) => {
    document.querySelector<HTMLTextAreaElement>(".note-pop textarea")!.value = text;
    [...document.querySelectorAll<HTMLButtonElement>(".note-pop button")].find((b) => b.textContent === "Done")!.click();
  };

  it("shows a comment as a mark and leaves the file as it was", async () => {
    const md = "Some text. <!-- check -->\n\n<!-- alone -->\n";
    const view = await open(md);
    expect(view.dom.querySelectorAll(".mf-note")).toHaveLength(2);
    expect(view.dom.textContent).not.toContain("check");
    expect(out()).toBe(md);
  });

  it("adds a note after the word and writes what was typed", async () => {
    const view = await open("Hello there\n");
    insertNote(view, 3);
    type("why hello?");
    expect(out()).toBe("Hello <!-- why hello? --> there\n");
  });

  it("drops a note given no text", async () => {
    const view = await open("Hello there\n");
    insertNote(view, 3);
    type("  ");
    expect(out()).toBe("Hello there\n");
  });

  it("opens from its bubble even while the bubble is outlined", async () => {
    const view = await open("Text <!-- a -->");
    const mark = view.dom.querySelector<HTMLElement>(".mf-note")!;
    mark.classList.add("flash");
    mark.click();
    expect(document.querySelector<HTMLTextAreaElement>(".note-pop textarea")?.value).toBe("a");
  });

  it("can be shown without taking the keyboard, and typing elsewhere puts it away", async () => {
    const view = await open("Text <!--  -->");
    const before = document.activeElement;
    showNote(view, view.dom.querySelector(".mf-note")!, { focus: false });
    expect(document.querySelector(".note-pop")).not.toBeNull();
    expect(document.activeElement).toBe(before);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    expect(document.querySelector(".note-pop")).toBeNull();
    expect(out()).toContain("<!--  -->"); // only looked at, so even an empty note stays
  });

  it("deletes a note with its space, or its whole line", async () => {
    let view = await open("Text <!-- a -->\n");
    deleteNote(view, notePos(view));
    expect(out()).toBe("Text\n");
    await editor.destroy();
    view = await open("One\n\n<!-- b -->\n\nTwo\n");
    deleteNote(view, notePos(view));
    expect(out()).toBe("One\n\nTwo\n");
  });
});
