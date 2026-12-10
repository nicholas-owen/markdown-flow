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
  it("knows quadrant, XY and pie charts, after front matter and directives", () => {
    expect(chartType("quadrantChart\n  A: [0.1, 0.2]")).toBe("quadrant");
    expect(chartType("%%{init: {}}%%\nxychart-beta horizontal\n  bar [1]")).toBe("xy");
    expect(chartType("xychart\n  bar [1]")).toBe("xy");
    expect(chartType("---\ntitle: x\n---\n%% note\npie title T")).toBe("pie");
    expect(chartType("graph TD\n A")).toBeNull();
    expect(chartType("radar-beta")).toBeNull();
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
