import { describe, expect, it } from "vitest";
import { diagramThemeVariables, frontMatterTheme, mergeThemeVariables } from "../src/export/renderDiagram";

const withConfig = (yaml: string) => `---\nconfig:\n${yaml}\n---\npie\n  "A" : 1`;

describe("colours a diagram's front matter asks for", () => {
  it("reads the theme and its variables from config", () => {
    expect(frontMatterTheme(withConfig('  theme: forest\n  themeVariables:\n    pie1: "#ff0000"\n    xyChart:\n      plotColorPalette: "#111, #222"')))
      .toEqual({ theme: "forest", themeVariables: { pie1: "#ff0000", xyChart: { plotColorPalette: "#111, #222" } } });
    expect(frontMatterTheme("---\r\nconfig:\r\n  themeVariables:\r\n    pie2: \"#00ff00\"\r\n---\r\npie").themeVariables).toEqual({ pie2: "#00ff00" });
  });

  it("finds nothing without front matter, without config, or in front matter it can't read", () => {
    expect(frontMatterTheme('pie\n  "A" : 1')).toEqual({});
    expect(frontMatterTheme("---\ntitle: Pets\n---\npie")).toEqual({ theme: undefined, themeVariables: undefined });
    expect(frontMatterTheme("---\nconfig: [unclosed\n---\npie")).toEqual({});
  });

  it("drops values that could end the init line they are copied into", () => {
    const vars = frontMatterTheme(withConfig('  themeVariables:\n    pie1: "red}%%"\n    pie2: "<b>"\n    pie3: "#0000ff"\n    fontSize: 14\n    darkMode: true\n    list: [1, 2]')).themeVariables;
    expect(vars).toEqual({ pie3: "#0000ff", fontSize: 14, darkMode: true });
    expect(frontMatterTheme(withConfig('  theme: "forest}%%"')).theme).toBeUndefined();
  });

  it("puts the diagram's colours over the app's, merging groups such as xyChart", () => {
    const app = diagramThemeVariables(false);
    const merged = mergeThemeVariables(app, { pie1: "#ff0000", xyChart: { titleColor: "#123456" } });
    expect(merged.pie1).toBe("#ff0000");
    expect(merged.pie2).toBe(app.pie2);
    expect(merged.xyChart).toEqual({ ...(app.xyChart as object), titleColor: "#123456" });
    expect(mergeThemeVariables(app)).toEqual(app);
  });
});
