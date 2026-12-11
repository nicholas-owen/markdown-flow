import { describe, expect, it } from "vitest";
import { chartPart, chartShape, chartType, markChart, setChartField } from "../src/editor/mermaidCharts";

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

  it("colours a section, numbered from -1 as Mermaid does, and leaves its periods to it", () => {
    const blue = set(tl, "section:0", "colour", "#1864ab")!;
    expect(blue).toContain(".timeline-node.section--1 rect, .timeline-node.section--1 path, .timeline-node.section--1 circle { fill: #1864ab !important;");
    expect(blue).toContain(".timeline-node.section--1 text { fill: #ffffff !important; }");
    expect(values(blue, "section:0").colour).toBe("#1864ab");
    expect(chartPart(tl, "period:0")?.fields.map((f) => f.key)).toEqual(["text"]);
    expect(set(blue, "section:0", "colour", "")).toBe(tl);
  });

  it("colours each period when there are no sections", () => {
    const plain = "timeline\n    2025 : Idea\n    2026 : Release";
    const red = set(plain, "period:1", "colour", "#c92a2a")!;
    expect(red).toContain(".timeline-node.section-0 text { fill: #ffffff !important; }");
    expect(values(red, "period:1").colour).toBe("#c92a2a");
    expect(values(red, "period:0").colour).toBe("");
    expect(chartPart(plain, "event:0")?.fields.map((f) => f.key)).toEqual(["text"]);
  });
});

describe("kanban", () => {
  const kb = "kanban\n    todo[To do]\n        t1[Write]\n        t2[Plan]@{ assigned: 'Me', priority: 'High' }\n    done[Done]\n        [Ship]";

  it("reads columns, cards and their settings", () => {
    expect(chartShape(kb)).toBe("column,card,card,column,card");
    expect(values(kb, "card:1")).toEqual({ text: "Plan", assigned: "Me", priority: "High", ticket: "" });
    expect(values(kb, "column:1")).toEqual({ text: "Done", colour: "" });
  });

  it("writes text, quoting brackets", () => {
    expect(set(kb, "card:0", "text", "Write [v2]")).toContain('        t1["Write [v2]"]\n');
    expect(set(kb, "card:2", "text", "Release")).toContain("        [Release]");
    expect(set(kb, "column:0", "text", "Later")).toContain("    todo[Later]\n");
  });

  it("colours a column, with readable title text, in the front matter's CSS", () => {
    const blue = set(kb, "column:0", "colour", "#1864ab")!;
    expect(blue.split("\n").slice(0, 3)).toEqual([
      "---", "config:",
      '  themeCSS: ".section-1 rect { fill: #1864ab !important; stroke: #1864ab !important; } .section-1 .cluster-label { color: #ffffff !important; }"',
    ]);
    expect(values(blue, "column:0").colour).toBe("#1864ab");
    expect(values(blue, "column:1").colour).toBe("");
    const both = set(blue, "column:1", "colour", "#ffe3e3")!;
    expect(both).toContain(".section-2 .cluster-label { color: #1a1b25 !important; }");
    const changed = set(both, "column:0", "colour", "#2b8a3e")!;
    expect(changed.match(/\.section-1 rect/g)).toHaveLength(1);
    expect(set(set(both, "column:0", "colour", "")!, "column:1", "colour", "")).toBe(kb);
    expect(chartPart(kb, "card:0")?.fields.map((f) => f.key)).not.toContain("colour");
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

describe("mindmap", () => {
  const mm = "mindmap\n    root((Topic))\n        First idea\n            ::icon(fa fa-book)\n        B[Second idea]";

  it("reads each node's text and shape, skipping icon lines", () => {
    expect(chartShape(mm)).toBe("node,node,node");
    expect(values(mm, "node:0")).toEqual({ text: "Topic", shape: "circle", colour: "" });
    expect(values(mm, "node:1")).toEqual({ text: "First idea", shape: "", colour: "" });
    expect(values(mm, "node:2")).toEqual({ text: "Second idea", shape: "square", colour: "" });
  });

  it("changes text and shape, keeping a node's name", () => {
    expect(set(mm, "node:0", "text", "Main")).toContain("    root((Main))\n");
    expect(set(mm, "node:1", "shape", "cloud")).toContain("        )First idea(\n");
    expect(set(mm, "node:2", "shape", "hexagon")).toContain("        B{{Second idea}}");
    expect(set(mm, "node:2", "shape", "")).toContain("        Second idea");
    expect(set(mm, "node:2", "text", "Idea (two)")).toContain('        B["Idea (two)"]');
    expect(set(mm, "node:1", "text", "Idea (two)")).toBeNull(); // a plain line cannot hold brackets
  });

  const tree = "mindmap\n  root((Plan))\n    A[Alpha]\n      A1\n      A2\n    B[Beta]";

  it("colours a top-level idea's whole branch, lines included", () => {
    expect(chartPart(tree, "node:1")?.fields.find((f) => f.key === "colour")?.label).toBe("Branch");
    const beta = set(tree, "node:4", "colour", "#1864ab")!;
    expect(beta).toContain(".mindmap-node.section-1 rect, .mindmap-node.section-1 path, .mindmap-node.section-1 circle, .mindmap-node.section-1 polygon { fill: #1864ab !important;");
    expect(beta).toContain(".mindmap-node.section-1 span { color: #ffffff !important; }");
    expect(beta).toContain(".section-edge-1 { stroke: #1864ab !important; }");
    expect(values(beta, "node:4").colour).toBe("#1864ab");
    expect(values(beta, "node:1").colour).toBe("");
    expect(set(beta, "node:4", "colour", "")).toBe(tree);
  });

  it("colours one deeper idea, or the centre, with a class line after it", () => {
    const one = set(tree, "node:3", "colour", "#2B8A3E")!;
    expect(one).toContain("      A2\n      :::mf-c2b8a3e\n    B[Beta]");
    expect(one).toContain("g.mindmap-node.mf-c2b8a3e rect, g.mindmap-node.mf-c2b8a3e path");
    expect(values(one, "node:3").colour).toBe("#2b8a3e");
    expect(chartShape(one)).toBe("node,node,node,node,node");
    // a second idea in the same colour shares the rule; a new colour replaces it
    const two = set(one, "node:0", "colour", "#2b8a3e")!;
    expect(two).toContain("  root((Plan))\n  :::mf-c2b8a3e\n");
    expect(two.match(/g\.mindmap-node\.mf-c2b8a3e rect/g)).toHaveLength(1);
    const changed = set(two, "node:3", "colour", "#c92a2a")!;
    expect(changed).toContain("      :::mf-cc92a2a");
    expect(changed).toContain("g.mindmap-node.mf-c2b8a3e rect"); // still used by the centre
    expect(set(set(changed, "node:3", "colour", "")!, "node:0", "colour", "")).toBe(tree);
  });

  it("keeps a node's other classes", () => {
    const own = "mindmap\n  root\n    A\n      B\n      :::urgent large";
    const red = set(own, "node:2", "colour", "#c92a2a")!;
    expect(red).toContain("      :::urgent large mf-cc92a2a");
    expect(set(red, "node:2", "colour", "")).toBe(own);
  });
});

describe("git", () => {
  const git = [
    "gitGraph", '    commit id: "start"', '    commit tag: "v1"', "    branch feature", "    commit type: HIGHLIGHT",
    "    checkout main", "    cherry-pick id: \"start\"", "    merge feature", "    checkout feature", "    commit",
  ].join("\n");

  it("numbers commits as drawn, cherry-picks included", () => {
    expect(chartShape(git)).toBe("commit,commit,commit,commit,commit,branch,branch");
    expect(values(git, "commit:1")).toEqual({ id: "", tag: "v1", type: "" });
    expect(chartPart(git, "commit:4")?.title).toBe("Commit 5"); // the merge, after the cherry-pick
    expect(chartPart(git, "commit:3")).toBeNull(); // the cherry-pick, not edited here
  });

  it("sets, adds and removes a commit's id, tag and type", () => {
    expect(set(git, "commit:1", "type", "REVERSE")).toContain('    commit tag: "v1" type: REVERSE\n');
    expect(set(git, "commit:1", "tag", "")).toContain("    commit\n    branch feature");
    expect(set(git, "commit:2", "type", "")).toContain("    branch feature\n    commit\n");
    expect(set(git, "commit:4", "tag", "v2")).toContain('    merge feature tag: "v2"');
  });

  it("renames a commit id everywhere it is named, and refuses one already taken", () => {
    const next = set(git, "commit:0", "id", "first")!;
    expect(next).toContain('    commit id: "first"\n');
    expect(next).toContain('    cherry-pick id: "first"');
    expect(set(git, "commit:0", "id", "")).toBeNull(); // the cherry-pick needs it
    expect(set(set(git, "commit:1", "id", "two")!, "commit:0", "id", "two")).toBeNull();
  });

  it("renames a branch on every line, but not main or onto another branch", () => {
    const next = set(git, "branch:1", "name", "feat")!;
    expect(next).toContain("    branch feat\n");
    expect(next).toContain("    merge feat\n");
    expect(next).toContain("    checkout feat\n");
    expect(set(git, "branch:1", "name", "main")).toBeNull();
    expect(chartPart(git, "branch:0")?.fields.map((f) => f.key)).toEqual(["colour"]);
  });

  it("colours a branch through its gitN theme colour, with readable label text", () => {
    const next = set(git, "branch:1", "colour", "#1864ab")!;
    expect(next.split("\n")[0]).toBe('%%{init: {"themeVariables":{"git1":"#1864ab","gitBranchLabel1":"#ffffff"}}}%%');
    expect(values(next, "branch:1").colour).toBe("#1864ab");
    expect(chartPart("gitGraph\n  commit\n  branch b order: 1", "branch:1")?.fields.map((f) => f.key)).toEqual(["name"]);
  });
});

describe("sankey", () => {
  const sk = 'sankey-beta\n\nBudget,Rent,40\nBudget,Food,30\n"Food, fresh",Lunch,10';

  it("reads nodes in the order first named, and each flow", () => {
    expect(chartShape(sk)).toBe("node,node,node,node,node,flow,flow,flow");
    expect(values(sk, "node:3")).toEqual({ text: "Food, fresh" });
    expect(values(sk, "flow:1")).toEqual({ value: "30" });
  });

  it("renames a node on every row, quoting commas, and refuses a name in use", () => {
    expect(set(sk, "node:0", "text", "Money")).toContain("Money,Rent,40\nMoney,Food,30");
    expect(set(sk, "node:2", "text", "Food, all")).toContain('Budget,"Food, all",30');
    expect(set(sk, "node:1", "text", "Food")).toBeNull();
  });

  it("changes a flow's amount, which must be above zero", () => {
    expect(set(sk, "flow:2", "value", "12.5")).toContain('"Food, fresh",Lunch,12.5');
    expect(set(sk, "flow:0", "value", "0")).toBeNull();
    expect(set(sk, "flow:0", "value", "x")).toBeNull();
  });
});

describe("venn", () => {
  const venn = [
    "venn-beta", "    title Skills", '    set A["Writers"]: 10', "    set B", '    union A,B["Both"]: 3',
    '    text "Novels"', 'text A,B note["Docs"]', 'text B "Python"', "    style A,B fill: rgb(1, 2, 3)",
  ].join("\n");

  it("reads the title, sets, overlaps and text, with indented text belonging to the set above", () => {
    expect(chartShape(venn)).toBe("title,set,set,union,text,text,text");
    expect(values(venn, "set:0")).toEqual({ text: "Writers", size: "10", colour: "" });
    expect(chartPart(venn, "set:1")?.title).toBe('Set "B"');
    expect(values(venn, "union:0")).toEqual({ text: "Both", size: "3", colour: "" });
    expect(["text:0", "text:1", "text:2"].map((id) => values(venn, id).text)).toEqual(["Novels", "Docs", "Python"]);
  });

  it("changes labels and sizes, adding or dropping them", () => {
    expect(set(venn, "set:1", "text", "Coders")).toContain('    set B["Coders"]\n');
    expect(set(venn, "set:0", "text", "")).toContain("    set A: 10\n");
    expect(set(venn, "union:0", "size", "")).toContain('    union A,B["Both"]\n');
    expect(set(venn, "set:1", "size", "4")).toContain("    set B: 4\n");
    expect(set(venn, "set:1", "size", "0")).toBeNull();
    expect(set(venn, "set:0", "text", 'Say "hi"')).toContain(`    set A["Say 'hi'"]: 10`);
    expect(set(venn, "title", "text", "Who")).toContain("    title Who\n");
    expect(set(venn, "title", "text", "a # b")).toBeNull();
  });

  it("changes text, as the quoted text itself or as a label", () => {
    expect(set(venn, "text:0", "text", "Poems")).toContain('    text "Poems"\n');
    expect(set(venn, "text:1", "text", "Manuals")).toContain('text A,B note["Manuals"]\n');
    expect(set("venn-beta\nset A\ntext A item", "text:0", "text", "An item")).toBe('venn-beta\nset A\ntext A item["An item"]');
  });

  it("colours a set faintly and an overlap solidly with readable text, with a style line", () => {
    const plain = venn.replace("    style A,B fill: rgb(1, 2, 3)", "");
    const blue = set(plain, "set:0", "colour", "#1864ab")!;
    expect(blue.trimEnd().split("\n").pop()).toBe("    style A fill: #1864ab");
    expect(values(blue, "set:0").colour).toBe("#1864ab");
    const both = set(plain, "union:0", "colour", "#1864ab")!;
    expect(both.trimEnd().split("\n").pop()).toBe("    style A,B fill: #1864ab, color: #ffffff");
    expect(set(both, "union:0", "colour", "#ffe066")).toContain("    style A,B fill: #ffe066, color: #1a1b25");
    expect(set(both, "union:0", "colour", "")).toBe(plain);
    // Other style fields stay; a fill written as rgb() is left to the code.
    expect(set("venn-beta\nset A\nstyle A stroke: #000000", "set:0", "colour", "#c92a2a")).toBe("venn-beta\nset A\nstyle A fill: #c92a2a, stroke: #000000");
    expect(set(venn, "union:0", "colour", "#c92a2a")).toBeNull();
  });

  it("tags the drawn sets, overlaps and text, text in the order Mermaid draws it", () => {
    const host = document.createElement("div");
    host.innerHTML = `<svg><text class="venn-title">Skills</text>
      <g class="venn-area venn-circle" data-venn-sets="A"><path/><text>Writers</text></g>
      <g class="venn-area venn-circle" data-venn-sets="B"><path/><text>B</text></g>
      <g class="venn-area venn-intersection" data-venn-sets="A_B"><path/><text>Both</text></g>
      <g class="venn-text-nodes">
        <g class="venn-text-area"><foreignObject><span class="venn-text-node">Novels</span></foreignObject></g>
        <g class="venn-text-area"><foreignObject><span class="venn-text-node">Docs</span></foreignObject></g>
        <g class="venn-text-area"><foreignObject><span class="venn-text-node">Python</span></foreignObject></g>
      </g></svg>`;
    markChart(venn, host);
    const tagged = () => [...host.querySelectorAll("[data-chart]")].map((e) => `${e.getAttribute("data-chart")}=${e.textContent!.trim()}`);
    expect(tagged()).toEqual(["title=Skills", "set:0=Writers", "set:1=B", "union:0=Both", "text:0=Novels", "text:1=Docs", "text:2=Python"]);
  });

  it("pairs text with the drawing area by area, not line by line", () => {
    // The indented line belongs to set A above it; both B lines are drawn before A's.
    const code = 'venn-beta\nset A\n    text "two"\nset B\ntext B "one"\ntext B "three"';
    const host = document.createElement("div");
    host.innerHTML = `<svg><g class="venn-text-area"><foreignObject><span class="venn-text-node">two</span></foreignObject></g>
      <g class="venn-text-area"><foreignObject><span class="venn-text-node">one</span></foreignObject>
      <foreignObject><span class="venn-text-node">three</span></foreignObject></g></svg>`;
    markChart(code, host);
    expect([...host.querySelectorAll("[data-chart]")].map((e) => `${e.getAttribute("data-chart")}=${e.textContent}`))
      .toEqual(["text:0=two", "text:1=one", "text:2=three"]);
    const moved = 'venn-beta\nset A\nset B\ntext B "one"\ntext A "two"\ntext B "three"';
    const host2 = document.createElement("div");
    host2.innerHTML = `<svg><g class="venn-text-area"><foreignObject><span class="venn-text-node">one</span></foreignObject>
      <foreignObject><span class="venn-text-node">three</span></foreignObject></g>
      <g class="venn-text-area"><foreignObject><span class="venn-text-node">two</span></foreignObject></g></svg>`;
    markChart(moved, host2);
    expect([...host2.querySelectorAll("[data-chart]")].map((e) => `${e.getAttribute("data-chart")}=${e.textContent}`))
      .toEqual(["text:0=one", "text:2=three", "text:1=two"]);
  });
});
