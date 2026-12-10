import { describe, expect, it } from "vitest";
import { boxFields, requirementLinkCount, setBoxField } from "../src/editor/mermaidBoxText";

const values = (code: string, id: string) => Object.fromEntries(boxFields(code, id).map((f) => [f.key, f.value]));

describe("block text", () => {
  const block = 'block-beta\n  columns 3\n  a["Input"] b c\n  block:grp\n    d\n  end\n  a --> b';

  it("reads a block's text, or its name when it has none", () => {
    expect(values(block, "a")).toEqual({ text: "Input" });
    expect(values(block, "b")).toEqual({ text: "b" });
  });

  it("changes text in place, always quoted", () => {
    expect(setBoxField(block, "a", "text", "Start")).toContain('a["Start"] b c');
    expect(setBoxField(block, "a", "text", 'Say "hi"')).toContain('a["Say #quot;hi#quot;"]');
  });

  it("gives a block without text brackets where it is first named, adding no line", () => {
    const next = setBoxField(block, "b", "text", "Process")!;
    expect(next).toContain('a["Input"] b["Process"] c');
    expect(next.split("\n")).toHaveLength(block.split("\n").length);
    expect(setBoxField(block, "grp", "text", "Group")).toContain('block:grp["Group"]');
  });

  it("offers nothing for connectors", () => {
    expect(boxFields(block, "link:0")).toEqual([]);
    expect(setBoxField(block, "link:0", "text", "x")).toBeNull();
  });
});

describe("C4 text", () => {
  const c4 = [
    "C4Context",
    '  Person(user, "User", "A customer")',
    '  Container(api, "API", "Rust", $tags="v1")',
    '  System_Boundary(b1, "Inside") {',
    '    System(app, "App")',
    "  }",
    '  Rel(user, app, "Uses")',
    '  Rel(app, api, "Old")',
    '  Rel(app, api, "Calls")',
  ].join("\n");

  it("knows which argument is which for each kind of box", () => {
    expect(values(c4, "user")).toEqual({ label: "User", descr: "A customer" });
    expect(values(c4, "api")).toEqual({ label: "API", techn: "Rust", descr: "" });
    expect(values(c4, "app")).toEqual({ label: "App", descr: "" });
    expect(boxFields(c4, "b1")).toEqual([]); // a boundary
  });

  it("fills in missing arguments and keeps settings such as $tags", () => {
    expect(setBoxField(c4, "api", "descr", "Serves data")).toContain('  Container(api, "API", "Rust", "Serves data", $tags="v1")');
    expect(setBoxField(c4, "app", "descr", 'Says "hi"')).toContain('    System(app, "App", "Says \'hi\'")');
    expect(setBoxField(c4, "user", "descr", "")).toContain('  Person(user, "User")');
    expect(setBoxField(c4, "api", "techn", "")).toContain('  Container(api, "API", $tags="v1")');
  });

  it("changes the connector Mermaid shows: the last between the same two boxes", () => {
    expect(values(c4, "link:1")).toEqual({ label: "Calls", techn: "" });
    const next = setBoxField(c4, "link:1", "techn", "HTTPS")!;
    expect(next).toContain('  Rel(app, api, "Old")\n  Rel(app, api, "Calls", "HTTPS")');
    expect(setBoxField(c4, "link:0", "label", "Buys from")).toContain('  Rel(user, app, "Buys from")');
    expect(setBoxField(c4, "link:5", "label", "x")).toBeNull();
  });
});

describe("requirement text", () => {
  const req = [
    "requirementDiagram",
    "  requirement Example {",
    "    id: 1",
    '    text: "It saves the file"',
    "    risk: Medium",
    "  }",
    "  element App {",
    "    type: program",
    "  }",
    "  App - satisfies -> Example",
    "  Example <- traces - App",
  ].join("\n");

  it("reads a requirement's fields, with choices in lower case", () => {
    expect(values(req, "Example")).toEqual({ kind: "requirement", id: "1", text: "It saves the file", risk: "medium", verifymethod: "" });
    expect(values(req, "App")).toEqual({ type: "program", docref: "" });
  });

  it("changes, adds and removes field lines", () => {
    expect(setBoxField(req, "Example", "text", "Saves: all files")).toContain('    text: "Saves: all files"');
    expect(setBoxField(req, "Example", "text", "Saves files")).toContain("    text: Saves files");
    expect(setBoxField(req, "Example", "verifymethod", "test")).toContain("    risk: Medium\n    verifymethod: test\n  }");
    expect(setBoxField(req, "Example", "risk", "")).not.toContain("risk");
    expect(setBoxField(req, "App", "docref", "app.md")).toContain("    type: program\n    docref: app.md\n  }");
  });

  it("changes a requirement's kind, and refuses fields it does not have", () => {
    expect(setBoxField(req, "Example", "kind", "designConstraint")).toContain("  designConstraint Example {");
    expect(setBoxField(req, "Example", "kind", "nonsense")).toBeNull();
    expect(setBoxField(req, "App", "risk", "high")).toBeNull();
  });

  it("changes a relationship's kind, written either way round", () => {
    expect(requirementLinkCount(req)).toBe(2);
    expect(values(req, "link:1")).toEqual({ relation: "traces" });
    expect(setBoxField(req, "link:0", "relation", "verifies")).toContain("  App - verifies -> Example");
    expect(setBoxField(req, "link:1", "relation", "refines")).toContain("  Example <- refines - App");
    expect(setBoxField(req, "link:1", "relation", "likes")).toBeNull();
  });
});

describe("other diagrams", () => {
  it("offers no fields", () => {
    expect(boxFields("graph TD\n  A --> B", "A")).toEqual([]);
    expect(setBoxField("graph TD\n  A --> B", "A", "text", "x")).toBeNull();
  });
});

describe("use case labels", () => {
  const uc = 'usecase-beta\n    actor User\n    User --> SignIn(Sign in)\n    User --> "Pay bills"';

  it("reads a label, a quoted name, or the name itself", () => {
    expect(values(uc, "SignIn")).toEqual({ text: "Sign in" });
    expect(values(uc, "Pay_bills")).toEqual({ text: "Pay bills" });
    expect(values(uc, "User")).toEqual({ text: "User" });
  });

  it("adds a label where the name is first written, keeping the name", () => {
    expect(setBoxField(uc, "User", "text", "Customer")).toContain("    actor User(Customer)\n    User --> SignIn");
    expect(setBoxField(uc, "User", "text", "Customer: VIP")).toContain("    actor User(Customer: VIP)");
    expect(setBoxField(uc, "User", "text", "Them (all)")).toContain('    actor User("Them (all)")');
  });

  it("changes a label in place", () => {
    expect(setBoxField(uc, "SignIn", "text", "Log in")).toContain("    User --> SignIn(Log in)");
  });

  it("writes a quoted name as a name with a label, so the box keeps its name", () => {
    expect(setBoxField(uc, "Pay_bills", "text", "Pay the bills")).toContain("    User --> Pay_bills(Pay the bills)");
    expect(setBoxField(uc, "User", "text", " ")).toBeNull();
  });
});
