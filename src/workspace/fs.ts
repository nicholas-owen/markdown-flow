import { TreeEntry, sortEntries, visibleEntry } from "./tree";
import { backendFor } from "./backends";
import { requestConfirm } from "../ui/confirmStore";

/** True inside the desktop app; false in a plain browser (dev preview). */
export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

export async function readText(path: string): Promise<string> {
  const remote = backendFor(path);
  if (remote) return remote.readText(path);
  const { readTextFile } = await import("@tauri-apps/plugin-fs");
  return readTextFile(path);
}

export async function writeText(path: string, text: string): Promise<void> {
  const remote = backendFor(path);
  if (remote) return remote.writeText(path, text);
  const { writeTextFile } = await import("@tauri-apps/plugin-fs");
  await writeTextFile(path, text);
}

export async function pickFilePath(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const p = await open({
    multiple: false,
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdx", "txt"] }],
  });
  return typeof p === "string" ? p : null;
}

export async function pickSavePath(
  defaultPath: string,
  filters: { name: string; extensions: string[] }[] = [{ name: "Markdown", extensions: ["md"] }],
): Promise<string | null> {
  const { save } = await import("@tauri-apps/plugin-dialog");
  return (await save({ defaultPath, filters })) ?? null;
}

/** Folder picker. `recursive` lets the app read everything below the chosen folder. */
export async function pickFolder(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const p = await open({ directory: true, multiple: false, recursive: true });
  return typeof p === "string" ? p : null;
}

export async function listDir(dir: string): Promise<TreeEntry[]> {
  const remote = backendFor(dir);
  if (remote) return remote.listDir(dir);
  const { readDir } = await import("@tauri-apps/plugin-fs");
  const { join } = await import("@tauri-apps/api/path");
  const raw = await readDir(dir);
  const entries: TreeEntry[] = [];
  for (const e of raw) {
    if (!visibleEntry(e.name, e.isDirectory)) continue;
    entries.push({ name: e.name, path: await join(dir, e.name), isDir: e.isDirectory });
  }
  return sortEntries(entries);
}

/** Markdown files passed on the command line (double-click / "Open with"). */
export async function launchFiles(): Promise<string[]> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string[]>("launch_files");
}

export const confirmDiscard = (message: string): Promise<boolean> =>
  requestConfirm({ title: "Unsaved changes", message, okLabel: "Discard" });

/** A yes/no question with its own button labels. */
export const confirmAsk = (message: string, title: string, okLabel: string, cancelLabel = "Cancel"): Promise<boolean> =>
  requestConfirm({ title, message, okLabel, cancelLabel });

/** Browser-only fallback for opening a file. */
export function pickFileWeb(): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".md,.markdown,.mdx,.txt";
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, text: await f.text() } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function downloadWeb(name: string, text: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Open a web address in the user's default browser (never inside the app window). */
export async function openExternal(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  if (isTauri()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
