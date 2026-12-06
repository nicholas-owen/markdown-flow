import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({ files: {} as Record<string, string> }));

vi.mock("../src/workspace/fs", () => ({
  isTauri: () => true,
  baseName: (p: string) => p.split(/[\\/]/).pop() ?? p,
  readText: async (p: string) => {
    if (!(p in disk.files)) throw new Error("not found");
    return disk.files[p];
  },
  writeText: async (p: string, t: string) => { disk.files[p] = t; },
  pickFilePath: async () => null,
  pickSavePath: async () => null,
  pickFolder: async () => null,
  listDir: async () => [],
  launchFiles: async () => [],
  confirmDiscard: async () => true,
  pickFileWeb: async () => null,
  downloadWeb: () => {},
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
});
