import { act, createElement, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { undo as undoSource } from "@codemirror/commands";
import { EditorView as SourceView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SourceEditor from "../src/editor/SourceEditor";
import VisualEditor from "../src/editor/VisualEditor";
import { openSpellingMenu, setSpellingBackend, setSpellingChoice, type SpellingBackend } from "../src/spelling/spelling";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal("CSS", {}); // the test page has no highlight registry

const backend: SpellingBackend = {
  check: async (_l, words) => words.filter((w) => ["teh", "wrod"].includes(w)),
  suggest: async (_l, w) => (w === "teh" ? ["the", "tech"] : []),
  words: async () => [], add: async (w) => [w], remove: async () => [],
};
type EditorProps = { value: string; onChange: (v: string) => void };
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
const onChange = vi.fn();
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const show = async (editor: ComponentType<EditorProps>, value: string) => {
  await act(async () => { root.render(createElement(editor, { value, onChange })); });
  await wait(700);
};
const marks = () => [...host.querySelectorAll(".misspelt")].map((e) => e.textContent);
const menu = () => document.querySelector(".im");
const items = () => [...document.querySelectorAll<HTMLElement>(".im-spell [role=menuitem]")];
const press = (key: string) => act(async () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });

beforeEach(() => {
  onChange.mockClear();
  setSpellingBackend(backend);
  setSpellingChoice("en-GB");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  setSpellingBackend(null);
});

describe("spelling in the Source editor", () => {
  const view = () => SourceView.findFromDOM(host.querySelector<HTMLElement>(".cm-editor")!)!;

  it("underlines misspelt words, and corrects one from the keyboard as one step to undo", async () => {
    await show(SourceEditor, "Fix teh `wrod` here");
    expect(marks()).toEqual(["teh"]);
    view().dispatch({ selection: { anchor: 5 } });
    const none = vi.fn();
    view().coordsAtPos = () => ({ left: 10, right: 10, top: 10, bottom: 20 });
    await act(async () => { openSpellingMenu(host.querySelector<HTMLElement>(".cm-host"), none); });
    await wait(50);
    expect(none).not.toHaveBeenCalled();
    expect(items().map((b) => b.textContent)).toEqual(["the", "tech", "Add to dictionary", "Ignore"]);
    expect(document.activeElement).toBe(items()[0]);
    await press("ArrowDown");
    expect(document.activeElement).toBe(items()[1]);
    await press("ArrowUp");
    // Left goes back to the Spelling row, and Right into the corrections again.
    await press("ArrowLeft");
    expect(items()).toEqual([]);
    expect(document.activeElement?.textContent).toContain("Spelling");
    await press("ArrowRight");
    expect(document.activeElement).toBe(items()[0]);
    await act(async () => { items()[0].click(); });
    expect(view().state.doc.toString()).toBe("Fix the `wrod` here");
    expect(menu()).toBeNull();
    expect(marks()).toEqual([]);
    undoSource(view());
    expect(view().state.doc.toString()).toBe("Fix teh `wrod` here");
  });

  it("says so when the word at the cursor is right", async () => {
    await show(SourceEditor, "Fix teh word");
    view().dispatch({ selection: { anchor: 1 } });
    view().coordsAtPos = () => ({ left: 10, right: 10, top: 10, bottom: 20 });
    const none = vi.fn();
    await act(async () => { openSpellingMenu(host.querySelector<HTMLElement>(".cm-host"), none); });
    await wait(20);
    expect(none).toHaveBeenCalledTimes(1);
    expect(menu()).toBeNull();
  });

  it("offers corrections on the first right-click, though other text was selected before it", async () => {
    await show(SourceEditor, "Fix teh word");
    view().focus();
    const rightClick = async (clears: boolean) => {
      view().dispatch({ selection: { anchor: 8, head: 12 } });
      const word = host.querySelector(".misspelt")!;
      const text = host.querySelector(".cm-line")!.lastChild!;
      getSelection()!.setBaseAndExtent(text, 1, text, 5);
      view().posAtCoords = (() => 5) as never;
      word.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 2 }));
      // Windows and Linux drop the selection here, before the editor hears of it.
      if (clears) getSelection()!.removeAllRanges();
      const click = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
      await act(async () => { word.dispatchEvent(click); });
      return click.defaultPrevented;
    };
    // Text that stays selected keeps the system's menu, with Copy.
    expect(await rightClick(false)).toBe(false);
    expect(menu()).toBeNull();
    expect(await rightClick(true)).toBe(true);
    expect(menu()!.querySelector("[role=menuitem]")!.textContent).toContain("Spelling");
  });

  it("waits for a word to be finished before underlining it", async () => {
    await show(SourceEditor, "");
    view().focus();
    view().dispatch({ changes: { from: 0, insert: "teh" }, selection: { anchor: 3 } });
    await wait(80);
    expect(marks()).toEqual([]);
    view().dispatch({ changes: { from: 3, insert: " " }, selection: { anchor: 4 } });
    await wait(80);
    expect(marks()).toEqual(["teh"]);
  });
});

describe("spelling in the Visual editor", () => {
  const page = () => host.querySelector<HTMLElement>(".ProseMirror")!;

  it("underlines words in place of the web view, without touching the note", async () => {
    await show(VisualEditor, "Fix teh `wrod` and **wrod** in [[wrod]]\n\n```\nteh\n```\n");
    expect(marks()).toEqual(["teh", "wrod"]);
    expect(page().getAttribute("spellcheck")).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => { setSpellingChoice("system"); });
    expect(marks()).toEqual([]);
    expect(page().getAttribute("spellcheck")).toBe("true");
  });

  it("underlines the last word of text that comes from the Source pane", async () => {
    await show(VisualEditor, "Fix\n");
    await show(VisualEditor, "Fix teh\n");
    expect(marks()).toEqual(["teh"]);
  });

  it("offers corrections on a right-click, ahead of the things to insert, and keeps bold", async () => {
    await show(VisualEditor, "Fix **teh** word\n");
    const word = host.querySelector(".misspelt")!;
    // The test page does no layout, so say which text is under the pointer.
    const text = word.firstChild!;
    (document as unknown as Record<string, unknown>).caretPositionFromPoint = () => ({ offsetNode: text, offset: 1 });
    document.elementFromPoint = () => word;
    const rect = { x: 0, y: 0, left: 0, top: 0, right: 500, bottom: 500, width: 500, height: 500, toJSON: () => ({}) } as DOMRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(rect);
    const click = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 });
    await act(async () => { word.dispatchEvent(click); });
    await wait(50);
    expect(click.defaultPrevented).toBe(true);
    // The corrections wait in a submenu, which is the first thing in the menu.
    expect(items()).toEqual([]);
    const first = menu()!.querySelector<HTMLElement>("[role=menuitem]")!;
    expect(first.textContent).toBe("Spelling");
    await act(async () => { first.click(); });
    expect(first.getAttribute("aria-expanded")).toBe("true");
    expect(items().map((b) => b.textContent)).toEqual(["the", "tech", "Add to dictionary", "Ignore"]);
    expect(menu()!.querySelector("[aria-label='Insert table']")).not.toBeNull();
    await act(async () => { items()[0].click(); });
    await wait(300);
    expect(onChange).toHaveBeenLastCalledWith("Fix **the** word\n");
    vi.restoreAllMocks();
  });

  it("leaves the system's own menu to Shift+right-click", async () => {
    await show(VisualEditor, "Fix teh word\n");
    const click = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, shiftKey: true });
    await act(async () => { host.querySelector(".misspelt")!.dispatchEvent(click); });
    expect(click.defaultPrevented).toBe(false);
    expect(menu()).toBeNull();
  });
});
