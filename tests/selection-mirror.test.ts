import { describe, expect, it } from "vitest";
import { findNear, plainWithMap } from "../src/editor/selectionMirror";

const plain = (s: string) => plainWithMap(s).plain;

describe("plainWithMap", () => {
  it("drops emphasis, code and heading markers and all whitespace", () => {
    expect(plain("## A **bold** and *italic* `code`")).toBe("Aboldanditaliccode");
  });
  it("keeps only the text of links and images", () => {
    expect(plain("See [the docs](https://x.dev/a_b) now")).toBe("Seethedocsnow");
    expect(plain("![a cat](cat.png)")).toBe("acat");
  });
  it("drops list, task and quote markers, including nested", () => {
    expect(plain("- [x] done")).toBe("done");
    expect(plain("1. first")).toBe("first");
    expect(plain("> > quoted")).toBe("quoted");
    expect(plain("  - nested")).toBe("nested");
  });
  it("keeps underscores inside words and escaped characters", () => {
    expect(plain("snake_case and _em_")).toBe("snake_caseandem");
    expect(plain("price \\*not bold\\*")).toBe("price*notbold*");
  });
  it("skips code fences and table rules but keeps the rest", () => {
    expect(plain("```ts\nlet x\n```")).toBe("letx");
    expect(plain("| A | B |\n| - | - |\n| 1 | 2 |")).toBe("AB12");
  });
  it("maps each plain character back to its place in the source", () => {
    const src = "a **bc** d";
    const { plain: p, map } = plainWithMap(src);
    expect(p).toBe("abcd");
    expect(map.map((i) => src[i]).join("")).toBe("abcd");
    expect(map).toEqual([0, 4, 5, 9]);
  });
  it("tracks positions across lines", () => {
    const src = "# T\n\nhello *w*";
    const { plain: p, map } = plainWithMap(src);
    expect(p).toBe("Thellow");
    expect(map.map((i) => src[i]).join("")).toBe("Thellow");
  });
});

describe("findNear", () => {
  it("finds the only occurrence", () => {
    expect(findNear("abcdef", "cd", 0)).toBe(2);
  });
  it("picks the occurrence closest to the expected position", () => {
    const hay = "foo".padEnd(10, "x") + "foo" + "y".repeat(10) + "foo";
    expect(findNear(hay, "foo", 0.0)).toBe(0);
    expect(findNear(hay, "foo", 0.5)).toBe(10);
    expect(findNear(hay, "foo", 1.0)).toBe(hay.length - 3);
  });
  it("returns -1 when absent or empty", () => {
    expect(findNear("abc", "z", 0.5)).toBe(-1);
    expect(findNear("abc", "", 0.5)).toBe(-1);
  });
});
