import { describe, expect, it } from "vitest";
import { getNodeStyle, isFlowLike, isFlowchart, isSwimlane, nodeIdFromElementId, setNodeStyle, textColorFor } from "../src/editor/mermaidStyle";
import { getShapeText, setShape, setShapeText } from "../src/editor/mermaidText";
import { getGroupTitle, setGroupTitle } from "../src/editor/mermaidGroups";
import { addLink, deleteLink, getLinkText, setLinkText } from "../src/editor/mermaidLinks";

const chart = "graph TD\n    A[Start] --> B{Choice}\n    B --> C";

const lanes = "swimlane-beta LR\n    subgraph Customer\n        A[Order]\n    end\n    subgraph Shop\n        B[Pack]\n    end\n    A --> B";

describe("swimlanes are edited like flowcharts", () => {
  it("knows a swimlane, after front matter and directives too", () => {
    expect(isSwimlane(lanes)).toBe(true);
    expect(isSwimlane("swimlane LR\n A")).toBe(true);
    expect(isSwimlane("---\ntitle: x\n---\n%%{init: {}}%%\nswimlane-beta TB\n A")).toBe(true);
    expect(isSwimlane(chart)).toBe(false);
    expect(isFlowLike(lanes)).toBe(true);
    expect(isFlowLike(chart)).toBe(true);
    expect(isFlowLike("stateDiagram-v2\n [*] --> A")).toBe(false);
    // Still not a flowchart: the places that need a real flowchart keep working as before.
    expect(isFlowchart(lanes)).toBe(false);
  });

  it("changes shape text, lane titles, connector text and shapes in swimlane source", () => {
    expect(getShapeText(lanes, "A")).toBe("Order");
    expect(setShapeText(lanes, "A", "Place order")).toContain("A[Place order]");
    expect(getGroupTitle(lanes, "Customer")).toBe("Customer");
    expect(setGroupTitle(lanes, "Customer", "Buyer")).toContain("subgraph Customer [Buyer]");
    expect(getLinkText(lanes, 0)).toBe("");
    expect(setLinkText(lanes, 0, "sends")).toContain("A -->|sends| B");
    expect(setShape(lanes, "B", "round")).toContain("B(Pack)");
  });

  it("adds, removes and colours connectors and shapes in swimlane source", () => {
    expect(addLink(lanes, "B", "A")).toContain("B --> A");
    expect(deleteLink(lanes, 0)).not.toContain("A --> B");
    expect(setNodeStyle(lanes, "A", { fill: "#ffe3e3" })).toContain("style A fill:#ffe3e3");
    expect(setLinkStyle(lanes, 0, { stroke: "#e03131" })).toContain("linkStyle 0 stroke:#e03131");
  });
});

describe("which diagrams can be coloured", () => {
  it("accepts flowcharts, even after front matter, directives and comments", () => {
    expect(isFlowchart(chart)).toBe(true);
    expect(isFlowchart("---\ntitle: x\n---\n%% note\n%%{init: {}}%%\nflowchart LR\n A")).toBe(true);
  });
  it("rejects other diagrams", () => {
    expect(isFlowchart("sequenceDiagram\n A->>B: hi")).toBe(false);
    expect(isFlowchart("")).toBe(false);
  });
  it("finds the node id in the SVG element id", () => {
    expect(nodeIdFromElementId("flowchart-A-0")).toBe("A");
    expect(nodeIdFromElementId("mf-mmd-3-flowchart-my-node-12")).toBe("my-node");
    expect(nodeIdFromElementId("something-else")).toBeNull();
  });
});

describe("editing a node's colours", () => {
  it("adds a style line with readable text colour", () => {
    expect(setNodeStyle(chart, "A", { fill: "#d0ebff" })).toBe(`${chart}\n    style A fill:#d0ebff,color:#1a1b25`);
  });
  it("updates an existing line and keeps other properties", () => {
    const code = `${chart}\n  style A stroke-width:3px,stroke:#000000;`;
    expect(setNodeStyle(code, "A", { stroke: "#e03131" })).toBe(`${chart}\n  style A stroke-width:3px,stroke:#e03131`);
  });
  it("removes the line once nothing is left", () => {
    const code = setNodeStyle(chart, "B", { fill: "#fff3bf", stroke: "#f08c00" });
    expect(setNodeStyle(code, "B", { fill: null, stroke: null })).toBe(chart);
  });
  it("does not touch another node whose id starts the same", () => {
    const code = `${chart}\n    style AB fill:#000000`;
    expect(getNodeStyle(code, "A")).toEqual({});
    expect(setNodeStyle(code, "A", { stroke: "#1971c2" })).toContain("style AB fill:#000000");
  });
  it("picks white text on a dark fill", () => {
    expect(textColorFor("#1a1b25")).toBe("#ffffff");
    expect(textColorFor("#ffe8cc")).toBe("#1a1b25");
  });
});

import { subgraphIdFromElementId, subgraphIds } from "../src/editor/mermaidStyle";

const grouped = 'graph TD\n    subgraph one\n    A\n    end\n    subgraph two [Second group]\n    B\n    end\n    subgraph "Quoted title"\n    C\n    end\n    subgraph My Title\n    D\n    end';

describe("group boxes", () => {
  it("only takes ids written in the source", () => {
    expect(subgraphIds(grouped)).toEqual(["one", "two"]);
    expect(subgraphIdFromElementId("mf-mmd-4-two", grouped)).toBe("two");
    expect(subgraphIdFromElementId("mf-mmd-4-subGraph2", grouped)).toBeNull();
  });
});

describe("border style", () => {
  it("adds and removes thickness and dashes, keeping colours", () => {
    const start = setNodeStyle(chart, "A", { stroke: "#1971c2" });
    const both = setNodeStyle(start, "A", { "stroke-width": "3px", "stroke-dasharray": "5 5" });
    expect(both).toContain("style A stroke:#1971c2,stroke-width:3px,stroke-dasharray:5 5");
    expect(setNodeStyle(both, "A", { "stroke-width": null, "stroke-dasharray": null })).toBe(start);
  });
  it("keeps an escaped comma inside a value", () => {
    const code = `${chart}\n    style A stroke-dasharray:5\\,5`;
    expect(setNodeStyle(code, "A", { stroke: "#000000" })).toContain("stroke-dasharray:5\\,5,stroke:#000000");
  });
});

import { getLinkStyle, setLinkStyle } from "../src/editor/mermaidStyle";

const linked = "flowchart LR\n    A --> B\n    B --> C\n    C --> D";

describe("connector styles", () => {
  it("adds a linkStyle line for one connector", () => {
    expect(setLinkStyle(linked, 1, { stroke: "#e03131" })).toBe(`${linked}\n    linkStyle 1 stroke:#e03131`);
    expect(getLinkStyle(`${linked}\n    linkStyle 1 stroke:#e03131`, 1)).toEqual({ stroke: "#e03131" });
  });
  it("splits a shared line, leaving the others as they were", () => {
    const code = `${linked}\n    linkStyle 0,1,2 stroke:#000000,stroke-width:2px;`;
    expect(setLinkStyle(code, 1, { stroke: "#1971c2" })).toBe(
      `${linked}\n    linkStyle 0,2 stroke:#000000,stroke-width:2px\n    linkStyle 1 stroke:#1971c2,stroke-width:2px`,
    );
  });
  it("removes the line when nothing is left, and leaves 'default' alone", () => {
    const code = `${linked}\n    linkStyle default stroke:#999999\n    linkStyle 2 stroke-width:3px`;
    expect(setLinkStyle(code, 2, { "stroke-width": null })).toBe(`${linked}\n    linkStyle default stroke:#999999`);
  });
  it("keeps a curve setting", () => {
    const code = `${linked}\n    linkStyle 0 interpolate basis stroke:#000000`;
    expect(setLinkStyle(code, 0, { stroke: "#2f9e44" })).toContain("linkStyle 0 interpolate basis stroke:#2f9e44");
  });
});
