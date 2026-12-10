import { describe, expect, it } from "vitest";
import { chartPart, chartShape, chartType, setChartField } from "../src/editor/mermaidCharts";

const ctx = { seriesColours: [] };
const set = (code: string, id: string, key: string, value: string) => setChartField(code, id, key, value, ctx);
const values = (code: string, id: string) => Object.fromEntries(chartPart(code, id)?.fields.map((f) => [f.key, f.value]) ?? []);

describe("label diagrams", () => {
  it("are recognised", () => {
    expect(["timeline", "kanban", "journey", "treeView-beta", "ishikawa-beta", "architecture-beta"].map((h) => chartType(`${h}\n`)))
      .toEqual(["timeline", "kanban", "journey", "treeview", "fishbone", "architecture"]);
  });
});

describe("timeline", () => {
  const tl = "timeline\n    title Project history\n    section Early\n    2025 : Idea : Sketch\n         : Plan\n    2026 : First release";

  it("numbers sections, periods and events in order, including continued lines", () => {
    expect(chartShape(tl)).toBe("title,section,period,event,event,event,period,event");
    expect(chartPart(tl, "event:2")?.title).toBe('Event "Plan"');
    expect(values(tl, "period:1")).toEqual({ text: "2026" });
  });

  it("changes one piece of a line, and refuses colons", () => {
    expect(set(tl, "event:1", "text", "Rough sketch")).toContain("    2025 : Idea : Rough sketch\n");
    expect(set(tl, "period:0", "text", "2024")).toContain("    2024 : Idea : Sketch");
    expect(set(tl, "title", "text", "History")).toContain("    title History\n");
    expect(set(tl, "event:0", "text", "a: b")).toBeNull();
    expect(set(tl, "event:0", "text", "  ")).toBeNull();
  });
});

describe("kanban", () => {
  const kb = "kanban\n    todo[To do]\n        t1[Write]\n        t2[Plan]@{ assigned: 'Me', priority: 'High' }\n    done[Done]\n        [Ship]";

  it("reads columns, cards and their settings", () => {
    expect(chartShape(kb)).toBe("column,card,card,column,card");
    expect(values(kb, "card:1")).toEqual({ text: "Plan", assigned: "Me", priority: "High", ticket: "" });
    expect(values(kb, "column:1")).toEqual({ text: "Done" });
  });

  it("writes text, quoting brackets", () => {
    expect(set(kb, "card:0", "text", "Write [v2]")).toContain('        t1["Write [v2]"]\n');
    expect(set(kb, "card:2", "text", "Release")).toContain("        [Release]");
    expect(set(kb, "column:0", "text", "Later")).toContain("    todo[Later]\n");
  });

  it("writes settings straight after the bracket, and drops them when cleared", () => {
    expect(set(kb, "card:1", "priority", "Very High")).toContain("t2[Plan]@{ assigned: 'Me', priority: 'Very High' }");
    expect(set(kb, "card:0", "ticket", "MF-7")).toContain("t1[Write]@{ ticket: 'MF-7' }");
    const cleared = set(set(kb, "card:1", "assigned", "")!, "card:1", "priority", "");
    expect(cleared).toContain("        t2[Plan]\n");
  });
});

describe("user journey", () => {
  const jn = "journey\n    title My day\n    section Morning\n      Make tea: 5: Me\n      Write: 3";

  it("reads tasks with their score and people", () => {
    expect(values(jn, "task:0")).toEqual({ text: "Make tea", score: "5", people: "Me" });
    expect(values(jn, "task:1")).toEqual({ text: "Write", score: "3", people: "" });
  });

  it("changes, adds and removes the people, and keeps scores from 1 to 5", () => {
    expect(set(jn, "task:0", "people", "Me, Cat")).toContain("      Make tea: 5: Me, Cat");
    expect(set(jn, "task:1", "people", "Me")).toContain("      Write: 3: Me");
    expect(set(jn, "task:0", "people", "")).toContain("      Make tea: 5\n");
    expect(set(jn, "task:0", "score", "2")).toContain("      Make tea: 2: Me");
    expect(set(jn, "task:0", "score", "9")).toBeNull();
    expect(set(jn, "task:0", "text", "Tea: green")).toBeNull();
    expect(set(jn, "section:0", "text", "Evening")).toContain("    section Evening\n");
  });
});

describe("tree view and fishbone", () => {
  it("renames tree items, keeping quotes where they were", () => {
    const tree = 'treeView-beta\n    "src"\n        app.ts';
    expect(values(tree, "node:1")).toEqual({ text: "app.ts" });
    expect(set(tree, "node:0", "text", "lib")).toContain('    "lib"\n');
    expect(set(tree, "node:1", "text", "main.ts")).toContain("        main.ts");
  });

  it("renames the problem and causes", () => {
    const fish = "ishikawa-beta\n    Late delivery\n    People\n        Short staffed";
    expect(chartPart(fish, "node:0")?.title).toBe('Problem "Late delivery"');
    expect(set(fish, "node:2", "text", "Few staff")).toContain("        Few staff");
    expect(set(fish, "node:1", "text", "")).toBeNull();
  });
});

describe("architecture", () => {
  const arch = "architecture-beta\n    group app(cloud)[App]\n    service web(internet)[Web] in app\n    service db[Database] in app\n    service s3(logos:aws-s3)[Files]";

  it("reads labels and icons, keeping an icon not on the list as a choice", () => {
    expect(values(arch, "service:web")).toEqual({ text: "Web", icon: "internet" });
    expect(values(arch, "group:0")).toEqual({ text: "App", icon: "cloud" });
    expect(chartPart(arch, "service:s3")?.fields[1].options?.at(-1)).toEqual(["logos:aws-s3", "logos:aws-s3"]);
  });

  it("writes labels, quoting punctuation, and adds or changes icons", () => {
    expect(set(arch, "service:web", "text", "Web: front")).toContain('    service web(internet)["Web: front"] in app');
    expect(set(arch, "group:0", "text", "Cloud zone")).toContain("    group app(cloud)[Cloud zone]");
    expect(set(arch, "service:web", "icon", "server")).toContain("    service web(server)[Web] in app");
    expect(set(arch, "service:db", "icon", "disk")).toContain("    service db(disk)[Database] in app");
  });
});
