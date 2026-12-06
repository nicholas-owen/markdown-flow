import { describe, expect, it, vi } from "vitest";
import { backendFor, formatGithubPath, isRemotePath, parseGithubPath, registerBackend, schemeOf } from "../src/workspace/backends";
import { baseName, listDir, readText, writeText } from "../src/workspace/fs";

describe("remote paths", () => {
  it("tells local paths from remote ones", () => {
    expect(schemeOf("C:\notes\a.md")).toBeNull();
    expect(schemeOf("/home/me/a.md")).toBeNull();
    expect(isRemotePath("github://o/r@main/a.md")).toBe(true);
  });

  it("round-trips a GitHub path", () => {
    const p = { owner: "nicholas-owen", repo: "markdown-flow", ref: "main", path: "docs/guide.md" };
    const s = formatGithubPath(p);
    expect(s).toBe("github://nicholas-owen/markdown-flow@main/docs/guide.md");
    expect(parseGithubPath(s)).toEqual(p);
  });

  it("handles the repository root", () => {
    const s = formatGithubPath({ owner: "o", repo: "r", ref: "dev", path: "" });
    expect(s).toBe("github://o/r@dev");
    expect(parseGithubPath(s)).toEqual({ owner: "o", repo: "r", ref: "dev", path: "" });
  });

  it("rejects what is not a GitHub path", () => {
    expect(parseGithubPath("C:\a.md")).toBeNull();
    expect(parseGithubPath("github://owner-only")).toBeNull();
  });

  it("names a remote file by its last part", () => {
    expect(baseName("github://o/r@main/docs/guide.md")).toBe("guide.md");
  });
});

describe("file back ends", () => {
  it("sends remote paths to the registered back end", async () => {
    const be = {
      readText: vi.fn(async () => "hello"),
      writeText: vi.fn(async () => {}),
      listDir: vi.fn(async () => []),
    };
    registerBackend("mem", be);
    expect(await readText("mem://x/a.md")).toBe("hello");
    await writeText("mem://x/a.md", "new");
    await listDir("mem://x");
    expect(be.readText).toHaveBeenCalledWith("mem://x/a.md");
    expect(be.writeText).toHaveBeenCalledWith("mem://x/a.md", "new");
    expect(be.listDir).toHaveBeenCalledWith("mem://x");
  });

  it("leaves local paths alone and fails clearly for an unknown scheme", () => {
    expect(backendFor("C:\a.md")).toBeNull();
    expect(() => backendFor("nope://x")).toThrow(/nope/);
  });
});
