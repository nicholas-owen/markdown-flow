import { describe, expect, it } from "vitest";
import { getThemeVariable, readInit, setThemeVariable } from "../src/editor/mermaidInit";
import { chartPart, chartShape, chartType, markChart, setChartField } from "../src/editor/mermaidCharts";
import { readablePieText } from "../src/export/renderDiagram";

const ctx = { seriesColours: ["#111111", "#222222", "#333333"] };
const set = (code: string, id: string, key: string, value: string | null) => setChartField(code, id, key, value, ctx);
const value = (code: string, id: string, key: string) => chartPart(code, id)?.fields.find((f) => f.key === key)?.value;

describe("theme variables in a diagram's own init line", () => {
  it("adds the line after any front matter, and merges into one already there", () => {
    expect(setThemeVariable("pie\n  \"A\" : 1", ["pie1"], "#ff0000")).toBe('%%{init: {"themeVariables":{"pie1":"#ff0000"}}}%%\npie\n  "A" : 1');
    expect(setThemeVariable("---\ntitle: T\n---\npie", ["pie1"], "#f00")).toBe('---\ntitle: T\n---\n%%{init: {"themeVariables":{"pie1":"#f00"}}}%%\npie');
    const own = '%%{init: {"theme": "forest", "themeVariables": {"pie2": "#0f0"}}}%%\npie';
    const next = setThemeVariable(own, ["xyChart", "plotColorPalette"], "#123456")!;
    expect(readInit(next)).toEqual({ theme: "forest", themeVariables: { pie2: "#0f0", xyChart: { plotColorPalette: "#123456" } } });
    expect(getThemeVariable(next, ["xyChart", "plotColorPalette"])).toBe("#123456");
  });

  it("removes what it empties, and the whole line when nothing is left", () => {
    const code = setThemeVariable("pie", ["xyChart", "plotColorPalette"], "#123456")!;
    expect(setThemeVariable(code, ["xyChart", "plotColorPalette"], null)).toBe("pie");
    expect(setThemeVariable('%%{init: {"theme": "dark", "themeVariables": {"pie1": "#f00"}}}%%\npie', ["pie1"], null))
      .toBe('%%{init: {"theme":"dark"}}%%\npie');
  });

  it("reads single quotes, and leaves alone a line it can't read", () => {
    expect(getThemeVariable("%%{init: {'themeVariables': {'pie1': '#abc'}}}%%\npie", ["pie1"])).toBe("#abc");
    expect(setThemeVariable("%%{init: {themeVariables: nope}}%%\npie", ["pie1"], "#f00")).toBeNull();
    expect(setThemeVariable('%%{init: {}}%%\n%%{init: {}}%%\npie', ["pie1"], "#f00")).toBeNull();
  });
});

describe("which charts can be edited", () => {
  it("knows the charts it can edit, after front matter and directives", () => {
    expect(chartType("quadrantChart\n  A: [0.1, 0.2]")).toBe("quadrant");
    expect(chartType("%%{init: {}}%%\nxychart-beta horizontal\n  bar [1]")).toBe("xy");
    expect(chartType("xychart\n  bar [1]")).toBe("xy");
    expect(chartType("---\ntitle: x\n---\n%% note\npie title T")).toBe("pie");
    expect(chartType("graph TD\n A")).toBeNull();
    expect(chartType("radar-beta")).toBe("radar");
    expect(chartType("sankey-beta")).toBe("sankey");
    expect(chartType("venn-beta")).toBe("venn");
  });
});

const quadrant = [
  "quadrantChart",
  "    title Priorities",
  "    x-axis Low effort --> High effort",
  "    y-axis Low value --> High value",
  "    quadrant-1 Plan",
  "    Task A: [0.3, 0.7]",
  "    Task B:::hot: [0.8, 0.2] radius: 9",
  "    classDef hot color: #ff0000",
].join("\n");

describe("quadrant charts", () => {
  it("reads each part's fields", () => {
    expect(value(quadrant, "title", "text")).toBe("Priorities");
    expect(value(quadrant, "x-axis", "from")).toBe("Low effort");
    expect(value(quadrant, "y-axis", "to")).toBe("High value");
    expect(value(quadrant, "quadrant:1", "text")).toBe("Plan");
    expect(value(quadrant, "quadrant:2", "text")).toBe("");
    expect(chartPart(quadrant, "point:1")?.title).toBe('Point "Task B"');
    expect(value(quadrant, "point:1", "x")).toBe("0.8");
    expect(chartPart(quadrant, "point:2")).toBeNull();
  });

  it("changes, adds and removes titles, axis labels and quadrant text", () => {
    expect(set(quadrant, "title", "text", "This week")).toContain("    title This week\n");
    expect(set(quadrant, "title", "text", "")).not.toContain("title");
    expect(set(quadrant, "x-axis", "to", "Lots, of effort")).toContain('    x-axis Low effort --> "Lots, of effort"\n');
    expect(set(quadrant, "x-axis", "to", "")).toContain("    x-axis Low effort\n");
    expect(set(quadrant, "x-axis", "from", "")).toBeNull(); // "High effort" alone can't be written
    expect(set(quadrant, "quadrant:3", "text", "Skip")).toContain("quadrantChart\n    quadrant-3 Skip\n");
    expect(set(quadrant, "quadrant:1", "text", "")).not.toContain("quadrant-1");
  });

  it("moves, renames and colours a point, keeping its class and other styles", () => {
    expect(set(quadrant, "point:1", "x", ".5")).toContain("    Task B:::hot: [0.5, 0.2] radius: 9\n");
    expect(set(quadrant, "point:0", "y", "1.5")).toBeNull();
    expect(set(quadrant, "point:0", "y", "lots")).toBeNull();
    expect(set(quadrant, "point:0", "name", "Task: A")).toContain('    "Task: A": [0.3, 0.7]\n');
    expect(set(quadrant, "point:0", "name", "")).toBeNull();
    const red = set(quadrant, "point:1", "color", "#ff8787")!;
    expect(red).toContain("Task B:::hot: [0.8, 0.2] radius: 9, color: #ff8787\n");
    expect(set(red, "point:1", "color", null)).toBe(quadrant);
    // An outline needs a width, which goes again with the outline.
    const outlined = set(quadrant, "point:0", "stroke-color", "#1971c2")!;
    expect(outlined).toContain("Task A: [0.3, 0.7] stroke-color: #1971c2, stroke-width: 2px\n");
    expect(set(outlined, "point:0", "stroke-color", null)).toBe(quadrant);
  });

  it("keeps quadrant fills in the init line", () => {
    const filled = set(quadrant, "quadrant:2", "fill", "#d0ebff")!;
    // With dark or white text to suit the fill.
    expect(filled.split("\n")[0]).toBe('%%{init: {"themeVariables":{"quadrant2Fill":"#d0ebff","quadrant2TextFill":"#1a1b25"}}}%%');
    expect(getThemeVariable(set(quadrant, "quadrant:2", "fill", "#1864ab")!, ["quadrant2TextFill"])).toBe("#ffffff");
    expect(value(filled, "quadrant:2", "fill")).toBe("#d0ebff");
    expect(set(filled, "quadrant:2", "fill", null)).toBe(quadrant);
  });
});

const xy = [
  "xychart-beta",
  '    title "Monthly total"',
  '    x-axis [Jan, "Feb, late", Mar]',
  '    y-axis "Count" 0 --> 10',
  "    bar [3, 5, 8]",
  '    line "Trend" [2, 4, 6]',
].join("\n");

describe("XY charts", () => {
  it("reads titles, categories, values and the range", () => {
    expect(value(xy, "title", "text")).toBe("Monthly total");
    expect(value(xy, "category:1", "text")).toBe("Feb, late");
    expect(value(xy, "bar:0:2", "value")).toBe("8");
    expect(value(xy, "bar:0:2", "label")).toBe("Mar");
    expect(value(xy, "series:1", "values")).toBe("2, 4, 6");
    expect(chartPart(xy, "series:1")?.title).toBe('Line "Trend"');
    expect(value(xy, "y-axis", "max")).toBe("10");
    expect(chartPart(xy, "bar:0:3")).toBeNull();
  });

  it("writes titles quoted, and categories quoted when they need it", () => {
    expect(set(xy, "title", "text", "Net, per month")).toContain('    title "Net, per month"\n');
    expect(set(xy, "category:0", "text", "January")).toContain('    x-axis [January, "Feb, late", Mar]\n');
    expect(set(xy, "bar:0:2", "label", "March 1")).toContain('    x-axis [Jan, "Feb, late", "March 1"]\n');
    expect(set(xy, "category:0", "text", "")).toBeNull();
    expect(set(xy, "x-axis", "title", "Month")).toContain('    x-axis "Month" [Jan, "Feb, late", Mar]\n');
  });

  it("changes one bar, or a whole series, only to numbers", () => {
    expect(set(xy, "bar:0:1", "value", "9")).toContain("    bar [3, 9, 8]\n");
    expect(set(xy, "bar:0:1", "value", "nine")).toBeNull();
    expect(set(xy, "series:1", "values", "1, 2.5, -3")).toContain('    line "Trend" [1, 2.5, -3]');
    expect(set(xy, "series:1", "values", "1, two")).toBeNull();
  });

  it("sets the values range one end at a time; clearing either removes it", () => {
    expect(set(xy, "y-axis", "max", "20")).toContain('    y-axis "Count" 0 --> 20\n');
    expect(set(xy, "y-axis", "min", "x")).toBeNull();
    const open = set(xy, "y-axis", "min", "")!;
    expect(open).toContain('    y-axis "Count"\n');
    // To alone starts the range at 0; From alone can't be written.
    expect(set(open, "y-axis", "max", "50")).toContain('    y-axis "Count" 0 --> 50\n');
    expect(set(open, "y-axis", "min", "5")).toBeNull();
    // An axis line with nothing left goes.
    expect(set(set(open, "y-axis", "title", "")!, "y-axis", "title", "")).not.toContain("y-axis");
  });

  it("colours a series in the init line, writing the series before it as they are drawn", () => {
    const green = set(xy, "series:1", "colour", "#2b8a3e")!;
    expect(getThemeVariable(green, ["xyChart", "plotColorPalette"])).toBe("#111111,#2b8a3e");
    expect(value(green, "series:1", "colour")).toBe("#2b8a3e");
    expect(value(green, "bar:0:0", "colour")).toBe("#111111");
    // Back to the app's colours: the line goes.
    expect(set(green, "series:1", "colour", null)).toBe(xy);
  });
});

describe("pie charts", () => {
  const pie = 'pie showData title Time spent\n    "Writing" : 60\n    "Editing" : 40';

  it("changes the title in the header or on its own line", () => {
    expect(set(pie, "title", "text", "Hours")).toContain("pie showData title Hours\n");
    expect(set(pie, "title", "text", "")).toMatch(/^pie showData\n/);
    expect(set('pie\n    title Old\n    "A" : 1', "title", "text", "New")).toBe('pie\n    title New\n    "A" : 1');
  });

  it("changes a slice's label and value, refusing a label another slice has", () => {
    expect(set(pie, "slice:1", "label", 'Re "doing"')).toContain(`    "Re 'doing'" : 40`);
    expect(set(pie, "slice:1", "label", "Writing")).toBeNull();
    expect(set(pie, "slice:1", "value", "12.5")).toContain('    "Editing" : 12.5');
    expect(set(pie, "slice:1", "value", "-1")).toBeNull();
  });

  it("colours a slice by its place in the source", () => {
    const orange = set(pie, "slice:1", "colour", "#ffa94d")!;
    expect(getThemeVariable(orange, ["pie2"])).toBe("#ffa94d");
    expect(value(orange, "slice:1", "colour")).toBe("#ffa94d");
    expect(set(orange, "slice:1", "colour", null)).toBe(pie);
  });

  it("gives each slice's percentage text that can be read on its colour", () => {
    const drawn = '<svg><path class="pieCircle" fill="#ffe3e3"></path><path class="pieCircle" fill="#1864ab"></path><text class="slice">60%</text><text class="slice">40%</text></svg>';
    const out = document.createElement("div");
    out.innerHTML = readablePieText(drawn);
    expect([...out.querySelectorAll("text.slice")].map((t) => t.getAttribute("style"))).toEqual([";fill:#1a1b25", ";fill:#ffffff"]);
    // Not when slices and labels don't pair up.
    expect(readablePieText('<svg><path class="pieCircle" fill="#fff"></path></svg>')).toBe('<svg><path class="pieCircle" fill="#fff"></path></svg>');
  });

  it("counts the slices, to check a change kept them all", () => {
    expect(chartShape(pie)).toBe("slices 2");
    expect(chartShape(xy)).toBe("series bar,line");
    expect(chartShape(quadrant)).toBe("points 2");
  });
});

/** A drawing shaped like Mermaid's, to tag. */
const svg = (inner: string) => {
  const host = document.createElement("div");
  host.innerHTML = `<svg>${inner}</svg>`;
  return host;
};
const tags = (host: Element) => [...host.querySelectorAll("[data-chart]")].map((e) => `${e.tagName.toLowerCase()}=${e.getAttribute("data-chart")}`);

describe("tagging the drawn parts", () => {
  it("matches quadrant points, which are drawn last first, by name", () => {
    const host = svg(`<g class="main">
      <g class="quadrants">${'<g class="quadrant"><rect></rect><text></text></g>'.repeat(4)}</g>
      <g class="data-points"><g class="data-point"><circle></circle><text>Task B</text></g><g class="data-point"><circle></circle><text>Task A</text></g></g>
      <g class="labels">${'<g class="label"><text>x</text></g>'.repeat(4)}</g>
      <g class="title"><text>Priorities</text></g></g>`);
    markChart(quadrant, host);
    expect(tags(host)).toEqual([
      "g=quadrant:1", "g=quadrant:2", "g=quadrant:3", "g=quadrant:4", "g=point:1", "g=point:0",
      "g=x-axis", "g=x-axis", "g=y-axis", "g=y-axis", "g=title",
    ]);
    expect(host.querySelector('[data-chart="point:0"]')?.getAttribute("role")).toBe("button");
  });

  it("leaves points untagged when the drawing does not match the source", () => {
    const host = svg('<g class="data-points"><g class="data-point"><text>Task A</text></g><g class="data-point"><text>Task B</text></g></g>');
    markChart(quadrant, host);
    expect(tags(host)).toEqual([]);
  });

  it("tags bars one by one, a line as its series, and the axes, also on a horizontal chart", () => {
    const axis = (cls: string, labels: string[], title: string) =>
      `<g class="${cls}"><g class="label">${labels.map((l) => `<text>${l}</text>`).join("")}</g><g class="title"><text>${title}</text></g></g>`;
    const host = svg(`<g class="main"><g class="chart-title"><text>T</text></g>
      <g class="plot"><g class="bar-plot-0"><rect></rect><rect></rect><rect></rect></g><g class="line-plot-1"><path></path></g></g>
      ${axis("left-axis", ["Jan", "Feb, late", "Mar"], "")}${axis("top-axis", ["0", "5"], "Count")}</g>`);
    markChart(xy.replace("xychart-beta", "xychart-beta horizontal"), host);
    expect(tags(host)).toEqual([
      "g=title", "rect=bar:0:0", "rect=bar:0:1", "rect=bar:0:2", "path=series:1",
      "text=category:0", "text=category:1", "text=category:2", "g=x-axis", "g=y-axis", "g=y-axis",
    ]);
  });

  it("skips pie slices too small to draw, and slices that share a label", () => {
    const code = 'pie\n  "A" : 1000\n  "B" : 1\n  "C" : 500';
    const host = svg(`<path class="pieCircle"></path><path class="pieCircle"></path><text class="slice"></text><text class="slice"></text>
      <g class="legend"></g><g class="legend"></g><g class="legend"></g>`);
    markChart(code, host);
    expect(tags(host)).toEqual(["path=slice:0", "path=slice:2", "text=slice:0", "text=slice:2", "g=slice:0", "g=slice:1", "g=slice:2"]);
    const shared = svg('<path class="pieCircle"></path><g class="legend"></g>');
    markChart('pie\n  "A" : 1\n  "A" : 2', shared);
    expect(tags(shared)).toEqual([]);
  });
});

const radar = [
  "radar-beta",
  "    title Skills",
  '    axis w["Writing"], e["Editing"]',
  "    axis d",
  '    curve me["Me"]{4, 3, 2}, bob{ w: 3, e: 4, d: 1 }',
  "    max 5",
].join("\n");

describe("radar charts", () => {
  it("knows radar charts, with axes and curves several to a line", () => {
    expect(chartType(radar)).toBe("radar");
    expect(chartShape(radar)).toBe("axes 3 curves 2");
    expect(value(radar, "axis:2", "label")).toBe("d");
    expect(value(radar, "curve:1", "values")).toBe("w: 3, e: 4, d: 1");
    expect(value(radar, "scale", "max")).toBe("5");
  });

  it("renames an axis or curve without touching the others on its line", () => {
    expect(set(radar, "axis:1", "label", 'Proof "reading"')).toContain(`    axis w["Writing"], e["Proof 'reading'"]\n`);
    expect(set(radar, "axis:2", "label", "Design")).toContain('    axis d["Design"]\n');
    expect(set(radar, "axis:2", "label", "d")).toBe(radar); // the id alone needs no label
    expect(set(radar, "curve:1", "label", "Bob")).toContain('curve me["Me"]{4, 3, 2}, bob["Bob"]{ w: 3, e: 4, d: 1 }');
  });

  it("takes values as plain or named numbers, not a mix", () => {
    expect(set(radar, "curve:0", "values", "5,1, 2.5")).toContain('curve me["Me"]{5, 1, 2.5}, bob');
    expect(set(radar, "curve:1", "values", "w: 1, e:2, d: 3")).toContain("bob{w: 1, e: 2, d: 3}");
    expect(set(radar, "curve:0", "values", "5, e: 1")).toBeNull();
    expect(set(radar, "curve:0", "values", "five")).toBeNull();
  });

  it("sets the scale and the curve colours", () => {
    expect(set(radar, "scale", "max", "10")).toContain("    max 10");
    expect(set(radar, "scale", "max", "")).not.toContain("max");
    expect(set(radar, "scale", "min", "1")).toContain("radar-beta\n    min 1\n");
    expect(set(radar, "scale", "min", "low")).toBeNull();
    const red = set(radar, "curve:1", "colour", "#e03131")!;
    expect(getThemeVariable(red, ["cScale1"])).toBe("#e03131");
    expect(set(red, "curve:1", "colour", null)).toBe(radar);
  });

  it("tags axis labels, curves, legend entries and rings", () => {
    const host = svg(`<g><circle class="radarGraticule"></circle><circle class="radarGraticule"></circle>
      <text class="radarAxisLabel">Writing</text><text class="radarAxisLabel">Editing</text><text class="radarAxisLabel">d</text>
      <path class="radarCurve-0"></path><path class="radarCurve-1"></path>
      <g><rect class="radarLegendBox-0"></rect><text>Me</text></g><text class="radarTitle">Skills</text></g>`);
    markChart(radar, host);
    expect(tags(host)).toEqual(["circle=scale", "circle=scale", "text=axis:0", "text=axis:1", "text=axis:2", "path=curve:0", "path=curve:1", "g=curve:0", "text=title"]);
    expect(host.querySelectorAll('[data-chart="scale"][tabindex]').length).toBe(1);
  });
});

const treemap = ['treemap-beta', '"Project"', '    "Code": 60', '    "Docs": 25:::hot', 'classDef hot fill:#ff0000'].join("\n");

describe("treemaps", () => {
  it("reads groups and boxes, and leaves a box with its own class without colours", () => {
    expect(chartType(treemap)).toBe("treemap");
    expect(chartPart(treemap, "node:0")?.title).toBe('Group "Project"');
    expect(chartPart(treemap, "node:0")?.fields.map((f) => f.key)).toEqual(["name", "colour"]);
    expect(chartPart(treemap, "node:2")?.fields.map((f) => f.key)).toEqual(["name", "value"]);
    expect(set(treemap, "node:2", "colour", "#ff8787")).toBeNull();
  });

  it("changes names and values", () => {
    expect(set(treemap, "node:1", "name", 'Source "code"')).toContain(`    "Source 'code'": 60\n`);
    expect(set(treemap, "node:2", "value", "30")).toContain('    "Docs": 30:::hot\n');
    expect(set(treemap, "node:0", "value", "30")).toBeNull(); // a group's size is its boxes'
    expect(set(treemap, "node:1", "value", "-1")).toBeNull();
  });

  it("colours with one class per colour, removed when no longer used", () => {
    const one = set(treemap, "node:1", "colour", "#1864ab")!;
    expect(one).toContain('    "Code": 60:::fill_1864ab\n');
    expect(one.endsWith("classDef hot fill:#ff0000\nclassDef fill_1864ab fill:#1864ab,color:#ffffff")).toBe(true);
    const two = set(one, "node:0", "colour", "#1864ab")!;
    expect(two.match(/classDef fill_1864ab/g)).toHaveLength(1);
    const pale = set(two, "node:1", "colour", "#fff3bf")!;
    expect(pale).toContain("classDef fill_fff3bf fill:#fff3bf,color:#1a1b25");
    expect(pale).toContain("classDef fill_1864ab"); // still on the group
    expect(set(set(pale, "node:0", "colour", null)!, "node:1", "colour", null)).toBe(treemap);
  });

  it("finds boxes by name, also when cut short to fit", () => {
    const host = svg(`<g class="treemapSection"><text class="treemapSectionLabel"></text></g>
      <g class="treemapSection"><text class="treemapSectionLabel">Project</text></g>
      <g class="treemapLeafGroup"><rect></rect><text class="treemapLabel">Co…</text></g>
      <g class="treemapLeafGroup"><rect></rect><text class="treemapLabel">Docs</text></g>`);
    markChart(treemap, host);
    expect(tags(host)).toEqual(["g=node:0", "g=node:1", "g=node:2"]);
  });
});

const gantt = [
  "gantt",
  "    title Plan",
  "    dateFormat YYYY-MM-DD",
  "    section Build",
  "    Design : crit, d1, 2026-01-05, 5d",
  "    Develop : 10d",
  "    section Ship",
  "    Release : milestone, after d1, 0d",
].join("\n");

describe("Gantt charts", () => {
  it("reads tasks with their tags, id, start and end", () => {
    expect(chartType(gantt)).toBe("gantt");
    expect(chartShape(gantt)).toBe("tasks 3 sections 2");
    expect(value(gantt, "task:0", "crit")).toBe("crit");
    expect(value(gantt, "task:0", "start")).toBe("2026-01-05");
    expect(value(gantt, "task:1", "start")).toBe("");
    expect(value(gantt, "task:1", "end")).toBe("10d");
    expect(value(gantt, "task:2", "milestone")).toBe("milestone");
    expect(value(gantt, "section:1", "text")).toBe("Ship");
  });

  it("changes a task's status and tags", () => {
    expect(set(gantt, "task:1", "status", "done")).toContain("    Develop : done, 10d\n");
    expect(set(gantt, "task:0", "status", "active")).toContain("    Design : crit, active, d1, 2026-01-05, 5d\n");
    expect(set(gantt, "task:0", "crit", "")).toContain("    Design : d1, 2026-01-05, 5d\n");
    expect(set(gantt, "task:2", "milestone", "")).toContain("    Release : after d1, 0d");
  });

  it("changes names and dates, refusing what would break the line", () => {
    expect(set(gantt, "task:1", "name", "Build it")).toContain("    Build it : 10d\n");
    expect(set(gantt, "task:1", "name", "Build: it")).toBeNull();
    expect(set(gantt, "task:1", "start", "after d1")).toContain("    Develop : after d1, 10d\n");
    expect(set(gantt, "task:0", "start", "")).toBeNull(); // it has an id, so needs a start
    expect(set(gantt, "task:0", "end", "2026-01-12")).toContain("    Design : crit, d1, 2026-01-05, 2026-01-12\n");
    expect(set(gantt, "task:0", "end", "5d, 6d")).toBeNull();
    expect(set(gantt, "section:0", "text", "Make")).toContain("    section Make\n");
    expect(set(gantt, "title", "text", "")).not.toContain("title");
  });

  it("tags bars by task id, numbering tasks without one as Mermaid does", () => {
    const host = svg(`<rect id="mf-mmd-3-task2" class="task milestone"></rect><rect id="mf-mmd-3-d1" class="task crit0"></rect>
      <rect id="mf-mmd-3-task1" class="task"></rect><text id="mf-mmd-3-task1-text" class="taskText">Develop</text>
      <text class="sectionTitle">Build</text><text class="sectionTitle">Ship</text><text class="titleText">Plan</text>`);
    markChart(gantt, host);
    expect(tags(host)).toEqual(["rect=task:2", "rect=task:0", "rect=task:1", "text=task:1", "text=section:0", "text=section:1", "text=title"]);
  });
});
