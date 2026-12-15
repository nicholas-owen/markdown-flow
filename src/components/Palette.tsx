import { KeyboardEvent, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { Command, groupCommands } from "../commands/registry";
import { rank } from "../commands/fuzzy";
import { formatKeys } from "../commands/keys";
import type { Heading } from "../workspace/outline";
import { relativePath } from "../workspace/useFileIndex";
import type { TreeEntry } from "../workspace/tree";
import { baseName } from "../workspace/fs";
import { decodeRef, parseGithubPath } from "../workspace/backends";
import type { RepoInfo } from "../github/repos";

interface Row {
  key: string;
  kind: "file" | "tab" | "command" | "heading" | "repo";
  title: string;
  sub?: string;
  keys?: string;
  /** Positions in `title` to highlight. */
  indexes: number[];
  level?: number;
  run: () => void | Promise<void>;
}
interface Section { label?: string; rows: Row[] }

interface Props {
  /** "", ">" or "#": which mode to open in. */
  initial: string;
  commands: Command[];
  docs: { id: string; name: string; path: string | null }[];
  files: TreeEntry[];
  /** Repositories on GitHub the signed-in user can open (empty if not signed in). */
  repos: RepoInfo[];
  folder: string | null;
  headings: Heading[];
  onClose: () => void;
  onOpenFile: (path: string) => void;
  onOpenRepo: (repo: RepoInfo) => void;
  onSelectDoc: (id: string) => void;
  onHeading: (h: Heading) => void;
}

const ICONS: Record<Row["kind"], string> = {
  file: "M5 2.5h6l4 4v11H5zM11 2.5v4h4",
  tab: "M5 2.5h6l4 4v11H5zM8 11h4M8 14h4",
  command: "M4 6l4 4-4 4M10 15h6",
  repo: "M4 4.5A1.5 1.5 0 015.5 3H16v12H5.5A1.5 1.5 0 004 16.5zM4 16.5A1.5 1.5 0 005.5 18H16",
  heading: "M7 3L5 17M13 3l-2 14M3.5 7.5h13M3 12.5h13",
};

const Highlight = ({ text, indexes }: { text: string; indexes: number[] }) => {
  if (!indexes.length) return <>{text}</>;
  const set = new Set(indexes);
  const out: JSX.Element[] = [];
  let run = "", on = false;
  const flush = () => { if (run) out.push(on ? <mark key={out.length}>{run}</mark> : <span key={out.length}>{run}</span>); run = ""; };
  for (let i = 0; i < text.length; i++) {
    const hit = set.has(i);
    if (hit !== on) { flush(); on = hit; }
    run += text[i];
  }
  flush();
  return <>{out}</>;
};

/** Frosted command palette: files by default, ">" for commands, "#" for headings. */
export default function Palette({ initial, commands, docs, files, repos, folder, headings, onClose, onOpenFile, onOpenRepo, onSelectDoc, onHeading }: Props) {
  const [query, setQuery] = useState(initial);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    input.current?.focus();
    input.current?.setSelectionRange(initial.length, initial.length);
    return () => before?.focus?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mode: "files" | "commands" | "headings" = query.startsWith(">") ? "commands" : query.startsWith("#") ? "headings" : "files";

  const sections: Section[] = useMemo(() => {
    const q = (mode === "files" ? query : query.slice(1)).trim();

    if (mode === "commands") {
      const toRow = (c: Command, indexes: number[]): Row => ({
        key: c.id, kind: "command", title: c.title, sub: q ? c.group : undefined, keys: c.keys, indexes, run: c.run,
      });
      if (!q) return groupCommands(commands).map(({ group, items }) => ({ label: group, rows: items.map((c) => toRow(c, [])) }));
      const live = commands.filter((c) => c.enabled !== false);
      const ranked = rank(live, q, (c) => `${c.title} ${c.group}`);
      return [{ rows: ranked.map((r) => toRow(r.item, r.match.indexes.filter((i) => i < r.item.title.length))) }];
    }

    if (mode === "headings") {
      const ranked = q ? rank(headings, q, (h) => h.text) : headings.map((h) => ({ item: h, match: { score: 0, indexes: [] as number[] } }));
      return [{
        rows: ranked.map((r) => ({
          key: `h${r.item.index}`, kind: "heading" as const, title: r.item.text || "(empty heading)", level: r.item.level,
          indexes: r.match.indexes, run: () => onHeading(r.item),
        })),
      }];
    }

    const openPaths = new Set(docs.map((d) => d.path).filter(Boolean));
    const tabRows = (list: typeof docs, idx = new Map<string, number[]>()): Row[] =>
      list.map((d) => ({ key: `t${d.id}`, kind: "tab", title: d.name, sub: d.path ? relativePath(folder, d.path) : "Unsaved document", indexes: idx.get(d.id) ?? [], run: () => onSelectDoc(d.id) }));
    const fileRow = (f: TreeEntry, indexes: number[] = []): Row => ({
      key: f.path, kind: "file", title: relativePath(folder, f.path), indexes, run: () => onOpenFile(f.path),
    });
    const others = files.filter((f) => !openPaths.has(f.path));
    // Say which folder or repository the files belong to.
    const here = folder ? parseGithubPath(folder) : null;
    const filesLabel = here ? `Files · ${here.owner}/${here.repo} (${decodeRef(here.ref)})` : folder ? `Files · ${baseName(folder)}` : "Files";
    const current = here ? `${here.owner}/${here.repo}`.toLowerCase() : null;
    const repoRow = (r: RepoInfo, indexes: number[] = []): Row => ({
      key: `repo:${r.full_name}`, kind: "repo", title: r.full_name, indexes,
      sub: [r.full_name.toLowerCase() === current ? "Open now" : "", r.private ? "Private" : ""].filter(Boolean).join(" · ") || undefined,
      run: () => onOpenRepo(r),
    });

    if (!q) {
      const s: Section[] = [{ label: "Open documents", rows: tabRows(docs) }];
      if (others.length) s.push({ label: filesLabel, rows: others.slice(0, 30).map((f) => fileRow(f)) });
      else if (!folder) s.push({ label: "Files", rows: [] });
      if (repos.length) s.push({ label: "GitHub repositories", rows: repos.slice(0, 50).map((r) => repoRow(r)) });
      return s;
    }
    type Item = { tab?: (typeof docs)[number]; file?: TreeEntry; repo?: RepoInfo; text: string };
    const items: Item[] = [
      ...docs.map((d) => ({ tab: d, text: d.name })),
      ...others.map((f) => ({ file: f, text: relativePath(folder, f.path) })),
      ...repos.map((r) => ({ repo: r, text: r.full_name })),
    ];
    const ranked = rank(items, q, (i) => i.text);
    return [{
      rows: ranked.map((r) => (
        r.item.tab ? tabRows([r.item.tab], new Map([[r.item.tab.id, r.match.indexes]]))[0]
        : r.item.repo ? repoRow(r.item.repo, r.match.indexes)
        : fileRow(r.item.file!, r.match.indexes)
      )),
    }];
  }, [query, mode, commands, docs, files, repos, folder, headings, onHeading, onOpenFile, onOpenRepo, onSelectDoc]);

  const rows = sections.flatMap((s) => s.rows);
  useEffect(() => setSel(0), [query]);
  useEffect(() => { document.getElementById(`pal-opt-${sel}`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  const choose = (i: number) => {
    const row = rows[i];
    if (!row) return;
    onClose();
    void row.run();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => (rows.length ? (s + 1) % rows.length : 0)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => (rows.length ? (s - 1 + rows.length) % rows.length : 0)); }
    else if (e.key === "Enter") { e.preventDefault(); choose(sel); }
  };

  const placeholder = mode === "commands" ? "Run a command…" : mode === "headings" ? "Go to heading…" : "Open a file or repository…  (> commands, # headings)";
  let n = -1;

  return (
    <div className="scrim top" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={onKeyDown}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="pal-input">
          <svg className="pal-glyph" viewBox="0 0 20 20" aria-hidden="true">
            <path d={mode === "commands" ? ICONS.command : mode === "headings" ? ICONS.heading : "M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM13 13l4 4"} />
          </svg>
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            role="combobox"
            aria-expanded="true"
            aria-controls="pal-list"
            aria-activedescendant={rows.length ? `pal-opt-${sel}` : undefined}
            aria-label="Command palette"
            spellCheck={false}
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </div>

        <div id="pal-list" className="pal-list" role="listbox">
          {rows.length === 0 && (
            <p className="pal-empty">
              {mode === "files" && !folder && docs.length === 0 ? "Open a folder to search its files." : "Nothing matches."}
            </p>
          )}
          {sections.map((s, si) => s.rows.length > 0 && (
            <div key={si} role="group" aria-label={s.label}>
              {s.label && <div className="pal-group">{s.label}</div>}
              {s.rows.map((r) => {
                const i = ++n;
                return (
                  <div
                    key={r.key}
                    id={`pal-opt-${i}`}
                    role="option"
                    aria-selected={i === sel}
                    className={"pal-row" + (i === sel ? " sel" : "")}
                    onMouseMove={() => setSel(i)}
                    onClick={() => choose(i)}
                  >
                    <span className="pal-tile">
                      {r.kind === "heading" ? <span className="pal-h">H{r.level}</span> : (
                        <svg viewBox="0 0 20 20" aria-hidden="true"><path d={ICONS[r.kind]} /></svg>
                      )}
                    </span>
                    <span className="pal-text">
                      <span className="pal-title"><Highlight text={r.title} indexes={r.indexes} /></span>
                      {r.sub && <span className="pal-sub">{r.sub}</span>}
                    </span>
                    {r.keys && <kbd>{formatKeys(r.keys)}</kbd>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className="pal-foot">
          <span>↑↓ navigate</span><span>Enter run</span><span>Esc close</span>
          <span className="grow" />
          <span>&gt; commands · # headings</span>
        </div>
      </div>
    </div>
  );
}
