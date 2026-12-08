import { afterEach, describe, expect, it } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { insertMarkdown } from "../src/editor/sourceInsert";
import { DIAGRAM_TYPES } from "../src/editor/diagramTypes";

let view: EditorView;
afterEach(() => view.destroy());

/** An editor holding `doc`; "^" marks where the right-click lands. */
function open(doc: string) {
  const pos = doc.indexOf("^");
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc: doc.replace("^", ""), extensions: [markdown({ base: markdownLanguage })] }),
  });
  return pos;
}
const text = () => view.state.doc.toString();
const selected = () => view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);

describe("inserting Markdown in Source", () => {
  it("writes a table into an empty document, ready to name the first column", () => {
    insertMarkdown(view ?? (open("^"), view), "table", 0);
    expect(text().startsWith("| Column 1 | Column 2 | Column 3 |\n| -------- |")).toBe(true);
    expect(selected()).toBe("Column 1");
  });

  it("goes after the paragraph clicked in, with a blank line either side", () => {
    const pos = open("One ^two\nstill one\n\nThree\n");
    insertMarkdown(view, "divider", pos);
    expect(text()).toBe("One two\nstill one\n\n---\n\nThree\n");
  });

  it("does not split a code block", () => {
    const pos = open("```js\na^\nb\n```\n");
    insertMarkdown(view, "diagram", pos);
    expect(text()).toBe("```js\na\nb\n```\n\n```mermaid\nflowchart TD\n    A[Start] --> B[Next step]\n```\n");
    expect(selected()).toBe("Start");
  });

  it("writes the chosen kind of diagram and selects where to start", () => {
    const pos = open("^");
    insertMarkdown(view, "diagram", pos, DIAGRAM_TYPES.find((t) => t.id === "sequence")!);
    expect(text()).toBe("```mermaid\nsequenceDiagram\n    Alice->>Bob: Hello\n    Bob-->>Alice: Hi there\n```\n");
    expect(selected()).toBe("Alice");
  });

  it("uses the empty line clicked on", () => {
    const pos = open("Above\n\n^\n\nBelow\n");
    insertMarkdown(view, "code", pos);
    expect(text()).toBe("Above\n\n```\n\n```\n\nBelow\n");
  });
});
