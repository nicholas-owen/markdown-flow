export interface DiskState {
  /** Text currently open in the editor. */
  text: string;
  /** Text as last read from, or written to, the file. */
  savedText: string;
}

export type ExternalAction = "none" | "reload" | "conflict";

/**
 * Decides what to do when the file's content on disk is `diskText`.
 * - unchanged on disk: nothing
 * - changed on disk, no unsaved edits here: silently reload
 * - changed on disk and edited here too: ask the user
 */
export function decideExternal(doc: DiskState, diskText: string): ExternalAction {
  if (diskText === doc.savedText) return "none";
  if (doc.text === doc.savedText) return "reload";
  if (doc.text === diskText) return "none"; // both sides already agree
  return "conflict";
}

/** "Untitled.md", "Untitled 2.md", ... skipping names already used. */
export function nextUntitledName(used: string[]): string {
  if (!used.includes("Untitled.md")) return "Untitled.md";
  let n = 2;
  while (used.includes(`Untitled ${n}.md`)) n++;
  return `Untitled ${n}.md`;
}
