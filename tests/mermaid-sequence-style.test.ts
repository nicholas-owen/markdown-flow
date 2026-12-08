import { describe, expect, it } from "vitest";
import { getActorStyle, setActorStyle } from "../src/editor/mermaidSequenceStyle";
import { addRelation, listLinks, participants, setLabel } from "../src/editor/mermaidRelations";

const CODE = "sequenceDiagram\n    Alice->>Bob: Hello";

describe("colouring a sequence participant", () => {
  it("writes front matter, reads it back and removes it cleanly", () => {
    let next = setActorStyle(CODE, "Bob", { fill: "#1864ab" })!;
    expect(next.startsWith('---\nconfig:\n  themeCSS: "rect.actor[name=\'Bob\']')).toBe(true);
    expect(next).toContain("fill: #ffffff !important"); // readable text on a dark fill
    next = setActorStyle(next, "Bob", { stroke: "#e03131", lifeline: "#2f9e44" })!;
    expect(getActorStyle(next, "Bob")).toEqual({ fill: "#1864ab", stroke: "#e03131", lifeline: "#2f9e44" });
    expect(getActorStyle(next, "Alice")).toEqual({});
    expect(setActorStyle(next, "Bob", { fill: null, stroke: null, lifeline: null })).toBe(CODE);
  });

  it("keeps each participant's own colours", () => {
    let next = setActorStyle(CODE, "Bob", { fill: "#1864ab" })!;
    next = setActorStyle(next, "Alice", { lifeline: "#e03131" })!;
    next = setActorStyle(next, "Bob", { fill: null })!;
    expect(getActorStyle(next, "Alice")).toEqual({ lifeline: "#e03131" });
    expect(getActorStyle(next, "Bob")).toEqual({});
  });

  it("leaves a title, other settings and other CSS alone", () => {
    const code = `---\ntitle: Chat\nconfig:\n  themeCSS: ".messageText { font-size: 20px; }"\n  look: classic\n---\n${CODE}`;
    const next = setActorStyle(code, "Bob", { stroke: "#e03131" })!;
    expect(next).toContain("title: Chat");
    expect(next).toContain("look: classic");
    expect(next).toContain(".messageText { font-size: 20px; } rect.actor[name='Bob']");
    expect(setActorStyle(next, "Bob", { stroke: null })).toBe(code);
  });

  it("declines CSS or names it cannot rewrite", () => {
    expect(setActorStyle(`---\nconfig:\n  themeCSS: |\n    .a {}\n---\n${CODE}`, "Bob", { fill: "#1864ab" })).toBeNull();
    expect(setActorStyle(CODE, "O'Brien", { fill: "#1864ab" })).toBeNull();
  });

  it("does not disturb editing the diagram", () => {
    const styled = setActorStyle(CODE, "Bob", { fill: "#1864ab" })!;
    expect(listLinks("sequence", styled)).toHaveLength(1);
    expect(participants(styled)).toEqual(["Alice", "Bob"]);
    expect(addRelation("sequence", styled, "Bob", "Alice")).toContain("\n    Bob->>Alice: Message");
    expect(getActorStyle(setLabel("sequence", styled, "Bob", "Robert"), "Bob").fill).toBe("#1864ab");
  });
});
