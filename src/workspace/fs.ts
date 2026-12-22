import { TreeEntry, sortEntries, visibleEntry } from "./tree";
import { backendFor } from "./backends";
import { requestConfirm } from "../ui/confirmStore";

/** True inside the desktop app; false in a plain browser (dev preview). */
export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** The app's own back-end commands (src-tauri/src), loaded only in the desktop app. */
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

/**
 * A read or save that did not happen, and why: the file changed on disk, the app may not
 * read or write it, it is too large, or the system failed.
 */
export class SaveError extends Error {
  constructor(public kind: "conflict" | "refused" | "too_large" | "io", message: string) {
    super(message);
    this.name = "SaveError";
  }
}

const KINDS = ["conflict", "refused", "too_large", "io"] as const;

/** The back end's `{ kind, message }` (or a plain string) as a SaveError. */
function fileError(e: unknown): SaveError {
  const err = e as { kind?: string; message?: string } | string;
  if (typeof err === "object" && err && KINDS.includes(err.kind as (typeof KINDS)[number])) {
    return new SaveError(err.kind as SaveError["kind"], err.message ?? "The file could not be used");
  }
  return new SaveError("io", typeof err === "string" ? err : String(e));
}

/**
 * Reads a note. Local files go through the app's own read command: only notes, outside
 * version-control and settings folders, inside what the user opened, and up to 20 MB.
 */
export async function readText(path: string): Promise<string> {
  const remote = backendFor(path);
  if (remote) return remote.readText(path);
  try {
    return await call<string>("read_document", { path });
  } catch (e) {
    throw fileError(e);
  }
}

/** True if a save failed because the file changed on disk since it was read. */
export const isSaveConflict = (e: unknown) => e instanceof SaveError && e.kind === "conflict";

/**
 * Saves a file. Local files go through the app's own save command, which writes atomically,
 * and only notes and exports, outside version-control and settings folders.
 *
 * `expected` is the text last read from the file. If the file holds something else now, the
 * save is refused with a "conflict" SaveError instead of overwriting the other change. Leave
 * it out when the user has just picked the file in a save dialog.
 */
export async function writeText(path: string, text: string, expected?: string): Promise<void> {
  const remote = backendFor(path);
  if (remote) return remote.writeText(path, text);
  try {
    await call("save_document", { path, text, expected: expected ?? null });
  } catch (e) {
    throw fileError(e);
  }
}

/** A remembered folder or file (src-tauri/src/access.rs). */
export interface RememberedAccess { path: string; folder: boolean; used: number }

/**
 * Keeps a local file or folder the user opened available after a restart. The list is short
 * and expires; the back end only accepts what is already open to the app.
 */
export async function rememberAccess(path: string): Promise<void> {
  if (!isTauri() || backendFor(path)) return;
  try { await call("remember_access", { path }); } catch { /* not open to the app: nothing to remember */ }
}

export const rememberedAccess = (): Promise<RememberedAccess[]> =>
  isTauri() ? call<RememberedAccess[]>("remembered_access") : Promise.resolve([]);

/** Forgets every remembered folder and file; access ends when the app next starts. */
export const forgetAccess = (): Promise<void> => call("forget_access");

/** Crash-recovery copies of unsaved tabs (src-tauri/src/drafts.rs). */
export const drafts = {
  save: (id: string, text: string) => call<void>("draft_save", { id, text }),
  load: (id: string) => call<string | null>("draft_load", { id }),
  keep: (ids: string[]) => call<void>("drafts_keep", { ids }),
  clear: () => call<void>("drafts_clear"),
};

/** The spelling checker and the words the user has added (src-tauri/src/spelling.rs). */
export const spellingCalls = {
  check: (language: string, words: string[]) => call<string[]>("spell_check", { language, words }),
  suggest: (language: string, word: string) => call<string[]>("spell_suggest", { language, word }),
  words: () => call<string[]>("spell_words"),
  add: (word: string) => call<string[]>("spell_add_word", { word }),
  remove: (word: string) => call<string[]>("spell_remove_word", { word }),
};

/** A web picture the user asked to see, fetched by the back end, as a data: URL. */
export const fetchImage = (url: string) => call<string>("fetch_image", { url });

/** A picture from inside an opened folder, as a data: URL. */
export const readImage = (path: string) => call<string>("read_image", { path });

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

/** Markdown files to open: from the command line (double-click / "Open with"), then any
 *  sent by a later launch. Each is handed over once. */
export async function launchFiles(): Promise<string[]> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string[]>("launch_files");
}

/** Calls `onFiles` whenever another launch (a note double-clicked while the app is running)
 *  sends notes to open. Returns a function that stops listening. */
export async function onLaunchFiles(onFiles: () => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen("open-files", onFiles);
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

/**
 * Open a web address in the user's default browser (never inside the app window). In the
 * desktop app the user is first shown the address and asked (src-tauri/src/links.rs), apart
 * from GitHub's sign-in page.
 */
export async function openExternal(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  if (isTauri()) {
    await call<boolean>("open_link", { url });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** Names the window, in its title bar, the taskbar and when switching windows. */
export async function setWindowTitle(title: string): Promise<void> {
  document.title = title;
  if (!isTauri()) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setTitle(title);
  } catch { /* the title is a nicety: never let it get in the way */ }
}
