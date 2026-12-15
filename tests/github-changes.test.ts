import { describe, expect, it } from "vitest";
import { describe as describeChanges, folded, lineDiff, sections, summariseFile } from "../src/github/changes";

describe("a proposal's summary", () => {
  it("splits a note into sections by heading, past front matter and code", () => {
    const md = "---\ntitle: x\n---\nIntro\n\n# Day one\nWalk\n```\n# not a heading\n```\n## Day two\nRest\n## Day two\nAgain";
    expect([...sections(md).keys()]).toEqual(["", "Day one", "Day two", "Day two (2)"]);
    expect(sections(md).get("Day one")).toContain("# not a heading");
  });

  it("says which sections were updated, added and removed", () => {
    const before = "Intro\n# Day one\nWalk\n# Day two\nRest\n# Old\nGone";
    const after = "Intro, now longer\n# Day one\nWalk\n# Day two\nSwim\n# Budget\n£100";
    expect(summariseFile({ path: "p.md", before, after })).toBe("updated the introduction and “Day two”; added “Budget”; removed “Old”");
    expect(summariseFile({ path: "p.md", before: null, after: "x" })).toBe("added this file");
    expect(summariseFile({ path: "p.md", before: "x", after: "x" })).toBe("no changes");
    expect(summariseFile({ path: "p.md", before: "# A\nx", after: "# A\nx\n" })).toBe("small changes");
  });

  it("writes a description listing every file", () => {
    const text = describeChanges([{ path: "plan.md", before: "# A\n1", after: "# A\n2" }, { path: "new.md", before: null, after: "hi" }]);
    expect(text).toBe("Proposed in markdown-flow.\n\nChanges:\n- **plan.md**: updated “A”\n- **new.md**: added this file");
  });
});

describe("the line comparison", () => {
  it("marks lines kept, added and removed", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { kind: "same", text: "a" }, { kind: "add", text: "B" }, { kind: "del", text: "b" }, { kind: "same", text: "c" }, { kind: "add", text: "d" },
    ]);
    expect(lineDiff("same", "same")).toEqual([{ kind: "same", text: "same" }]);
  });

  it("gives up on files too large to compare here", () => {
    const big = (c: string) => Array.from({ length: 2100 }, (_, i) => `${c}${i}`).join("\n");
    expect(lineDiff(big("a"), big("b"))).toBeNull();
  });

  it("folds long runs of unchanged lines", () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");
    const after = before.replace("line 10", "line ten");
    const out = folded(lineDiff(before, after)!, 2);
    expect(out[0]).toEqual({ kind: "gap", count: 8 });
    expect(out.filter((l) => l.kind !== "gap").map((l) => "text" in l && l.text)).toEqual(["line 8", "line 9", "line ten", "line 10", "line 11", "line 12"]);
    expect(out[out.length - 1]).toEqual({ kind: "gap", count: 7 });
  });
});
