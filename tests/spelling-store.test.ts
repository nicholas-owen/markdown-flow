import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addWord, checkWord, defaultChoice, ignoreWord, isMisspelt, onSpellingChange, removeWord, setSpellingBackend,
  setSpellingChoice, spellingOn, suggestions, systemSpelling, type SpellingBackend,
} from "../src/spelling/spelling";

let list: string[];
const backend = {
  check: vi.fn(async (language: string, words: string[]) => words.filter((w) => w === "teh" || w === "Milkdown" || w === "dont" || (language === "en-GB" && w === "color"))),
  suggest: vi.fn(async () => ["don't"]),
  words: vi.fn(async () => list),
  add: vi.fn(async (w: string) => (list = [...list, w])),
  remove: vi.fn(async (w: string) => (list = list.filter((x) => x !== w))),
} satisfies SpellingBackend;
const settle = () => new Promise((r) => setTimeout(r, 60));

beforeEach(() => { list = []; vi.clearAllMocks(); setSpellingBackend(backend); setSpellingChoice("en-GB"); });
afterEach(() => { vi.restoreAllMocks(); setSpellingBackend(null); });

describe("the spelling store", () => {
  it("looks a word up once, and tells the editors when the answer is in", async () => {
    const redraw = vi.fn();
    const stop = onSpellingChange(redraw);
    expect(isMisspelt("teh")).toBe(false);
    isMisspelt("the"); isMisspelt("teh");
    await settle();
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(isMisspelt("teh")).toBe(true);
    expect(isMisspelt("the")).toBe(false);
    await settle();
    expect(backend.check).toHaveBeenCalledTimes(1);
    expect(backend.check).toHaveBeenCalledWith("en-GB", ["teh", "the"]);
    stop();
  });
  it("starts afresh in another language", async () => {
    isMisspelt("color"); await settle();
    expect(isMisspelt("color")).toBe(true);
    setSpellingChoice("en-US");
    isMisspelt("color"); await settle();
    expect(isMisspelt("color")).toBe(false);
  });
  it("accepts added words, with their capitals and possessives, until they are removed", async () => {
    isMisspelt("Milkdown"); await settle();
    await addWord("Milkdown");
    expect(isMisspelt("Milkdown")).toBe(false);
    expect(await checkWord("Milkdown’s")).toBe(false);
    await removeWord("Milkdown");
    expect(isMisspelt("Milkdown")).toBe(true);
  });
  it("ignores a word for now, without saving it", async () => {
    isMisspelt("teh"); await settle();
    ignoreWord("teh");
    expect(isMisspelt("teh")).toBe(false);
    expect(await checkWord("Teh")).toBe(false);
    expect(backend.add).not.toHaveBeenCalled();
  });
  it("keeps the kind of apostrophe the word had", async () => {
    expect(await suggestions("dont")).toEqual(["don't"]);
    expect(await suggestions("do’nt")).toEqual(["don’t"]);
  });
  it("asks nothing when off, or left to the system", async () => {
    for (const choice of ["off", "system"] as const) {
      setSpellingChoice(choice);
      expect(spellingOn()).toBe(false);
      expect(systemSpelling()).toBe(choice === "system");
      isMisspelt("teh");
      expect(await checkWord("teh")).toBe(false);
    }
    await settle();
    expect(backend.check).not.toHaveBeenCalled();
  });
  it("shows no underlines, and throws nothing, when the back end fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    backend.check.mockRejectedValueOnce(new Error("no"));
    isMisspelt("teh"); await settle();
    expect(isMisspelt("teh")).toBe(false);
    await settle(); // asked again, and answered
    expect(isMisspelt("teh")).toBe(true);
  });
  it("starts with the system's English, or the system's own checker without any", () => {
    expect(defaultChoice(["en-US", "en"])).toBe("en-US");
    expect(defaultChoice(["fr-FR", "en-AU"])).toBe("en-GB");
    expect(defaultChoice(["en"])).toBe("en-GB");
    expect(defaultChoice(["de-DE"])).toBe("system");
  });
});
