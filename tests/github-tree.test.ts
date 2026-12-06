import { describe, expect, it } from "vitest";
import { childrenOf, decodeBlob, toRepoTree } from "../src/github/tree";
import { parseRepo } from "../src/components/GithubDialog";

const base = { owner: "o", repo: "r", ref: "main" };
const tree = toRepoTree([
  { path: "README.md", type: "blob", sha: "1" },
  { path: "logo.png", type: "blob", sha: "2" },
  { path: ".github", type: "tree", sha: "3" },
  { path: ".github/ci.md", type: "blob", sha: "4" },
  { path: "docs", type: "tree", sha: "5" },
  { path: "docs/guide.md", type: "blob", sha: "6" },
  { path: "docs/img", type: "tree", sha: "7" },
  { path: "docs/img/a.png", type: "blob", sha: "8" },
  { path: "vendor", type: "commit", sha: "9" },
  { path: "node_modules", type: "tree", sha: "10" },
]);

describe("listing a repository folder", () => {
  it("shows folders first, then Markdown files, hiding the rest", () => {
    const names = childrenOf(tree, base, "").map((e) => e.name);
    expect(names).toEqual(["docs", "README.md"]);
  });

  it("gives each entry a github:// path", () => {
    const e = childrenOf(tree, base, "docs").find((x) => x.name === "guide.md");
    expect(e?.path).toBe("github://o/r@main/docs/guide.md");
    expect(e?.isDir).toBe(false);
  });

  it("only lists direct children", () => {
    expect(childrenOf(tree, base, "docs").map((e) => e.name)).toEqual(["img", "guide.md"]);
  });
});

describe("reading file contents", () => {
  it("decodes base64 with line breaks and UTF-8", () => {
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode("café – ✓")));
    expect(decodeBlob(b64.slice(0, 4) + "\n" + b64.slice(4))).toBe("café – ✓");
  });
});

describe("repository names", () => {
  it("accepts owner/name and github.com addresses", () => {
    expect(parseRepo("nicholas-owen/markdown-flow")).toEqual({ owner: "nicholas-owen", repo: "markdown-flow" });
    expect(parseRepo("https://github.com/o/r.git")).toEqual({ owner: "o", repo: "r" });
    expect(parseRepo(" o/r/ ")).toEqual({ owner: "o", repo: "r" });
  });
  it("rejects anything else", () => {
    expect(parseRepo("justaname")).toBeNull();
    expect(parseRepo("a/b/c")).toBeNull();
  });
});
