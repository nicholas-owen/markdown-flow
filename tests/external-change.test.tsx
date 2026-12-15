import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({
  files: {} as Record<string, string>,
  /** Runs after each read: lets a test change the file between the app's check and its write. */
  afterRead: null as null | ((p: string) => void),
  /** Recovery copies, by tab id: what the app's draft commands would keep on disk. */
  drafts: {} as Record<string, string>,
  remembered: [] as string[],
  /** The answer to the next "are you sure?" question, and the questions asked. */
  confirm: true,
  asked: [] as string[],
}));

vi.mock("../src/workspace/fs", () => ({
  isTauri: () => true,
  baseName: (p: string) => p.split(/[\\/]/).pop() ?? p,
  readText: async (p: string) => {
    if (!(p in disk.files)) throw new Error("not found");
    const text = disk.files[p];
    disk.afterRead?.(p);
    return text;
  },
  // Like the app's save command: with `expected`, refuses to overwrite a file that changed.
  writeText: async (p: string, t: string, expected?: string) => {
    if (expected !== undefined && p in disk.files && disk.files[p] !== expected && disk.files[p] !== t) {
      throw Object.assign(new Error("The file was changed outside the app"), { kind: "conflict" });
    }
    disk.files[p] = t;
  },
  isSaveConflict: (e: unknown) => (e as { kind?: string })?.kind === "conflict",
  pickFilePath: async () => null,
  pickSavePath: async () => null,
  pickFolder: async () => null,
  listDir: async () => [],
  launchFiles: async () => [],
  onLaunchFiles: async () => () => {},
  confirmDiscard: async () => true,
  confirmAsk: async (message: string) => { disk.asked.push(message); return disk.confirm; },
  pickFileWeb: async () => null,
  downloadWeb: () => {},
  rememberAccess: async (p: string) => { disk.remembered.push(p); },
  drafts: {
    save: async (id: string, text: string) => { disk.drafts[id] = text; },
    load: async (id: string) => disk.drafts[id] ?? null,
    keep: async (ids: string[]) => { for (const id of Object.keys(disk.drafts)) if (!ids.includes(id)) delete disk.drafts[id]; },
    clear: async () => { disk.drafts = {}; },
  },
}));

import { useWorkspace } from "../src/workspace/useWorkspace";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Ws = ReturnType<typeof useWorkspace>;
let ws: Ws;
let root: ReturnType<typeof createRoot>;

function Probe() {
  ws = useWorkspace();
  return null;
}

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(async () => {
  localStorage.clear();
  disk.files = { "C:\\notes\\a.md": "original" };
  disk.afterRead = null;
  disk.drafts = {};
  disk.remembered = [];
  disk.confirm = true;
  disk.asked = [];
  root = createRoot(document.createElement("div"));
  await act(async () => { root.render(createElement(Probe)); });
  await tick();
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
});

const doc = () => ws.docs.find((d) => d.path === "C:\\notes\\a.md")!;

describe("external change handling in the workspace", () => {
  it("reloads silently when the file changed on disk and there are no unsaved edits", async () => {
    await act(async () => { await ws.openPath("C:\\notes\\a.md"); });
    disk.files["C:\\notes\\a.md"] = "changed elsewhere";
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await tick();
    expect(doc().text).toBe("changed elsewhere");
    expect(doc().conflict).toBeNull();
  });

  it("shows a conflict when it changed on disk AND has unsaved edits (autosave off)", async () => {
    await act(async () => { await ws.openPath("C:\\notes\\a.md"); });
    await act(async () => { ws.setAutosave(false); });
    await act(async () => { ws.setText(doc().id, "my unsaved edit"); });
    disk.files["C:\\notes\\a.md"] = "changed elsewhere";
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await tick();
    expect(doc().text).toBe("my unsaved edit");
    expect(doc().conflict).toEqual({ diskText: "changed elsewhere" });
  });

  it("autosave off really does not write the file", async () => {
    await act(async () => { await ws.openPath("C:\\notes\\a.md"); });
    await act(async () => { ws.setAutosave(false); });
    await act(async () => { ws.setText(doc().id, "my unsaved edit"); });
    await tick(1300);
    expect(disk.files["C:\\notes\\a.md"]).toBe("original");
  });

  // The window is never refocused here: the check has to happen at the moment of saving.
  const PATH = "C:\\notes\\a.md";
  const editAfterOutsideChange = async () => {
    await act(async () => { await ws.openPath(PATH); });
    disk.files[PATH] = "changed elsewhere";
    await act(async () => { ws.setText(doc().id, "my edit"); });
  };

  it("autosave does not overwrite a file that changed on disk", async () => {
    await editAfterOutsideChange();
    await tick(1300);
    expect(disk.files[PATH]).toBe("changed elsewhere");
    expect(doc().conflict).toEqual({ diskText: "changed elsewhere" });
    expect(doc().text).toBe("my edit");
  });

  it("Save does not overwrite it either, until you choose to keep yours", async () => {
    await act(async () => { ws.setAutosave(false); });
    await editAfterOutsideChange();
    let ok = true;
    await act(async () => { ok = await ws.save(doc().id); });
    expect(ok).toBe(false);
    expect(disk.files[PATH]).toBe("changed elsewhere");
    await act(async () => { ws.resolveConflict(doc().id, "keep"); });
    await act(async () => { await ws.save(doc().id); });
    expect(disk.files[PATH]).toBe("my edit");
  });

  it("closing the tab keeps it open when it cannot be saved safely", async () => {
    await editAfterOutsideChange();
    await act(async () => { await ws.closeDoc(doc().id); });
    expect(disk.files[PATH]).toBe("changed elsewhere");
    expect(doc()?.text).toBe("my edit");
  });

  it("autosave still writes when only this app changed the file", async () => {
    await act(async () => { await ws.openPath(PATH); });
    await act(async () => { ws.setText(doc().id, "first"); });
    await tick(1300);
    await act(async () => { ws.setText(doc().id, "second"); });
    await tick(1300);
    expect(disk.files[PATH]).toBe("second");
    expect(doc().conflict).toBeNull();
  });

  // The app checks the file, then writes it. Another program can change it in between; the
  // save command checks again at the moment of writing, so that change is not lost.
  const changeRightAfterTheCheck = () => {
    disk.afterRead = (p) => {
      disk.afterRead = null;
      disk.files[p] = "changed in between";
    };
  };

  it("Save does not overwrite a change made between its check and its write", async () => {
    await act(async () => { ws.setAutosave(false); });
    await act(async () => { await ws.openPath(PATH); });
    await act(async () => { ws.setText(doc().id, "my edit"); });
    changeRightAfterTheCheck();
    let ok = true;
    await act(async () => { ok = await ws.save(doc().id); });
    expect(ok).toBe(false);
    expect(disk.files[PATH]).toBe("changed in between");
    expect(doc().conflict).toEqual({ diskText: "changed in between" });
    expect(doc().text).toBe("my edit");
  });

  it("autosave does not overwrite it either", async () => {
    await act(async () => { await ws.openPath(PATH); });
    await act(async () => { ws.setText(doc().id, "my edit"); });
    changeRightAfterTheCheck();
    await tick(1300);
    expect(disk.files[PATH]).toBe("changed in between");
    expect(doc().conflict).toEqual({ diskText: "changed in between" });
  });
});

describe("crash recovery and remembered access", () => {
  const PATH = "C:\\notes\\a.md";
  const session = () => JSON.parse(localStorage.getItem("mf-session") ?? "null");
  /** Waits (up to ~3 s) for the session and drafts to be written: timing varies under load. */
  const until = async (check: () => void) => {
    for (let i = 0; i < 60; i++) {
      try { check(); return; } catch { await tick(50); }
    }
    check();
  };

  it("keeps unsaved text in a draft file, never in the page's storage", async () => {
    await act(async () => { await ws.openPath(PATH); });
    await act(async () => { ws.setAutosave(false); });
    await act(async () => { ws.setText(doc().id, "secret unsaved words"); });
    await until(() => {
      expect(Object.values(disk.drafts)).toEqual(["secret unsaved words"]);
      expect(session().tabs[0]).toMatchObject({ path: PATH, draftId: doc().id });
    });
    expect(localStorage.getItem("mf-session")).not.toContain("secret");
  });

  it("deletes the draft once the tab is saved", async () => {
    await act(async () => { await ws.openPath(PATH); });
    await act(async () => { ws.setAutosave(false); });
    await act(async () => { ws.setText(doc().id, "edit"); });
    await until(() => expect(Object.keys(disk.drafts)).toHaveLength(1));
    await act(async () => { await ws.save(doc().id); });
    await until(() => expect(disk.drafts).toEqual({}));
  });

  it("keeps no drafts when recovery is turned off, and deletes those it had", async () => {
    await act(async () => { await ws.openPath(PATH); });
    await act(async () => { ws.setAutosave(false); });
    await act(async () => { ws.setText(doc().id, "edit"); });
    await until(() => expect(Object.keys(disk.drafts)).toHaveLength(1));
    await act(async () => { ws.setRecovery(false); });
    await act(async () => { ws.setText(doc().id, "more"); });
    await until(() => {
      expect(disk.drafts).toEqual({});
      expect(session().tabs[0].draftId).toBeNull();
    });
  });

  it("remembers a file the user opened", async () => {
    await act(async () => { await ws.openPath(PATH); });
    expect(disk.remembered).toContain(PATH);
  });

  it("restores a draft, and moves an old inline draft out of the page's storage", async () => {
    await act(async () => { root.unmount(); });
    localStorage.setItem("mf-session", JSON.stringify({ folder: null, active: 0, tabs: [
      { path: PATH, name: "a.md", draft: "old inline draft" },
    ] }));
    root = createRoot(document.createElement("div"));
    await act(async () => { root.render(createElement(Probe)); });
    await until(() => {
      expect(doc().text).toBe("old inline draft");
      expect(Object.values(disk.drafts)).toEqual(["old inline draft"]);
      expect(localStorage.getItem("mf-session")).not.toContain("old inline draft");
    });
    expect(doc().savedText).toBe("original");
  });
});

describe("switching a tab to another version of its file", () => {
  const OTHER = "C:\\notes\\b.md";

  it("moves the tab itself, with the other version's text", async () => {
    disk.files[OTHER] = "the main version";
    await act(async () => { await ws.openPath("C:\\notes\\a.md"); });
    const id = doc().id;
    const before = ws.docs.length;
    await act(async () => { await ws.switchVersion(id, OTHER); });
    const moved = ws.docs.find((d) => d.id === id)!;
    expect([moved.path, moved.text, moved.savedText]).toEqual([OTHER, "the main version", "the main version"]);
    expect(ws.docs.length).toBe(before);
    expect(disk.asked).toEqual([]);
  });

  it("asks before dropping unsaved edits, and keeps them if the answer is no", async () => {
    disk.files[OTHER] = "the main version";
    await act(async () => { await ws.openPath("C:\\notes\\a.md"); });
    await act(async () => { ws.setAutosave(false); });
    const id = doc().id;
    await act(async () => { ws.setText(id, "my unsaved edit"); });
    disk.confirm = false;
    await act(async () => { await ws.switchVersion(id, OTHER); });
    expect(disk.asked).toHaveLength(1);
    expect(ws.docs.find((d) => d.id === id)).toMatchObject({ path: "C:\\notes\\a.md", text: "my unsaved edit" });
    disk.confirm = true;
    await act(async () => { await ws.switchVersion(id, OTHER); });
    expect(ws.docs.find((d) => d.id === id)).toMatchObject({ path: OTHER, text: "the main version" });
  });

  it("goes to the other version's tab if it's already open, closing this one", async () => {
    disk.files[OTHER] = "the main version";
    await act(async () => { await ws.openPath(OTHER); });
    await act(async () => { await ws.openPath("C:\\notes\\a.md"); });
    const id = doc().id;
    const count = ws.docs.length;
    await act(async () => { await ws.switchVersion(id, OTHER); });
    expect(ws.docs.length).toBe(count - 1);
    expect(ws.active.path).toBe(OTHER);
  });
});
