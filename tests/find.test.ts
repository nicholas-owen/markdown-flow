import { afterEach, describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { $prose, getMarkdown } from "@milkdown/kit/utils";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { matchesIn } from "../src/find/find";
import { sourceFindField, sourceFindTarget } from "../src/find/sourceFind";
import { visualFindPlugin, visualFindTarget } from "../src/find/visualFind";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";
import { editorShortcuts } from "../src/commands/editorShortcuts";
import { isReloadKey, matches } from "../src/commands/keys";

const key = (k: string, extra: Partial<Parameters<typeof matches>[0]> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...extra });

describe("matching text", () => {
  it("ignores case unless asked, and treats symbols literally", () => {
    expect(matchesIn("Cat cat", "cat", false)).toHaveLength(2);
    expect(matchesIn("Cat cat", "cat", true)).toEqual([{ from: 4, to: 7 }]);
    expect(matchesIn("a.b axb", "a.b", false)).toEqual([{ from: 0, to: 3 }]);
    expect(matchesIn("anything", "", false)).toEqual([]);
  });
});

describe("find in Source", () => {
  let view: EditorView;
  const open = (doc: string) => {
    view = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions: [sourceFindField] }) });
    return sourceFindTarget(view);
  };
  afterEach(() => view.destroy());

  it("steps through matches and wraps round", () => {
    const t = open("one two one two one");
    expect(t.search("one", false)).toEqual({ count: 3, at: 1 });
    expect(t.step(1).at).toBe(2);
    expect(t.step(-1).at).toBe(1);
    expect(t.step(-1).at).toBe(3);
  });

  it("replaces one at a time, even when the new text contains the old", () => {
    const t = open("a a");
    t.search("a", false);
    expect(t.replace("aa")).toEqual({ count: 3, at: 3 });
    expect(view.state.doc.toString()).toBe("aa a");
  });

  it("replaces all", () => {
    const t = open("x y x");
    t.search("x", false);
    expect(t.replaceAll("z").count).toBe(0);
    expect(view.state.doc.toString()).toBe("z y z");
  });
});

describe("find in Visual", () => {
  let editor: Editor;
  async function open(md: string) {
    editor = await Editor.make()
      .config((ctx) => { ctx.set(rootCtx, document.createElement("div")); ctx.set(defaultValueCtx, md); configureMarkdownStyle(ctx); })
      .use(commonmark).use(gfm).use($prose(visualFindPlugin))
      .create();
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    return { t: visualFindTarget(() => view, () => null), markdown: () => editor.action(getMarkdown()) };
  }
  afterEach(async () => { await editor.destroy(); });

  it("finds across formatting, and in headings and lists", async () => {
    const { t } = await open("# Flow\n\nmark**down** flow\n\n- flow\n");
    expect(t.search("flow", false).count).toBe(3);
    expect(t.search("markdown", false).count).toBe(1);
  });

  it("replaces one and then all, keeping the Markdown", async () => {
    const { t, markdown } = await open("cat and **cat** and cat\n");
    t.search("cat", false);
    expect(t.replace("dog")).toEqual({ count: 2, at: 1 });
    t.replaceAll("dog");
    expect(markdown()).toBe("dog and **dog** and dog\n");
  });
});

describe("shortcut fixes", () => {
  it("knows the reload keys", () => {
    expect(isReloadKey(key("F5"), false)).toBe(true);
    expect(isReloadKey(key("r", { ctrlKey: true }), false)).toBe(true);
    expect(isReloadKey(key("R", { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(isReloadKey(key("r", { metaKey: true }), true)).toBe(true);
    expect(isReloadKey(key("r"), false)).toBe(false);
  });

  it("matches Cmd+Option+F on macOS, where Option changes the character", () => {
    expect(matches(key("ƒ", { code: "KeyF", metaKey: true, altKey: true }), "Mod+Alt+F", true)).toBe(true);
  });

  it("lists editor shortcuts once each, without the hidden one", () => {
    for (const mac of [true, false]) {
      const ids = editorShortcuts(mac).map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(editorShortcuts(mac).some((s) => s.keys.includes("Shift+B") && s.keys.includes("Alt"))).toBe(false);
    }
  });
});
