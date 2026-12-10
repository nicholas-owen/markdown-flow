import { describe, expect, it } from "vitest";
import { withInit, stripIconTokens, diagramThemeVariables } from "../src/export/renderDiagram";
import { DIAGRAM_LAYOUTS, getDiagramLayout } from "../src/editor/diagramLayout";

describe("diagram init directive", () => {
  it("goes first when there is no front matter", () => {
    expect(withInit("graph TD\nA-->B", "{}")).toBe("%%{init: {}}%%\ngraph TD\nA-->B");
  });
  it("goes after front matter, which must stay first", () => {
    const out = withInit("---\nconfig:\n  layout: elk\n---\ngraph TD\nA-->B", "{}");
    expect(out.startsWith("---\nconfig:")).toBe(true);
    expect(out).toContain("---\n%%{init: {}}%%\ngraph TD");
  });
});

describe("diagram layout setting", () => {
  it("offers dagre and ELK, defaulting to dagre", () => {
    expect(DIAGRAM_LAYOUTS.map((l) => l.id)).toEqual(["dagre", "elk"]);
    expect(getDiagramLayout()).toBe("dagre");
  });
  it("has light and dark colours, and still strips icon tokens", () => {
    expect(diagramThemeVariables(true).darkMode).toBe(true);
    expect(diagramThemeVariables(false).primaryColor).toBeTruthy();
    expect(stripIconTokens("F[fa:fa-car Car]")).toBe("F[Car]");
  });
  it("gives quadrant points a real colour, which Mermaid cannot work out from the theme", () => {
    for (const dark of [false, true]) expect(diagramThemeVariables(dark).quadrantPointFill).toMatch(/^#[0-9a-f]{6}$/);
  });
});
