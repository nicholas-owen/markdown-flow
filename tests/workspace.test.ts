import { describe, expect, it } from "vitest";
import { extractHeadings } from "../src/workspace/outline";
import { sortEntries, visibleEntry } from "../src/workspace/tree";
import { decideExternal, nextUntitledName } from "../src/workspace/logic";

describe("extractHeadings", () => {
  it("finds ATX headings with levels and lines", () => {
    const h = extractHeadings("# One\n\ntext\n\n## Two ##\n### Three");
    expect(h.map((x) => [x.level, x.text, x.line])).toEqual([[1, "One", 0], [2, "Two", 4], [3, "Three", 5]]);
    expect(h.map((x) => x.index)).toEqual([0, 1, 2]);
  });

  it("ignores # inside fenced code", () => {
    const h = extractHeadings("```bash\n# not a heading\n```\n\n# Real\n\n~~~\n## also not\n~~~");
    expect(h.map((x) => x.text)).toEqual(["Real"]);
  });

  it("finds setext headings but not list items or rules", () => {
    const h = extractHeadings("Title\n=====\n\nSub\n---\n\n- item\n---\n\ntext\n\n---");
    expect(h.map((x) => [x.level, x.text])).toEqual([[1, "Title"], [2, "Sub"]]);
  });

  it("needs a space after the hashes", () => {
    expect(extractHeadings("#hashtag\n#\n")).toEqual([]);
  });

  it("handles CRLF", () => {
    expect(extractHeadings("# A\r\n\r\n## B\r\n").map((x) => x.text)).toEqual(["A", "B"]);
  });
});

describe("explorer entries", () => {
  it("shows folders and markdown files only, hiding dot and build folders", () => {
    expect(visibleEntry("notes.md", false)).toBe(true);
    expect(visibleEntry("README.MARKDOWN", false)).toBe(true);
    expect(visibleEntry("photo.png", false)).toBe(false);
    expect(visibleEntry(".git", true)).toBe(false);
    expect(visibleEntry("node_modules", true)).toBe(false);
    expect(visibleEntry("docs", true)).toBe(true);
  });

  it("sorts folders first, then natural alphabetical", () => {
    const e = (name: string, isDir = false) => ({ name, path: name, isDir });
    const sorted = sortEntries([e("b.md"), e("10.md"), e("2.md"), e("zdir", true), e("A.md"), e("adir", true)]);
    expect(sorted.map((x) => x.name)).toEqual(["adir", "zdir", "2.md", "10.md", "A.md", "b.md"]);
  });
});

describe("decideExternal", () => {
  it("does nothing when the file is unchanged", () => {
    expect(decideExternal({ text: "a", savedText: "a" }, "a")).toBe("none");
    expect(decideExternal({ text: "edited", savedText: "a" }, "a")).toBe("none");
  });
  it("reloads silently when changed on disk and not edited here", () => {
    expect(decideExternal({ text: "a", savedText: "a" }, "b")).toBe("reload");
  });
  it("flags a conflict when both sides changed", () => {
    expect(decideExternal({ text: "mine", savedText: "a" }, "theirs")).toBe("conflict");
  });
  it("accepts when both sides already match", () => {
    expect(decideExternal({ text: "same", savedText: "a" }, "same")).toBe("none");
  });
});

describe("nextUntitledName", () => {
  it("numbers new untitled documents", () => {
    expect(nextUntitledName([])).toBe("Untitled.md");
    expect(nextUntitledName(["Untitled.md"])).toBe("Untitled 2.md");
    expect(nextUntitledName(["Untitled.md", "Untitled 2.md"])).toBe("Untitled 3.md");
  });
});
