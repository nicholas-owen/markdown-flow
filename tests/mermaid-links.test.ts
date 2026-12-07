import { describe, expect, it } from "vitest";
import { addLink, deleteLink, parseStatement } from "../src/editor/mermaidLinks";

const pairs = (line: string) => parseStatement(line)?.edges.map((e) => `${e.from} ${e.link} ${e.to}`);

describe("reading connector lines", () => {
  it("handles labels in the middle and in pipes", () => {
    expect(pairs("  B -- Yes --> C")).toEqual(["B -- Yes --> C"]);
    expect(pairs("B -->|No - not yet| A;")).toEqual(["B -->|No - not yet| A"]);
    expect(pairs("A -. maybe .-> B")).toEqual(["A -. maybe .-> B"]);
    expect(pairs("A ==> B --- C -.-> D")).toEqual(["A ==> B", "B --- C", "C -.-> D"]);
  });
  it("ignores arrows inside shape labels, and hyphens in ids", () => {
    expect(pairs('my-node["a --> b"] --> other')).toEqual(['my-node["a --> b"] --> other']);
    expect(pairs("A[x -- y]")).toBeUndefined();
  });
  it("expands chains and ampersands", () => {
    expect(pairs("A & B --> C")).toEqual(["A --> C", "B --> C"]);
  });
  it("skips styling lines", () => {
    expect(parseStatement("style A fill:#fff,stroke-dasharray:5 5")).toBeNull();
    expect(parseStatement("linkStyle 0 stroke:red")).toBeNull();
  });
});

describe("adding a connector", () => {
  it("goes after the other connectors and above the styling", () => {
    const code = "flowchart LR\n    A --> B\n    style A fill:#fff\n    linkStyle 0 stroke:#000\n";
    expect(addLink(code, "B", "A")).toBe("flowchart LR\n    A --> B\n    B --> A\n    style A fill:#fff\n    linkStyle 0 stroke:#000\n");
  });
});

describe("deleting a connector", () => {
  const code = "flowchart TD\n    A[Draft] --> B{Ready?}\n    B -- Yes --> C[Publish]\n    B -- No --> A\n    linkStyle 0 stroke:#111\n    linkStyle 1,2 stroke:#222";
  it("keeps both shapes and moves the other styles with their connectors", () => {
    expect(deleteLink(code, 1)).toBe(
      "flowchart TD\n    A[Draft] --> B{Ready?}\n    B\n    C[Publish]\n    B -- No --> A\n    linkStyle 0 stroke:#111\n    linkStyle 1 stroke:#222",
    );
  });
  it("splits a chain, keeping shape labels", () => {
    expect(deleteLink("flowchart LR\n    A[One] --> B[Two] --> C[Three]", 0)).toBe("flowchart LR\n    B[Two] --> C[Three]\n    A[One]");
  });
  it("returns null for a number that is not there", () => {
    expect(deleteLink(code, 9)).toBeNull();
  });
});

import { getLinkText, setLinkText, splitLink } from "../src/editor/mermaidLinks";

describe("connector text", () => {
  it("reads either way of writing it", () => {
    expect(splitLink("-- Yes -->")).toEqual({ arrow: "-->", text: "Yes" });
    expect(splitLink('-->|"a (b)"|')).toEqual({ arrow: "-->", text: "a (b)" });
    expect(splitLink("-. maybe .->")).toEqual({ arrow: "-.->", text: "maybe" });
    expect(splitLink("== go ==>")).toEqual({ arrow: "==>", text: "go" });
    expect(splitLink("---")).toEqual({ arrow: "---", text: "" });
  });
  const code = "flowchart LR\n    A[One] --> B\n    B -- No --> A\n    linkStyle 1 stroke:#000";
  it("adds, changes and removes it without renumbering", () => {
    const added = setLinkText(code, 0, "next step")!;
    expect(added).toContain("A[One] -->|next step| B");
    expect(getLinkText(added, 0)).toBe("next step");
    expect(setLinkText(code, 1, "")).toContain("B --> A\n    linkStyle 1 stroke:#000");
  });
  it("quotes punctuation Mermaid would otherwise read", () => {
    const next = setLinkText(code, 0, 'say "hi" | (bye)')!;
    expect(next).toContain('-->|"say #quot;hi#quot; #124; (bye)"|');
    expect(getLinkText(next, 0)).toBe('say "hi" | (bye)');
  });
  it("changes only one connector of a shared line", () => {
    expect(setLinkText("flowchart LR\n    A & B --> C", 1, "x")).toBe("flowchart LR\n    A --> C\n    B -->|x| C");
  });
});
