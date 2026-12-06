import type { TreeEntry } from "../workspace/tree";

export interface Hit {
  /** 0-based line number in the file. */
  line: number;
  /** The line (trimmed to a window around the match) for display. */
  snippet: string;
  /** Where the match starts and its length, within `snippet`. */
  start: number;
  length: number;
}

export interface FileResult {
  path: string;
  name: string;
  rel: string;
  hits: Hit[];
}

const SNIPPET = 140;

/** Case-insensitive search of one text, first match per line. */
export function findInText(text: string, query: string, maxHits = 50): Hit[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const hits: Hit[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length && hits.length < maxHits; i++) {
    const col = lines[i].toLowerCase().indexOf(q);
    if (col < 0) continue;
    const from = Math.max(0, col - 40);
    const raw = lines[i].slice(from, from + SNIPPET);
    const lead = raw.length - raw.trimStart().length;
    hits.push({ line: i, snippet: raw.trimStart(), start: col - from - lead, length: q.length });
  }
  return hits;
}

interface Options {
  /** Unsaved text of open documents, which wins over what is on disk. */
  overrides: Map<string, string>;
  read: (path: string) => Promise<string>;
  cancelled: () => boolean;
  onResult: (r: FileResult) => void;
  rel: (path: string) => string;
  concurrency?: number;
  maxFiles?: number;
}

/** Searches the given files, reporting each file with hits as soon as it is read. */
export async function searchFiles(files: TreeEntry[], query: string, o: Options): Promise<void> {
  const list = files.slice(0, o.maxFiles ?? 3000);
  let next = 0;
  const worker = async () => {
    while (!o.cancelled()) {
      const f = list[next++];
      if (!f) return;
      let text = o.overrides.get(f.path);
      if (text === undefined) {
        try { text = await o.read(f.path); } catch { continue; }
      }
      const hits = findInText(text, query);
      if (hits.length && !o.cancelled()) o.onResult({ path: f.path, name: f.name, rel: o.rel(f.path), hits });
    }
  };
  await Promise.all(Array.from({ length: o.concurrency ?? 6 }, worker));
}
