// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { keyContext, pendingDiagramText, shortcutAllowed } from "../src/commands/keyContext";

const page = (html: string) => { document.body.innerHTML = html; };
const at = (sel: string) => document.querySelector(sel);
afterEach(() => page(""));

describe("where the keyboard is", () => {
  it("tells editors from text boxes, including boxes inside the editor", () => {
    page('<div class="ProseMirror" contenteditable="true"><p id="p">x</p><input class="diagram-label-input"></div><div class="cm-content" contenteditable="true" id="cm"></div><input id="search">');
    expect(keyContext(at("#p"))).toBe("editor");
    expect(keyContext(at("#cm"))).toBe("editor");
    expect(keyContext(at("#search"))).toBe("field");
    expect(keyContext(at(".diagram-label-input"))).toBe("field");
    expect(pendingDiagramText(at(".diagram-label-input"))).not.toBeNull();
    expect(pendingDiagramText(at("#search"))).toBeNull();
  });
  it("notices an open dialog or palette wherever focus is", () => {
    page('<div class="scrim"><div class="sdlg"><button id="b"></button></div></div>');
    expect(keyContext(at("#b"))).toBe("dialog");
    expect(keyContext(document.body)).toBe("dialog");
    page('<div class="scrim"><div class="palette"><input id="q"></div></div>');
    expect(keyContext(at("#q"))).toBe("palette");
  });
});

describe("which shortcuts work there", () => {
  it("none behind a dialog, only palette switching in the palette", () => {
    expect(shortcutAllowed("file.close", "dialog")).toBe(false);
    expect(shortcutAllowed("file.close", "palette")).toBe(false);
    expect(shortcutAllowed("ui.commands", "palette")).toBe(true);
  });
  it("file commands but not layout changes in a text box", () => {
    expect(shortcutAllowed("file.save", "field")).toBe(true);
    expect(shortcutAllowed("file.close", "field")).toBe(true);
    expect(shortcutAllowed("view.sidebar", "field")).toBe(false);
    expect(shortcutAllowed("view.source", "field")).toBe(false);
  });
  it("everything in the editors", () => {
    expect(shortcutAllowed("view.sidebar", "editor")).toBe(true);
  });
});
