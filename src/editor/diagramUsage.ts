/**
 * The picker's short row. It starts with the common types and learns, on this computer only,
 * which ones you reach for: a type used often enough takes the place of the least used.
 */
export const DEFAULT_ROW = ["flowchart", "sequence", "class", "state", "er", "gantt", "mindmap"];
/** Uses before a type can earn a place. */
export const EARNS_PLACE = 3;

export interface Usage { counts: Record<string, number>; row: string[] }

const KEY = "mf-diagram-usage";

export const fresh = (): Usage => ({ counts: {}, row: [...DEFAULT_ROW] });

/** What the row becomes after inserting `id`. Only the one slot changes; the rest stay put. */
export function used(usage: Usage, id: string): Usage {
  const counts = { ...usage.counts, [id]: (usage.counts[id] ?? 0) + 1 };
  const row = [...usage.row];
  if (!row.includes(id) && counts[id] >= EARNS_PLACE) {
    const count = (t: string) => counts[t] ?? 0;
    // The least used, and of equals the one furthest along.
    const weakest = row.reduce((low, t, i) => (count(t) <= count(row[low]) ? i : low), 0);
    if (counts[id] > count(row[weakest])) row[weakest] = id;
  }
  return { counts, row };
}

export function loadUsage(): Usage {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Usage | null;
    if (saved && saved.counts && Array.isArray(saved.row) && saved.row.length === DEFAULT_ROW.length) return saved;
  } catch { /* unreadable: start again */ }
  return fresh();
}

export function recordUse(id: string): void {
  try { localStorage.setItem(KEY, JSON.stringify(used(loadUsage(), id))); } catch { /* not kept */ }
}
