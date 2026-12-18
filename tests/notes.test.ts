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
import { noteTint } from "../src/editor/sourceNotes";
import { countWords } from "../src/focus/helpers";
import { markdownToHtml } from "../src/export/markdownToHtml";

describe("what a note is", () => {
  it("is a comment marked as the app's own, and any other comment is ordinary HTML", () => {
    expect(isNote("<!-- mf-note: a -->")).toBe(true);
    expect(isNote("<!--mf-note:a-->")).toBe(true);
    expect(isNote("<!-- mf-note: -->")).toBe(true);
    for (const html of ["<!-- a -->", "<!-- prettier-ignore -->", "<!-- TOC -->", "<!-- note: a -->", "<!-- mf-notes: a -->", "<!-- a mf-note: b -->"]) {
      expect(isNote(html), html).toBe(false);
      expect(noteText(html), html).toBe("");
    }
    expect(noteText("<!-- mf-note:\n  two\n  lines\n-->")).toBe("two\n  lines");
  });

  it("is one whole comment", () => {
    expect(isNote("<!-- mf-note: a -->")).toBe(true);
    expect(isNote("<!-- mf-note:\nlines\n-->")).toBe(true);
    expect(isNote("<br />")).toBe(false);
    expect(isNote("<!-- mf-note: a --><br><!-- mf-note: b -->")).toBe(false);
    expect(noteText("<!-- mf-note:  check this  -->")).toBe("check this");
  });

  it("cannot be ended early by its own text, and stays on one line where it must", () => {
    expect(noteHtml("a --> b", { alone: true, inTable: false })).toBe("<!-- mf-note: a -- > b -->");
    expect(noteHtml("one\ntwo", { alone: true, inTable: false })).toBe("<!-- mf-note: one\ntwo -->");
    expect(noteHtml("one\n- two", { alone: false, inTable: false })).toBe("<!-- mf-note: one - two -->");
    expect(noteHtml("a | b", { alone: false, inTable: true })).toBe("<!-- mf-note: a / b -->");
  });

  it("is not counted as words, except where it is part of code", () => {
    expect(countWords("Two words <!-- mf-note: not these three -->")).toBe(2);
    expect(countWords("a\n\n<!-- mf-note: b\n\nc -->\n\nd")).toBe(2);
    expect(stripNotes("```html\n<!-- mf-note: kept -->\n```\nand `<!-- mf-note: this -->` <!-- mf-note: gone -->")).toBe("```html\n<!-- mf-note: kept -->\n```\nand `<!-- mf-note: this -->`  ");
  });

  it("lists only the app's notes, not other comments", () => {
    const md = "<!-- TOC -->\n\nText <!-- prettier-ignore --> <!-- mf-note: mine -->\n\n<!--\nLicence\n-->\n";
    expect(listNotes(md)).toEqual([{ line: 2, text: "mine", nth: 0 }]);
  });

  it("leaves other comments out of the word count too, since nothing shows them", () => {
    expect(countWords("Two words <!-- not these three -->")).toBe(2);
  });

  it("is left out of exports", async () => {
    const html = await markdownToHtml("Text <!-- mf-note: secret -->\n\n<!-- mf-note: also secret -->\n");
    expect(html).not.toContain("secret");
  });
});

describe("listing notes", () => {
  it("gives each one its line and text, leaving code alone", () => {
    const md = "# T <!-- mf-note: a -->\n\n```html\n<!-- mf-note: code -->\n```\n<!-- mf-note: two\nlines --> and <!-- mf-note: a -->\n";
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
    expect(add("Hel^lo there\n")).toBe("Hello <!-- mf-note: ^ --> there\n");
    expect(add("^")).toBe("<!-- mf-note: ^ -->");
  });

  it("stays outside code and front matter", () => {
    expect(add("```js\na^\n```\n")).toBe("```js\na\n```\n\n<!-- mf-note: ^ -->\n");
    expect(add("---\nti^tle: x\n---\n\nBody\n")).toBe("---\ntitle: x\n---\n\n<!-- mf-note: ^ -->\n\nBody\n");
  });
});

describe("notes in Source", () => {
  it("tints the app's notes, and not other comments", () => {
    const doc = "<!-- TOC -->\n\nText <!-- mf-note: mine --> and <!-- other -->\n\n<!-- mf-note: alone -->\n";
    const view = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), noteTint] }) });
    const tinted = [...view.dom.querySelectorAll(".cm-note")].map((e) => e.textContent);
    view.destroy();
    expect(tinted).toEqual(["<!-- mf-note: mine -->", "<!-- mf-note: alone -->"]);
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

  it("shows other comments as written, not as notes, and leaves them as they were", async () => {
    const md = "Some text. <!-- prettier-ignore -->\n\n<!-- TOC -->\n";
    const view = await open(md);
    expect(view.dom.querySelectorAll(".mf-note")).toHaveLength(0);
    expect(view.dom.textContent).toContain("<!-- TOC -->");
    expect(out()).toBe(md);
  });

  it("shows a comment as a mark and leaves the file as it was", async () => {
    const md = "Some text. <!-- mf-note: check -->\n\n<!-- mf-note: alone -->\n";
    const view = await open(md);
    expect(view.dom.querySelectorAll(".mf-note")).toHaveLength(2);
    expect(view.dom.textContent).not.toContain("check");
    expect(out()).toBe(md);
  });

  it("adds a note after the word and writes what was typed", async () => {
    const view = await open("Hello there\n");
    insertNote(view, 3);
    type("why hello?");
    expect(out()).toBe("Hello <!-- mf-note: why hello? --> there\n");
  });

  it("drops a note given no text", async () => {
    const view = await open("Hello there\n");
    insertNote(view, 3);
    type("  ");
    expect(out()).toBe("Hello there\n");
  });

  it("opens from its bubble even while the bubble is outlined", async () => {
    const view = await open("Text <!-- mf-note: a -->");
    const mark = view.dom.querySelector<HTMLElement>(".mf-note")!;
    mark.classList.add("flash");
    mark.click();
    expect(document.querySelector<HTMLTextAreaElement>(".note-pop textarea")?.value).toBe("a");
  });

  it("can be shown without taking the keyboard, and typing elsewhere puts it away", async () => {
    const view = await open("Text <!-- mf-note:  -->");
    const before = document.activeElement;
    showNote(view, view.dom.querySelector(".mf-note")!, { focus: false });
    expect(document.querySelector(".note-pop")).not.toBeNull();
    expect(document.activeElement).toBe(before);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    expect(document.querySelector(".note-pop")).toBeNull();
    expect(out()).toContain("<!-- mf-note:  -->"); // only looked at, so even an empty note stays
  });

  it("deletes a note with its space, or its whole line", async () => {
    let view = await open("Text <!-- mf-note: a -->\n");
    deleteNote(view, notePos(view));
    expect(out()).toBe("Text\n");
    await editor.destroy();
    view = await open("One\n\n<!-- mf-note: b -->\n\nTwo\n");
    deleteNote(view, notePos(view));
    expect(out()).toBe("One\n\nTwo\n");
  });
});
