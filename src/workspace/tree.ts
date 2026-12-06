export interface TreeEntry {
  name: string;
  path: string;
  isDir: boolean;
}

export const MD_EXT = /\.(md|markdown|mdx|txt)$/i;
const HIDDEN_DIRS = new Set(["node_modules", "target", "dist", "build", "__pycache__"]);

/** What the explorer shows: folders (minus hidden/build ones) and Markdown-like files. */
export function visibleEntry(name: string, isDir: boolean): boolean {
  if (name.startsWith(".")) return false;
  if (isDir) return !HIDDEN_DIRS.has(name);
  return MD_EXT.test(name);
}

/** Folders first, then files, each alphabetical (case-insensitive, numeric-aware). */
export function sortEntries(entries: TreeEntry[]): TreeEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
  });
}
