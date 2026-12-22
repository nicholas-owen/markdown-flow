import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { sourceWords } from "../src/spelling/sourceSpelling";
import { plainWord, wordsIn } from "../src/spelling/words";

const words = (text: string) => wordsIn(text).map((w) => w.word);

describe("words worth checking", () => {
  it("gives each word with its place", () => {
    expect(wordsIn("The  cat’s toy.")).toEqual([
      { word: "The", from: 0, to: 3 }, { word: "cat’s", from: 5, to: 10 }, { word: "toy", from: 11, to: 14 },
    ]);
    expect(words("'quoted' and dogs' naïve")).toEqual(["quoted", "and", "dogs", "naïve"]);
    expect(plainWord("don’t")).toBe("don't");
  });
  it("leaves out addresses, file names, tags and people", () => {
    expect(words("see https://exampel.com/teh and www.foo.org or me@exampel.com ok")).toEqual(["see", "and", "or", "ok"]);
    expect(words("open notes.md in C:\\Usrs\\nik or src/edtor/main now")).toEqual(["open", "in", "or", "now"]);
    expect(words("ask @nikc about #projct today &nbsp; done[^fotnote]")).toEqual(["ask", "about", "today", "done"]);
  });
  it("leaves out names in code style, initials, single letters and other alphabets", () => {
    expect(words("file_nmae h264 NASA PDFs iPhone camelCase a I привет 日本語 plain")).toEqual(["plain"]);
  });
  it("still checks both halves of either/or and hyphenated words", () => {
    expect(words("and/or well-knwon non-stick")).toEqual(["and", "or", "well", "knwon", "stick"]);
  });
});

describe("words in Markdown source", () => {
  const source = (doc: string) => {
    const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
    ensureSyntaxTree(state, doc.length, 5000);
    const found = sourceWords(state, 0, doc.length);
    for (const w of found) expect(doc.slice(w.from, w.to)).toBe(w.word);
    return found.map((w) => w.word);
  };
  it("skips code, link addresses, wiki links and comments, but not link text", () => {
    expect(source("Use `cdoe` here\n\n```js\nconst teh = 1\n```\n\n[link txet](http://a.b/adres) [[Nte name]] <!-- mf-note: hiden --> end"))
      .toEqual(["Use", "here", "link", "txet", "end"]);
  });
  it("skips front matter and maths, but not prices", () => {
    expect(source("---\ntitel: Foo\n---\n\nText $\\alhpa$ more\n\n$$\n\\bta\n$$\n\ncosts $5 or $10 last")).toEqual(["Text", "more", "costs", "or", "last"]);
  });
  it("checks words touching a tag or footnote, but not ones joined to code", () => {
    expect(source("one <b>bld</b> `Map`ping nte[^1]")).toEqual(["one", "bld", "nte"]);
  });
  it("is not confused by $$ inside code", () => {
    expect(source("```sh\necho $$\n```\n\nafter words")).toEqual(["after", "words"]);
  });
  it("reads words inside headings, lists, tables and bold", () => {
    expect(source("# Big hed\n\n- [x] itme **bld**\n\n| one | tow |\n| --- | --- |\n| in | cel |")).toEqual(["Big", "hed", "itme", "bld", "one", "tow", "in", "cel"]);
  });
});
