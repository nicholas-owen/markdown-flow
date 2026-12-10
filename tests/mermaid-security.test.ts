import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LOCKED_SETTINGS, MERMAID_SETTINGS, loadMermaid } from "../src/export/renderDiagram";
import { mermaidBlocksToDiagrams } from "../src/editor/diagramNode";

describe("Mermaid is set up securely, once", () => {
  // Loads all of Mermaid. On the first run after a package change nothing is cached, and that
  // took over the default 5 s on a busy machine, so this test has longer.
  it("draws in strict mode, with the sanitiser settings out of a diagram's reach", async () => {
    const mermaid = await loadMermaid();
    const config = mermaid.mermaidAPI.getConfig();
    expect(config.securityLevel).toBe("strict");
    expect(config.startOnLoad).toBe(false);
    expect(config.secure).toEqual(expect.arrayContaining(["securityLevel", "secure", "dompurifyConfig", "maxTextSize"]));
    expect(config.maxTextSize).toBe(MERMAID_SETTINGS.maxTextSize);
  }, 30_000);

  it("locks at least everything Mermaid itself locks", () => {
    for (const k of ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges"]) {
      expect(LOCKED_SETTINGS).toContain(k);
    }
  });

  it("ships exactly one Mermaid, and not the old one the diagram plugin brought", () => {
    const lock = JSON.parse(readFileSync(resolve(process.cwd(), "package-lock.json"), "utf8")) as { packages: Record<string, { version?: string }> };
    const copies = Object.entries(lock.packages).filter(([k]) => /(^|\/)node_modules\/mermaid$/.test(k));
    expect(copies.map(([k, v]) => `${k}@${v.version}`)).toEqual([expect.stringMatching(/^node_modules\/mermaid@(1[2-9]|[2-9]\d)\./)]);
    expect(Object.keys(lock.packages).some((k) => k.endsWith("@milkdown/plugin-diagram"))).toBe(false);
  });

  it("nothing else in the app initialises Mermaid", () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies["@milkdown/plugin-diagram"]).toBeUndefined();
  });
});

describe("the diagram node", () => {
  it("turns ```mermaid blocks into diagrams, at any depth, and leaves other code alone", () => {
    const tree = {
      type: "root",
      children: [
        { type: "code", lang: "mermaid", value: "graph TD\n A-->B" },
        { type: "code", lang: "ts", value: "let x = 1" },
        { type: "blockquote", children: [{ type: "code", lang: "mermaid", value: "pie" }] },
      ],
    };
    mermaidBlocksToDiagrams(tree);
    expect(tree.children[0]).toEqual({ type: "diagram", value: "graph TD\n A-->B" });
    expect(tree.children[1]).toEqual({ type: "code", lang: "ts", value: "let x = 1" });
    expect((tree.children[2] as { children: unknown[] }).children[0]).toEqual({ type: "diagram", value: "pie" });
  });
});
