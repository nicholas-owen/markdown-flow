import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { isTauri, listDir } from "../workspace/fs";
import { folderName } from "../github/where";
import type { TreeEntry } from "../workspace/tree";

interface Props {
  folder: string | null;
  activePath: string | null;
  onOpenFile: (path: string) => void;
  onOpenFolder: () => void;
}

export default function Explorer({ folder, activePath, onOpenFile, onOpenFolder }: Props) {
  // Children of each folder that has been read, and which folders are open.
  const [children, setChildren] = useState<Record<string, TreeEntry[]>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef<Set<string>>(new Set());

  const load = useCallback(async (dir: string) => {
    try {
      const entries = await listDir(dir);
      loaded.current.add(dir);
      setChildren((c) => ({ ...c, [dir]: entries }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e)); // the message, without "GithubError:"
    }
  }, []);

  // New folder: reset and read its top level.
  useEffect(() => {
    setChildren({});
    setOpen(new Set());
    loaded.current = new Set();
    if (folder) void load(folder);
  }, [folder, load]);

  // Pick up files created or deleted elsewhere whenever the window regains focus.
  useEffect(() => {
    const refresh = () => loaded.current.forEach((d) => void load(d));
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load]);

  const toggle = (e: TreeEntry) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(e.path)) next.delete(e.path);
      else { next.add(e.path); if (!loaded.current.has(e.path)) void load(e.path); }
      return next;
    });
  };

  const rows = (dir: string, depth: number): JSX.Element[] =>
    (children[dir] ?? []).flatMap((e) => {
      const isOpen = open.has(e.path);
      const row = (
        <li key={e.path}>
          <button
            type="button"
            className={"tree-row" + (!e.isDir && e.path === activePath ? " active" : "")}
            style={{ paddingLeft: 8 + depth * 14 }}
            onClick={() => (e.isDir ? toggle(e) : onOpenFile(e.path))}
            title={e.path}
          >
            <span className="twisty" aria-hidden="true">{e.isDir ? (isOpen ? "▾" : "▸") : ""}</span>
            <span className="ellipsis">{e.name}</span>
          </button>
        </li>
      );
      return e.isDir && isOpen ? [row, ...rows(e.path, depth + 1)] : [row];
    });

  return (
    <section className="explorer" aria-label="Explorer">
      <h2 className="label">{folder ? folderName(folder) : "Explorer"}</h2>
      {!folder ? (
        <div className="empty">
          {isTauri() ? (
            <>
              <p className="muted small">Open a folder to browse its Markdown files.</p>
              <button type="button" className="btn" onClick={onOpenFolder}>Open folder</button>
            </>
          ) : (
            <p className="muted small">Folder browsing is available in the desktop app.</p>
          )}
        </div>
      ) : error ? (
        <p className="muted small">Could not read this folder. {error}</p>
      ) : (
        <ul>{rows(folder, 0)}</ul>
      )}
    </section>
  );
}
