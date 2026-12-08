import { beforeEach, describe, expect, it } from "vitest";
import { loadScores, placeFor, recordScore } from "../src/fx/scores";
import { Over, pressKey } from "../src/fx/gameOver";

beforeEach(() => localStorage.clear());

describe("high scores", () => {
  it("keeps the five best with their initials, highest first", () => {
    [300, 50, 900, 200, 1200, 100, 700].forEach((s) => recordScore(s, "ABC"));
    expect(loadScores().map((e) => e.score)).toEqual([1200, 900, 700, 300, 200]);
    expect(loadScores()[0].name).toBe("ABC");
    expect(placeFor(loadScores(), 100)).toBe(-1);
    expect(placeFor(loadScores(), 900)).toBe(2);
  });

  it("reads scores saved before there were initials", () => {
    localStorage.setItem("mf-blaster-scores", "[500, 200]");
    expect(loadScores()).toEqual([{ name: "---", score: 500 }, { name: "---", score: 200 }]);
  });

  it("ignores a game with no points, and unreadable storage", () => {
    recordScore(0);
    expect(loadScores()).toEqual([]);
    localStorage.setItem("mf-blaster-scores", "not json");
    expect(loadScores()).toEqual([]);
  });
});

describe("game over keys", () => {
  const type = (over: Over, ...keys: string[]) => keys.reduce((o, k) => pressKey(o, k).over, over);
  const fresh = { name: "", entering: true };

  it("takes three letters as capitals, with Backspace", () => {
    expect(type(fresh, "a", "b", "Backspace", "c", "d", "e").name).toBe("ACD");
  });

  it("saves on Enter, then takes no more letters", () => {
    const first = type(fresh, "n", "o");
    expect(pressKey(first, "Enter").act).toBe("save");
    expect(type(first, "Enter", "x").name).toBe("NO");
  });

  it("restarts on Space and leaves other keys alone", () => {
    expect(pressKey(fresh, " ").act).toBe("restart");
    expect(pressKey(fresh, "Escape").used).toBe(false);
    expect(pressKey(fresh, "F1").used).toBe(false);
  });
});
