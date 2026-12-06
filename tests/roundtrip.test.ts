import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";

/** Parse Markdown with the visual editor's engine and serialise it back. */
async function roundTrip(md: string): Promise<string> {
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.createElement("div"));
      ctx.set(defaultValueCtx, md);
      configureMarkdownStyle(ctx);
    })
    .use(commonmark)
    .use(gfm)
    .create();
  const out = editor.action(getMarkdown());
  await editor.destroy();
  return out;
}

const dir = join(__dirname, "fixtures");
const fixture = (name: string) => readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n");

describe("visual editor round-trip", () => {
  it("is lossless for canonical-style Markdown", async () => {
    const src = fixture("canonical.md");
    expect(await roundTrip(src)).toBe(src);
  });

  it("is stable: a second pass changes nothing", async () => {
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".md"))) {
      const once = await roundTrip(fixture(f));
      expect(await roundTrip(once), `${f} not idempotent`).toBe(once);
    }
  });

  // Documents how the visual engine restyles non-canonical input. This is exactly why the
  // app never writes visual-engine output back to the file unless the user edits in visual mode.
  it("reports the restyling of alternative syntax", async () => {
    const src = fixture("alt-style.md");
    const out = await roundTrip(src);
    console.log("--- alt-style.md after round-trip ---\n" + out);
    expect(out.length).toBeGreaterThan(0);
  });
});
