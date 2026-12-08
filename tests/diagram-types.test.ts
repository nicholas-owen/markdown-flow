import { describe, expect, it } from "vitest";
import mermaid from "mermaid";
import { DIAGRAM_TYPES, matchTypes } from "../src/editor/diagramTypes";

describe("diagram types", () => {
  it("offers 26, each with its own name and a word to start editing at", () => {
    expect(DIAGRAM_TYPES).toHaveLength(26);
    expect(new Set(DIAGRAM_TYPES.map((t) => t.id)).size).toBe(26);
    for (const t of DIAGRAM_TYPES) expect(t.code, t.name).toContain(t.pick);
  });

  it("has a starter Mermaid accepts for every one", async () => {
    const broken: string[] = [];
    for (const t of DIAGRAM_TYPES) {
      try { await mermaid.parse(t.code); } catch (e) { broken.push(`${t.name}: ${String((e as Error).message).slice(0, 200)}`); }
    }
    expect(broken).toEqual([]);
  }, 30000);

  it("filters by name or keyword, names that start with it first", () => {
    expect(matchTypes("san")[0].name).toBe("Sankey");
    expect(matchTypes("erdia").map((t) => t.name)).toEqual(["Entity relationship"]);
    expect(matchTypes("tr").map((t) => t.name).slice(0, 2)).toEqual(["Tree view", "Treemap"]);
    expect(matchTypes("zzz")).toEqual([]);
    expect(matchTypes("")).toHaveLength(26);
  });
});
