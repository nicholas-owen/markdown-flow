import { useEffect, useMemo, useRef, useState } from "react";
import { BacklinkResult, NoteIndex, findBacklinks } from "./wikiLinks";
import { isTauri, readText } from "../workspace/fs";
import { relativePath } from "../workspace/useFileIndex";
import type { TreeEntry } from "../workspace/tree";

interface Props {
  folder: string | null;
  files: TreeEntry[];
  idx: NoteIndex;
  /** The open note's path, or null if it has not been saved. */
  activePath: string | null;
  /** Unsaved text of open documents, by path. */
  overrides: Map<string, string>;
  onOpen: (path: string, line: number) => void;
}

/** Splits a line around its `[[links]]` so they can be shown emphasised. */
function pieces(snippet: string): { text: string; link: boolean }[] {
  return snippet.split(/(\[\[[^\[\]\n]+?\]\])/).filter(Boolean).map((t) => ({ text: t, link: t.startsWith("[[") && t.endsWith("]]") }));
}

/** The notes in the open folder that link to the current note with [[wiki links]]. */
export default function Backlinks({ folder, files, idx, activePath, overrides, onOpen }: Props) {
  const [results, setResults] = useState<BacklinkResult[]>([]);
  const [running, setRunning] = useState(false);
  const run = useRef(0);
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  // Texts read from disk, kept until the file list is refreshed so typing does not re-read every note.
  const cache = useRef(new Map<string, string>());
  useEffect(() => { cache.current.clear(); }, [files]);

  // A key that changes when an open, unsaved note's links change, so its edits show up here too.
  const overridesKey = useMemo(() => [...overrides].map(([p, t]) => p + ":" + (t.includes("[[") ? t.length : 0)).join("|"), [overrides]);

  useEffect(() => {
    const id = ++run.current;
    if (!folder || !activePath || !isTauri()) { setResults([]); setRunning(false); return; }
    setRunning(true);
    const t = window.setTimeout(async () => {
      const found: BacklinkResult[] = [];
      await findBacklinks(files, activePath, {
        idx,
        overrides: overridesRef.current,
        read: async (p) => {
          const hit = cache.current.get(p);
          if (hit !== undefined) return hit;
          const text = await readText(p);
          cache.current.set(p, text);
          return text;
        },
        cancelled: () => id !== run.current,
        onResult: (r) => { found.push(r); setResults([...found].sort((a, b) => a.name.localeCompare(b.name))); },
      });
      if (id === run.current) setRunning(false);
    }, 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, files, idx, activePath, overridesKey]);

  const total = results.reduce((n, r) => n + r.hits.length, 0);

  return (
    <section className="backlinks" aria-label="Backlinks">
      <h2 className="label">Backlinks{total ? ` · ${total}` : ""}</h2>
      {!folder ? (
        <p className="muted small">Open a folder to see other notes that link to this one with [[Note name]].</p>
      ) : !activePath ? (
        <p className="muted small">Save this note in the open folder to see other notes that link to it with [[Note name]].</p>
      ) : results.length === 0 ? (
        <p className="muted small">{running ? "Looking…" : "No other notes link here yet. Type [[Note name]] in any note to link to this one."}</p>
      ) : (
        <ul>
          {results.map((r) => (
            <li key={r.path} className="bl-file">
              <div className="bl-name ellipsis" title={relativePath(folder, r.path)}>{r.name.replace(/\.(md|markdown|mdx|txt)$/i, "")}</div>
              {r.hits.map((h) => (
                <button type="button" className="bl-hit" key={h.line} onClick={() => onOpen(r.path, h.line)} title={`Line ${h.line + 1}`}>
                  {pieces(h.snippet).map((p, i) => (p.link ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
                </button>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
