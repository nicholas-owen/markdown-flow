import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { toggleMark } from "../src/editor/sourceFormat";

/** Runs a mark on text where [ and ] show the selection; returns the text the same way. */
function press(mark: "**" | "*" | "`", marked: string): string {
  const from = marked.indexOf("[");
  const to = marked.indexOf("]") - 1;
  const doc = marked.replace("[", "").replace("]", "");
  let state = EditorState.create({ doc, selection: EditorSelection.range(from, to) });
  toggleMark(mark)({ state, dispatch: (tr) => { state = tr.state; } });
  const { from: a, to: b } = state.selection.main;
  const t = state.doc.toString();
  return `${t.slice(0, a)}[${t.slice(a, b)}]${t.slice(b)}`;
}

describe("formatting keys in the Source pane", () => {
  it("wraps the selection, and unwraps it on a second press", () => {
    expect(press("**", "a [word] here")).toBe("a **[word]** here");
    expect(press("**", "a **[word]** here")).toBe("a [word] here");
    expect(press("`", "run [npm test] now")).toBe("run `[npm test]` now");
  });
  it("removes marks that were selected with the text", () => {
    expect(press("**", "a [**word**] here")).toBe("a [word] here");
  });
  it("tells italic from bold", () => {
    expect(press("*", "**[word]**")).toBe("***[word]***");
    expect(press("*", "***[word]***")).toBe("**[word]**");
    expect(press("**", "***[word]***")).toBe("*[word]*");
  });
  it("keeps spaces outside the marks", () => {
    expect(press("**", "a[ word ]here")).toBe("a **[word]** here");
  });
  it("puts the cursor between a new pair when nothing is selected", () => {
    expect(press("**", "type [] here")).toBe("type **[]** here");
    expect(press("**", "type **[]** here")).toBe("type [] here");
  });
  it("marks each line's text, leaving list and heading markers outside", () => {
    expect(press("**", "[- one\n- two]")).toContain("- **one**\n- **two**");
  });
});
