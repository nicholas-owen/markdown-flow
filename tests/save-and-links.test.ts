import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ list: [] as { cmd: string; args: Record<string, unknown> }[], reply: null as unknown, fail: null as unknown }));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.list.push({ cmd, args });
    if (calls.fail !== null) throw calls.fail;
    return calls.reply;
  },
}));

import { SaveError, isSaveConflict, openExternal, writeText } from "../src/workspace/fs";

beforeEach(() => {
  calls.list = [];
  calls.reply = null;
  calls.fail = null;
  (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {};
});
afterEach(() => {
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe("saving goes through the app's own save command", () => {
  it("sends the text and what was last read from the file", async () => {
    await writeText("C:\\notes\\a.md", "new", "old");
    expect(calls.list).toEqual([{ cmd: "save_document", args: { path: "C:\\notes\\a.md", text: "new", expected: "old" } }]);
  });

  it("sends no expectation for Save as and exports", async () => {
    await writeText("C:\\notes\\a.html", "<p>x</p>");
    expect(calls.list[0].args.expected).toBeNull();
  });

  it("reports a file changed on disk as a conflict", async () => {
    calls.fail = { kind: "conflict", message: "The file was changed outside the app" };
    const e = await writeText("C:\\notes\\a.md", "new", "old").catch((x) => x);
    expect(e).toBeInstanceOf(SaveError);
    expect(isSaveConflict(e)).toBe(true);
    expect(e.message).toBe("The file was changed outside the app");
  });

  it("reports a refused file as refused, not as a conflict", async () => {
    calls.fail = { kind: "refused", message: "markdown-flow does not save inside .git folders" };
    const e = await writeText("C:\\repo\\.git\\x.md", "x").catch((x) => x);
    expect(e.kind).toBe("refused");
    expect(isSaveConflict(e)).toBe(false);
  });

  it("turns any other failure into an error with a message", async () => {
    calls.fail = "disk full";
    const e = await writeText("C:\\notes\\a.md", "x").catch((x) => x);
    expect(e).toBeInstanceOf(SaveError);
    expect(e.kind).toBe("io");
    expect(e.message).toBe("disk full");
  });

  it("no longer uses the file-system plugin's own write", async () => {
    const src = (await import("node:fs")).readFileSync("src/workspace/fs.ts", "utf8");
    expect(src).not.toMatch(/writeTextFile|writeFile\(/);
  });
});

describe("links open through the app's own command, which asks first", () => {
  it("asks Rust to open web links", async () => {
    calls.reply = true;
    await openExternal("https://example.com/a");
    expect(calls.list).toEqual([{ cmd: "open_link", args: { url: "https://example.com/a" } }]);
  });

  it("never passes anything but a web address", async () => {
    for (const u of ["javascript:alert(1)", "file:///C:/x", "data:text/html,x", "ms-settings:"]) await openExternal(u);
    expect(calls.list).toEqual([]);
  });
});
