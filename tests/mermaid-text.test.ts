import { describe, expect, it } from "vitest";
import { getShapeText, setShapeText } from "../src/editor/mermaidText";

const code = 'flowchart LR\n    A([Start]) --> B[Draft note]\n    B --> C{Ready?}\n    D[(Archive)] --- E[["a (b)"]]\n    F>Flag] --> G((Round))\n    my-node[x] --> H\n    style B fill:#fff';

describe("reading a shape's text", () => {
  it("works for each kind of shape", () => {
    expect(["A", "B", "C", "D", "E", "F", "G"].map((id) => getShapeText(code, id))).toEqual(["Start", "Draft note", "Ready?", "Archive", "a (b)", "Flag", "Round"]);
  });
  it("uses the id when there is none, and does not match inside another id", () => {
    expect(getShapeText(code, "H")).toBe("H");
    expect(getShapeText(code, "node")).toBe("node");
    expect(getShapeText(code, "my-node")).toBe("x");
  });
});

describe("changing it", () => {
  it("keeps the shape's brackets", () => {
    expect(setShapeText(code, "A", "Begin")).toContain("A([Begin]) --> B[Draft note]");
    expect(setShapeText(code, "D", "Store")).toContain("D[(Store)] ---");
    expect(setShapeText(code, "C", "Done?")).toContain("C{Done?}");
  });
  it("quotes punctuation", () => {
    const next = setShapeText(code, "B", 'Say "hi" (twice)');
    expect(next).toContain('B["Say #quot;hi#quot; (twice)"]');
    expect(getShapeText(next, "B")).toBe('Say "hi" (twice)');
  });
  it("defines a bare shape above the styling", () => {
    expect(setShapeText(code, "H", "Help")).toContain("    H[Help]\n    style B fill:#fff");
  });
  it("leaves connector labels that look like shapes alone", () => {
    expect(setShapeText("flowchart LR\n    A -->|B[x]| B[y]", "B", "z")).toBe("flowchart LR\n    A -->|B[x]| B[z]");
  });
});

import { getShape, setShape } from "../src/editor/mermaidText";

describe("changing the shape", () => {
  it("knows what a node is now", () => {
    expect(["A", "B", "C", "D", "E", "F", "G", "H"].map((id) => getShape(code, id))).toEqual(["stadium", "rect", "diamond", "database", "subroutine", "flag", "circle", "rect"]);
  });
  it("swaps the brackets and keeps the text", () => {
    expect(setShape(code, "B", "diamond")).toContain("A([Start]) --> B{Draft note}");
    expect(setShape(code, "E", "circle")).toContain('E(("a (b)"))');
    expect(setShape(code, "A", "rect")).toContain("A[Start] --> B");
  });
  it("gives a bare node brackets", () => {
    expect(setShape(code, "H", "hexagon")).toContain("H{{H}}");
    expect(setShape(code, "H", "rect")).toBe(code);
  });
});
