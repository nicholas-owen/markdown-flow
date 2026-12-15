import { describe, expect, it } from "vitest";
import { boxName, c4Relations, colourType, getC4BoxStyle, getC4LinkStyle, labelInside, setC4BoxStyle, setC4LinkStyle } from "../src/editor/mermaidColour";
import { setNodeStyle } from "../src/editor/mermaidStyle";
import { fillEntityRows, themedC4Relations, visibleSankeyLinks } from "../src/export/renderDiagram";
import { DIAGRAM_TYPES } from "../src/editor/diagramTypes";

const C4 = `C4Context
    Person(user, "User")
    System(app, "App")
    Rel(user, app, "Uses")`;

describe("which diagrams can be coloured", () => {
  it("knows each starter", () => {
    const known = DIAGRAM_TYPES.filter((d) => colourType(d.code)).map((d) => d.id);
    expect(known.sort()).toEqual(["block", "c4", "class", "er", "requirement", "state", "swimlane", "usecase"]);
  });

  it("looks past front matter and comments", () => {
    expect(colourType("---\ntitle: x\n---\n%% note\nstateDiagram-v2\n [*] --> A")).toBe("state");
    expect(colourType("flowchart TD\n A")).toBeNull();
  });

  it("reads a box name from its drawing", () => {
    expect(boxName("state", "mf-mmd-3-state-Draft-1")).toBe("Draft");
    expect(boxName("state", "mf-mmd-3-state-root_start-0")).toBeNull();
    expect(boxName("state", "mf-mmd-3-state-Idle----note-5")).toBeNull();
    expect(boxName("class", "mf-mmd-3-classId-Dog-6")).toBe("Dog");
    expect(boxName("er", "mf-mmd-3-entity-ORDER-LINE-1")).toBe("ORDER-LINE");
    expect(boxName("usecase", "mf-mmd-3-usecase-SignIn")).toBe("SignIn");
    expect(boxName("block", "mf-mmd-3-a")).toBe("a");
    expect(boxName("er", "mf-mmd-3-entity-Big Thing-1")).toBeNull();
  });
});

describe("keeping coloured boxes readable", () => {
  it("leaves the text colour alone where the name sits outside the shape", () => {
    const code = "usecase-beta\n    actor User\n    User --> SignIn";
    expect(labelInside(code, "User")).toBe(false);
    expect(labelInside(code, "SignIn")).toBe(true);
    expect(setNodeStyle(code, "User", { fill: "#1864ab" }, false)).toContain("style User fill:#1864ab");
    expect(setNodeStyle(code, "User", { fill: "#1864ab" }, false)).not.toContain("color:");
  });

  it("carries an entity's fill into the rows Mermaid leaves out", () => {
    const row = (kind: string) => `<g class="row-rect-${kind}"><path d="M0"></path></g>`;
    const svg = `<svg><g class="node"><g class="outer-path" style="fill:#1864ab"><path fill="#1864ab"></path></g>${row("odd")}${row("even")}</g></svg>`;
    const out = fillEntityRows(svg);
    expect(out.match(/fill:#1864ab !important/g)).toHaveLength(1);
    const plain = svg.replace(' style="fill:#1864ab"', "");
    expect(fillEntityRows(plain)).toBe(plain);
  });
});

describe("readable on the dark theme", () => {
  it("gives C4 connectors the theme's colours, keeping colours of their own", () => {
    const svg = '<svg><line stroke="#444444"></line><path stroke="#444444"></path><text fill="#444444">Uses</text>'
      + '<line stroke="#d9480f"></line><text fill="#d9480f">Own</text></svg>';
    const dark = themedC4Relations(svg, true);
    expect(dark).not.toContain("#444444");
    expect(dark.match(/stroke="#9aa0bf"/g)).toHaveLength(2);
    expect(dark).toContain('<text fill="#e8e9f2">Uses</text>');
    expect(dark.match(/#d9480f/g)).toHaveLength(2);
    expect(themedC4Relations(svg, false)).toContain('<text fill="#1a1b25">Uses</text>');
    const plain = "<svg><line stroke=\"#d9480f\"></line></svg>";
    expect(themedC4Relations(plain, true)).toBe(plain);
  });

  it("stops sankey flows blending into a dark background", () => {
    const svg = '<svg><style>#d .link{fill:none;stroke-opacity:0.5;mix-blend-mode:multiply;}</style><g class="link" style="mix-blend-mode: multiply;"></g></svg>';
    const out = visibleSankeyLinks(svg);
    expect(out).not.toContain("multiply");
    expect(out.match(/mix-blend-mode: normal/g)).toHaveLength(2);
  });
});

describe("C4 colours", () => {
  it("adds, changes and removes a box's statement", () => {
    const filled = setC4BoxStyle(C4, "app", { fill: "#1864ab" });
    expect(filled).toBe(`${C4}\n    UpdateElementStyle(app, $bgColor="#1864ab", $fontColor="#ffffff")`);
    const outlined = setC4BoxStyle(filled, "app", { stroke: "#e03131" });
    expect(getC4BoxStyle(outlined, "app")).toEqual({ fill: "#1864ab", stroke: "#e03131" });
    expect(outlined.match(/UpdateElementStyle/g)).toHaveLength(1);
    expect(setC4BoxStyle(setC4BoxStyle(outlined, "app", { fill: null }), "app", { stroke: null })).toBe(C4);
    expect(getC4BoxStyle(outlined, "user")).toEqual({});
  });

  it("colours a connector's line and text, keeping what else was set", () => {
    const code = `${C4}\n    UpdateRelStyle(user, app, $offsetY="-10")`;
    const next = setC4LinkStyle(code, "user", "app", { stroke: "#2f9e44" });
    expect(next).toContain('UpdateRelStyle(user, app, $offsetY="-10", $lineColor="#2f9e44", $textColor="#2f9e44")');
    expect(getC4LinkStyle(next, "user", "app")).toEqual({ stroke: "#2f9e44" });
    expect(setC4LinkStyle(next, "user", "app", { stroke: null })).toBe(code);
  });

  it("lists connectors as Mermaid draws them", () => {
    const code = `C4Dynamic\n  Rel(a, b, "one, two")\n  BiRel(b, c, "x")\n  Rel(a, b, "again")\n  RelIndex(4, c, a, "y")\n  Rel_Back(c, b, "z")`;
    expect(c4Relations(code)).toEqual([{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }, { from: "c", to: "b" }]);
  });
});
