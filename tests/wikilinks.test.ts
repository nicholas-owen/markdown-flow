import { describe, expect, it } from "vitest";
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { getMarkdown } from "@milkdown/kit/utils";
import { configureMarkdownStyle } from "../src/editor/markdownStyle";
import { buildNoteIndex, extractLinks, findBacklinks, linksInLine, parseLinkBody, resolveLink } from "../src/links/wikiLinks";

const f = (path: string) => ({ name: path.split("/").pop()!, path, isDir: false });

describe("parsing links", () => {
  it("splits target, heading and alias", () => {
    expect(parseLinkBody("Note")).toEqual({ target: "Note", heading: null, alias: null });
    expect(parseLinkBody("a/b#Intro|shown")).toEqual({ target: "a/b", heading: "Intro", alias: "shown" });
    expect(parseLinkBody("#Local")).toEqual({ target: "", heading: "Local", alias: null });
  });
  it("finds several per line with offsets, ignoring inline code", () => {
    const l = linksInLine("See [[One]] and `[[Not]]` and [[Two|2]]", 4);
    expect(l.map((x) => x.target)).toEqual(["One", "Two"]);
    expect(l[0]).toMatchObject({ line: 4, from: 4, to: 11 });
  });
  it("skips fenced code and front matter", () => {
    const t = "---\nrelated: '[[FM]]'\n---\n[[Yes]]\n```\n[[No]]\n```\n[[Also]]\n";
    expect(extractLinks(t).map((x) => [x.target, x.line])).toEqual([["Yes", 3], ["Also", 7]]);
  });
});

describe("resolving links", () => {
  const files = [f("/n/Ideas.md"), f("/n/work/Plan.md"), f("/n/work/Ideas.md"), f("/n/play/Plan.md")];
  const idx = buildNoteIndex(files, "/n");
  it("matches by name, case and extension aside", () => {
    expect(resolveLink("ideas", "/n/x.md", idx)?.path).toBe("/n/Ideas.md");
    expect(resolveLink("Plan.md", "/n/work/a.md", idx)?.path).toBe("/n/work/Plan.md");
  });
  it("matches a folder path", () => {
    expect(resolveLink("play/plan", null, idx)?.path).toBe("/n/play/Plan.md");
  });
  it("prefers the linking note's own folder, then the shortest path", () => {
    expect(resolveLink("Ideas", "/n/work/a.md", idx)?.path).toBe("/n/work/Ideas.md");
    expect(resolveLink("Ideas", "/n/play/a.md", idx)?.path).toBe("/n/Ideas.md");
  });
  it("finds nothing for an unknown note", () => {
    expect(resolveLink("Nope", null, idx)).toBeNull();
    expect(resolveLink("", null, idx)).toBeNull();
  });
});

describe("backlinks", () => {
  it("lists notes that link to the target, using unsaved text first", async () => {
    const files = [f("/n/A.md"), f("/n/B.md"), f("/n/C.md"), f("/n/Target.md")];
    const disk: Record<string, string> = {
      "/n/A.md": "intro\nsee [[target]] here\n",
      "/n/B.md": "nothing, or [[Other]]\n",
      "/n/C.md": "old text\n",
      "/n/Target.md": "[[A]]\n",
    };
    const found: string[] = [];
    await findBacklinks(files, "/n/Target.md", {
      idx: buildNoteIndex(files, "/n"),
      overrides: new Map([["/n/C.md", "now links [[Target#Part|it]]"]]),
      read: async (p) => disk[p],
      cancelled: () => false,
      onResult: (r) => found.push(`${r.name}:${r.hits.map((h) => h.line).join(",")}`),
    });
    expect(found.sort()).toEqual(["A.md:1", "C.md:0"]);
  });
});

describe("wiki links in the visual editor", () => {
  it("are written back exactly as typed", async () => {
    const src = "See [[Other note]] and [[a/b|alias]] and [[n#Head]].\n\nPlain \\[brackets] stay escaped.\n";
    const root = document.createElement("div");
    const e = await Editor.make().config((c) => { c.set(rootCtx, root); c.set(defaultValueCtx, src); configureMarkdownStyle(c); }).use(commonmark).use(gfm).create();
    expect(e.action(getMarkdown())).toBe(src);
    expect(e.action((c) => c.get(editorViewCtx))).toBeTruthy();
    await e.destroy();
  });
});
