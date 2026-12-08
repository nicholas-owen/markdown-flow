import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_ROW, fresh, loadUsage, recordUse, used, Usage } from "../src/editor/diagramUsage";
import { DIAGRAM_TYPES } from "../src/editor/diagramTypes";

beforeEach(() => localStorage.clear());

const times = (usage: Usage, id: string, n: number) => Array.from({ length: n }).reduce<Usage>((u) => used(u, id), usage);

describe("the picker's short row", () => {
  it("starts with common types that all exist", () => {
    for (const id of DEFAULT_ROW) expect(DIAGRAM_TYPES.some((t) => t.id === id), id).toBe(true);
    expect(loadUsage().row).toEqual(DEFAULT_ROW);
  });

  it("gives a place after three uses, moving nothing else", () => {
    expect(times(fresh(), "sankey", 2).row).toEqual(DEFAULT_ROW);
    const row = times(fresh(), "sankey", 3).row;
    expect(row).toEqual([...DEFAULT_ROW.slice(0, 6), "sankey"]);
  });

  it("replaces the least used, and only when beaten", () => {
    let u = times(fresh(), "mindmap", 5);
    u = times(u, "sankey", 3);
    expect(u.row).toContain("mindmap");
    expect(u.row[5]).toBe("sankey"); // gantt, the last of the unused
    for (const id of DEFAULT_ROW) u = times(u, id, 4);
    const before = u.row;
    expect(times(u, "pie", 3).row).toEqual(before);
  });

  it("is remembered", () => {
    recordUse("pie");
    recordUse("pie");
    recordUse("pie");
    expect(loadUsage().row).toContain("pie");
  });
});
