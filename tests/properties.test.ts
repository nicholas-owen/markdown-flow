import { describe, expect, it } from "vitest";
import { buildFrontMatter, splitFrontMatter } from "../src/properties/frontMatter";
import { readProperties, removeProperty, renameProperty, setProperty } from "../src/properties/yamlEdit";
import { markdownToHtml } from "../src/export/markdownToHtml";

describe("splitFrontMatter", () => {
  it("separates the block from the body", () => {
    const f = splitFrontMatter("---\ntitle: Hi\ntags: [a, b]\n---\n# Body\n");
    expect(f.yaml).toBe("title: Hi\ntags: [a, b]");
    expect(f.body).toBe("# Body\n");
    expect(f.raw + f.body).toBe("---\ntitle: Hi\ntags: [a, b]\n---\n# Body\n");
  });
  it("handles CRLF and an empty block", () => {
    expect(splitFrontMatter("---\r\na: 1\r\n---\r\ntext").body).toBe("text");
    expect(splitFrontMatter("---\n---\ntext").yaml).toBe("");
  });
  it("is not fooled by horizontal rules", () => {
    const t = "---\n\nHello there\n\n---\nmore";
    expect(splitFrontMatter(t)).toEqual({ raw: "", yaml: null, body: t });
  });
  it("finds nothing in a plain note or when the block is not at the top", () => {
    expect(splitFrontMatter("# T\n\n---\na: 1\n---\n").yaml).toBeNull();
    expect(splitFrontMatter("just text").raw).toBe("");
  });
  it("builds a block back, or none when empty", () => {
    expect(buildFrontMatter("a: 1")).toBe("---\na: 1\n---\n");
    expect(buildFrontMatter("a: 1", "\r\n")).toBe("---\r\na: 1\r\n---\r\n");
    expect(buildFrontMatter("")).toBe("");
  });
});

describe("reading properties", () => {
  it("types each value", () => {
    const r = readProperties("title: Hi\ncount: 3\ndraft: true\ndue: 2026-12-05\ntags:\n  - a\n  - b\nmeta:\n  x: 1\nempty:\n");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const by = Object.fromEntries(r.props.map((p) => [p.key, p]));
    expect(by.title).toMatchObject({ kind: "text", value: "Hi" });
    expect(by.count).toMatchObject({ kind: "number", value: 3 });
    expect(by.draft).toMatchObject({ kind: "checkbox", value: true });
    expect(by.due).toMatchObject({ kind: "date", value: "2026-12-05" });
    expect(by.tags).toMatchObject({ kind: "list", value: ["a", "b"] });
    expect(by.meta.kind).toBe("other");
    expect(by.empty).toMatchObject({ kind: "text", value: "" });
  });
  it("reports invalid YAML instead of throwing", () => {
    expect(readProperties("a: [1, 2").ok).toBe(false);
    expect(readProperties("- just\n- a list").ok).toBe(false);
  });
});

describe("editing properties", () => {
  const src = "# note\ntitle: Hi # keep me\ntags: [a]\n";
  it("changes one value and keeps comments and order", () => {
    const out = setProperty(src, "title", "Hello");
    expect(out).toContain("title: Hello # keep me");
    expect(out.indexOf("title")).toBeLessThan(out.indexOf("tags"));
  });
  it("adds, renames and removes", () => {
    expect(setProperty("a: 1", "b", true)).toBe("a: 1\nb: true");
    expect(setProperty("", "tags", ["x", "y"])).toContain("- x");
    expect(renameProperty("a: 1\nb: 2", "a", "c")).toBe("c: 1\nb: 2");
    expect(renameProperty("a: 1\nb: 2", "a", "b")).toBe("a: 1\nb: 2");
    expect(removeProperty("a: 1\nb: 2", "a")).toBe("b: 2");
    expect(removeProperty("a: 1", "a")).toBe("");
  });
  it("keeps a string that looks like a number as a string", () => {
    const out = setProperty("", "version", "1.0");
    const r = readProperties(out);
    expect(r.ok && r.props[0].value).toBe("1.0");
  });
});

describe("exports", () => {
  it("leave front matter out of the page", async () => {
    const html = await markdownToHtml("---\ntitle: Hi\n---\n# Body\n");
    expect(html).toContain("Body");
    expect(html).not.toContain("title");
  });
});
