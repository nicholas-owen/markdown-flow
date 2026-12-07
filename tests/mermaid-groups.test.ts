import { describe, expect, it } from "vitest";
import { createGroup, getGroupTitle, removeGroup, setGroupTitle } from "../src/editor/mermaidGroups";

const code = "flowchart LR\n    A[Draft] --> B\n    B --> C\n    style A fill:#fff\n    linkStyle 1 stroke:#000";

describe("making a box", () => {
  it("writes it after the connectors and above the styling", () => {
    const { code: next, id } = createGroup(code, ["B", "C"], "Review");
    expect(id).toBe("group1");
    expect(next).toBe("flowchart LR\n    A[Draft] --> B\n    B --> C\n    subgraph group1 [Review]\n        B\n        C\n    end\n    style A fill:#fff\n    linkStyle 1 stroke:#000");
  });
  it("picks a free id and quotes punctuation", () => {
    const first = createGroup(code, ["A"], "x").code;
    const second = createGroup(first, ["B"], "Check (twice)");
    expect(second.id).toBe("group2");
    expect(getGroupTitle(second.code, "group2")).toBe("Check (twice)");
  });
});

describe("changing a box's title", () => {
  const boxed = createGroup(code, ["B"], "Old").code;
  it("renames or blanks it", () => {
    expect(setGroupTitle(boxed, "group1", "New name")).toContain("subgraph group1 [New name]");
    const blank = setGroupTitle(boxed, "group1", "");
    expect(blank).toContain('subgraph group1 [" "]');
    expect(getGroupTitle(blank, "group1")).toBe("");
  });
});

describe("removing a box", () => {
  it("undoes creating one", () => {
    const { code: boxed, id } = createGroup(code, ["B", "C"], "Review");
    expect(removeGroup(boxed, id)).toBe(code);
  });
  it("keeps shapes and connectors written inside, and drops its style and direction", () => {
    const inside = "flowchart LR\n    subgraph one [One]\n        direction TB\n        A[Draft] --> B\n        C[Alone]\n    end\n    style one fill:#eee";
    expect(removeGroup(inside, "one")).toBe("flowchart LR\n    A[Draft] --> B\n    C[Alone]");
  });
  it("keeps a nested box", () => {
    const nested = "flowchart LR\n    subgraph outer\n        subgraph inner\n            A\n        end\n    end";
    expect(removeGroup(nested, "outer")).toBe("flowchart LR\n    subgraph inner\n        A\n    end");
  });
  it("refuses when a connector goes to the box itself", () => {
    expect(removeGroup("flowchart LR\n    subgraph one\n        A\n    end\n    B --> one", "one")).toBeNull();
  });
});

describe("removing a box that once had a connector", () => {
  it("leaves no shape named after the box", () => {
    const left = "flowchart LR\n    subgraph writing [Writing]\n        A\n    end\n    B\n    writing";
    expect(removeGroup(left, "writing")).toBe("flowchart LR\n    A\n    B");
  });
});
