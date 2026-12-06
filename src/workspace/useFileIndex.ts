import { useCallback, useEffect, useState } from "react";
import { isTauri, listDir } from "./fs";
import { isRemotePath } from "./backends";
import type { TreeEntry } from "./tree";

/** A repository on GitHub is read file by file over the network, so it gets a smaller cap. */
const MAX_REMOTE_FILES = 300;
const MAX_FILES = 5000;
const MAX_DEPTH = 8;

/** Every Markdown file below `root`, found breadth-first, a few folders at a time. */
export async function indexFolder(root: string): Promise<TreeEntry[]> {
  const files: TreeEntry[] = [];
  const cap = isRemotePath(root) ? MAX_REMOTE_FILES : MAX_FILES;
  let level: string[] = [root];
  for (let depth = 0; depth <= MAX_DEPTH && level.length && files.length < cap; depth++) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 8) {
      const batch = await Promise.all(level.slice(i, i + 8).map((d) => listDir(d).catch(() => [] as TreeEntry[])));
      for (const entries of batch) {
        for (const e of entries) {
          if (e.isDir) next.push(e.path);
          else files.push(e);
        }
      }
    }
    level = next;
  }
  return files.slice(0, cap);
}

/** Path of `p` relative to `root`, with forward slashes, for display. */
export function relativePath(root: string | null, p: string): string {
  if (!root) return p;
  const r = root.replace(/[\\/]+$/, "");
  const rel = p.startsWith(r) ? p.slice(r.length).replace(/^[\\/]+/, "") : p;
  return rel.replace(/\\/g, "/");
}

/** Flat list of the open folder's Markdown files, refreshed when the window regains focus. */
export function useFileIndex(folder: string | null) {
  const [files, setFiles] = useState<TreeEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!folder || !isTauri()) { setFiles([]); return; }
    setLoading(true);
    try { setFiles(await indexFolder(folder)); } catch { setFiles([]); } finally { setLoading(false); }
  }, [folder]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  return { files, loading, refresh };
}
