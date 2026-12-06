import { useEffect, useRef, useState } from "react";
import { FileResult, searchFiles } from "../search/folderSearch";
import { isTauri, readText } from "../workspace/fs";
import { relativePath } from "../workspace/useFileIndex";
import type { TreeEntry } from "../workspace/tree";

interface Props {
  folder: string | null;
  files: TreeEntry[];
  /** Unsaved text of open documents, by path. */
  overrides: Map<string, string>;
  onOpen: (path: string, line: number) => void;
  /** Changes to focus the field again (Ctrl+Shift+F). */
  focusToken: number;
}

/** Find text across every Markdown file in the open folder. */
export default function SearchPanel({ folder, files, overrides, onOpen, focusToken }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FileResult[]>([]);
  const [running, setRunning] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;

  useEffect(() => { input.current?.focus(); input.current?.select(); }, [focusToken]);

  // Search shortly after typing stops; a newer search cancels the one still running.
  useEffect(() => {
    const q = query.trim();
    const id = ++run.current;
    if (q.length < 2 || !isTauri()) { setResults([]); setRunning(false); return; }
    setResults([]);
    setRunning(true);
    const t = window.setTimeout(async () => {
      const found: FileResult[] = [];
      await searchFiles(files, q, {
        overrides: overridesRef.current,
        read: readText,
        cancelled: () => run.current !== id,
        rel: (p) => relativePath(folder, p),
        onResult: (r) => {
          found.push(r);
          found.sort((a, b) => a.rel.localeCompare(b.rel));
          if (run.current === id) setResults([...found]);
        },
      });
      if (run.current === id) setRunning(false);
    }, 250);
    return () => window.clearTimeout(t);
  }, [query, files, folder]);

  const total = results.reduce((n, r) => n + r.hits.length, 0);
  const q = query.trim();

  return (
    <section className="search" aria-label="Search">
      <h2 className="label">Search</h2>
      <input
        ref={input}
        className="search-input"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={folder ? "Find in folder…" : "Open a folder first"}
        disabled={!folder}
        aria-label="Search in folder"
        spellCheck={false}
      />
      <div className="search-status muted small" role="status">
        {!folder ? "Folder search needs an open folder."
          : !isTauri() ? "Folder search is available in the desktop app."
          : q.length < 2 ? "Type at least 2 characters."
          : running ? `Searching… ${total} match${total === 1 ? "" : "es"}`
          : total ? `${total} match${total === 1 ? "" : "es"} in ${results.length} file${results.length === 1 ? "" : "s"}`
          : "No matches."}
      </div>
      <ul className="search-results">
        {results.map((r) => (
          <li key={r.path}>
            <div className="search-file" title={r.path}>{r.rel}<span className="muted"> · {r.hits.length}</span></div>
            {r.hits.map((h) => (
              <button key={h.line} type="button" className="search-hit" onClick={() => onOpen(r.path, h.line)} title={`Line ${h.line + 1}`}>
                <span className="search-line">{h.line + 1}</span>
                <span className="ellipsis">
                  {h.snippet.slice(0, h.start)}<mark>{h.snippet.slice(h.start, h.start + h.length)}</mark>{h.snippet.slice(h.start + h.length)}
                </span>
              </button>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
