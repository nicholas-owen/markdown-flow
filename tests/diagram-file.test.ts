import { describe, expect, it } from "vitest";
import { standaloneSvg, svgFileName } from "../src/export/diagramFile";

const DRAWN = '<svg id="a" xmlns="http://www.w3.org/2000/svg" width="100%" style="max-width: 120.4px;" viewBox="-4 0 120.4 80"><g><text>Hi &amp; bye</text></g></svg>';

describe("a diagram saved on its own", () => {
  it("has its real size, white paper behind it and an XML declaration", () => {
    const file = standaloneSvg(DRAWN);
    expect(file.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg')).toBe(true);
    expect(file).toContain('width="121"');
    expect(file).toContain('height="80"');
    expect(file).not.toContain("max-width");
    expect(file).toMatch(/<rect x="-4" y="0" width="120.4" height="80" style="fill:#ffffff !important/);
    expect(file).toContain("Hi &amp; bye");
  });

  it("refuses to save nothing", () => {
    expect(() => standaloneSvg("<p>no drawing</p>")).toThrow();
  });

  it("is named after the diagram's title", () => {
    expect(svgFileName("flowchart TD\n A-->B")).toBe("diagram.svg");
    expect(svgFileName('C4Context\n    title System context\n    Person(a, "A")')).toBe("System context.svg");
    expect(svgFileName('---\ntitle: "Q1/Q2: plan?"\n---\ngantt')).toBe("Q1 Q2 plan.svg");
  });
});
