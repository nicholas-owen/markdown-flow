import type { TreeEntry } from "../workspace/tree";
import { splitFrontMatter } from "../properties/frontMatter";

/** A `[[target]]`, `[[target|alias]]` or `[[target#heading]]` found in a note. */
export interface WikiLink {
  /** The note name or path as written, without heading or alias. */
  target: string;
  heading: string | null;
  alias: string | null;
  /** 0-based line. */
  line: number;
  /** Character offsets of the whole `[[...]]` within the line. */
  from: number;
  to: number;
}

const LINK = /\[\[([^\[\]\n]+?)\]\]/g;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Splits the inside of a link into its parts: `a/b#Head|shown`. */
export function parseLinkBody(body: string): { target: string; heading: string | null; alias: string | null } {
  const bar = body.indexOf("|");
  const alias = bar >= 0 ? body.slice(bar + 1).trim() || null : null;
  const left = bar >= 0 ? body.slice(0, bar) : body;
  const hash = left.indexOf("#");
  const target = (hash >= 0 ? left.slice(0, hash) : left).trim();
  const heading = hash >= 0 ? left.slice(hash + 1).trim() || null : null;
  return { target, heading, alias };
}

/** Links on one line, ignoring any inside `inline code`. */
export function linksInLine(line: string, lineNo = 0): WikiLink[] {
  // Blank out inline code so links in it are not found, keeping offsets.
  const masked = line.replace(/(`+)[^`]*?\1/g, (m) => " ".repeat(m.length));
  const out: WikiLink[] = [];
  for (const m of masked.matchAll(LINK)) {
    const { target, heading, alias } = parseLinkBody(m[1]);
    if (!target && !heading) continue;
    out.push({ target, heading, alias, line: lineNo, from: m.index!, to: m.index! + m[0].length });
  }
  return out;
}

/** Every wiki link in a note, skipping front matter and fenced code. Lines count from the top of the file. */
export function extractLinks(text: string): WikiLink[] {
  const skip = splitFrontMatter(text).raw.split(/\r?\n/).length - 1;
  const lines = text.split(/\r?\n/);
  const out: WikiLink[] = [];
  let fence: string | null = null;
  for (let i = skip; i < lines.length; i++) {
    const f = FENCE.exec(lines[i]);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      continue;
    }
    if (f) { fence = f[1]; continue; }
    out.push(...linksInLine(lines[i], i));
  }
  return out;
}

/** A note name or path reduced for comparison: no folders' case, slashes, or extension. */
export function normalizeName(s: string): string {
  return s.trim().replace(/\\/g, "/").replace(/\.(md|markdown|mdx|txt)$/i, "").replace(/^\/+/, "").toLowerCase();
}

export interface NoteIndex {
  /** Files by normalized base name (no folders). */
  byName: Map<string, TreeEntry[]>;
  /** Normalized path of each file relative to the root, for `folder/note` links. */
  rel: Map<string, string>;
}

/** Lookup tables for resolving links against a folder's notes. */
export function buildNoteIndex(files: TreeEntry[], root: string | null): NoteIndex {
  const byName = new Map<string, TreeEntry[]>();
  const rel = new Map<string, string>();
  const r = (root ?? "").replace(/[\\/]+$/, "");
  for (const f of files) {
    if (f.isDir) continue;
    const path = f.path.startsWith(r) && r ? f.path.slice(r.length) : f.path;
    const n = normalizeName(path);
    rel.set(f.path, n);
    const base = n.slice(n.lastIndexOf("/") + 1);
    const list = byName.get(base);
    if (list) list.push(f); else byName.set(base, [f]);
  }
  return { byName, rel };
}

const folderOf = (p: string) => p.replace(/\\/g, "/").replace(/\/[^/]*$/, "");

/**
 * Which file a link points to. `a/b` matches by folder suffix; a bare name matches by file
 * name. With several candidates, the one in the linking note's folder wins, then the shortest path.
 */
export function resolveLink(target: string, fromPath: string | null, idx: NoteIndex): TreeEntry | null {
  const t = normalizeName(target);
  if (!t) return null;
  const base = t.slice(t.lastIndexOf("/") + 1);
  let cands = idx.byName.get(base) ?? [];
  if (t.includes("/")) cands = cands.filter((f) => (idx.rel.get(f.path) ?? "").endsWith("/" + t) || idx.rel.get(f.path) === t);
  if (cands.length <= 1) return cands[0] ?? null;
  const here = fromPath ? folderOf(fromPath) : null;
  const near = here ? cands.filter((f) => folderOf(f.path) === here) : [];
  const pool = near.length ? near : cands;
  return [...pool].sort((a, b) => (idx.rel.get(a.path)?.length ?? 0) - (idx.rel.get(b.path)?.length ?? 0))[0];
}

export interface BacklinkHit {
  line: number;
  /** The line the link is on, trimmed to a window around it. */
  snippet: string;
}

export interface BacklinkResult {
  path: string;
  name: string;
  hits: BacklinkHit[];
}

const SNIPPET = 120;

function snippetAround(line: string, from: number): string {
  const start = Math.max(0, from - 40);
  return line.slice(start, start + SNIPPET).trim();
}

interface Options {
  idx: NoteIndex;
  /** Unsaved text of open documents, which wins over what is on disk. */
  overrides: Map<string, string>;
  read: (path: string) => Promise<string>;
  cancelled: () => boolean;
  onResult: (r: BacklinkResult) => void;
  concurrency?: number;
  maxFiles?: number;
}

/** Finds the notes that link to `targetPath`, reporting each as soon as it is read. */
export async function findBacklinks(files: TreeEntry[], targetPath: string, o: Options): Promise<void> {
  const list = files.filter((f) => !f.isDir && f.path !== targetPath).slice(0, o.maxFiles ?? 3000);
  let next = 0;
  const worker = async () => {
    while (!o.cancelled()) {
      const f = list[next++];
      if (!f) return;
      let text = o.overrides.get(f.path);
      if (text === undefined) {
        try { text = await o.read(f.path); } catch { continue; }
      }
      if (!text.includes("[[")) continue;
      const lines = text.split(/\r?\n/);
      const hits: BacklinkHit[] = [];
      for (const l of extractLinks(text)) {
        if (resolveLink(l.target, f.path, o.idx)?.path === targetPath) hits.push({ line: l.line, snippet: snippetAround(lines[l.line], l.from) });
      }
      if (hits.length && !o.cancelled()) o.onResult({ path: f.path, name: f.name, hits });
    }
  };
  await Promise.all(Array.from({ length: o.concurrency ?? 6 }, worker));
}
