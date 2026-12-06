import { describe, expect, it } from "vitest";
import { countWords, formatDuration, progress, readNumber } from "../src/focus/helpers";

describe("countWords", () => {
  it("counts words and ignores bare markdown markers", () => {
    expect(countWords("# Title\n\nHello **bold** world")).toBe(4);
    expect(countWords("- one\n- two\n---\n")).toBe(2);
    expect(countWords("")).toBe(0);
    expect(countWords("   \n\n  ")).toBe(0);
  });
  it("counts non-latin words", () => {
    expect(countWords("café naïve 流 水")).toBe(4);
  });
});

describe("formatDuration", () => {
  it("formats minutes and seconds", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(42)).toBe("0:42");
    expect(formatDuration(600)).toBe("10:00");
  });
  it("adds hours when needed and never goes negative", () => {
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(-5)).toBe("0:00");
  });
});

describe("progress", () => {
  it("is a fraction of the goal, capped at 1", () => {
    expect(progress(500, 2000)).toBe(0.25);
    expect(progress(3000, 2000)).toBe(1);
    expect(progress(10, 0)).toBe(0);
  });
});

describe("readNumber", () => {
  it("accepts whole numbers in range, else the fallback", () => {
    expect(readNumber("2500", 1000)).toBe(2500);
    expect(readNumber(null, 1000)).toBe(1000);
    expect(readNumber("abc", 1000)).toBe(1000);
    expect(readNumber("-4", 1000)).toBe(1000);
    expect(readNumber("12.5", 1000)).toBe(1000);
  });
});
