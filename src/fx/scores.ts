/** The five best play-mode scores, kept on this computer. */
const KEY = "mf-blaster-scores";
export const KEEP = 5;
export const NO_NAME = "---";

export interface Entry { name: string; score: number }

function entry(saved: unknown): Entry | null {
  // Scores saved before names were asked for are plain numbers.
  if (typeof saved === "number") return saved > 0 ? { name: NO_NAME, score: saved } : null;
  const e = saved as Partial<Entry> | null;
  return e && typeof e.score === "number" && e.score > 0
    ? { name: typeof e.name === "string" ? e.name.slice(0, 3) : NO_NAME, score: e.score }
    : null;
}

export function loadScores(): Entry[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.map(entry).filter((e): e is Entry => !!e).slice(0, KEEP) : [];
  } catch {
    return [];
  }
}

/** Where a score would come in the table, from 0, or -1 if it does not make it. */
export function placeFor(table: Entry[], score: number): number {
  if (score <= 0) return -1;
  // A newer score goes below an equal one.
  const at = table.findIndex((e) => score > e.score);
  if (at >= 0) return at;
  return table.length < KEEP ? table.length : -1;
}

/** The table with this score in it, if it is good enough. */
export function withScore(table: Entry[], added: Entry): Entry[] {
  const at = placeFor(table, added.score);
  return at < 0 ? table : [...table.slice(0, at), added, ...table.slice(at)].slice(0, KEEP);
}

export function recordScore(score: number, name = ""): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(withScore(loadScores(), { name: name || NO_NAME, score })));
  } catch { /* storage full or blocked: the score is just not kept */ }
}
