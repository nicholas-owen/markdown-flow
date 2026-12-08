/**
 * Find and replace. Each editor registers itself as a target; the find bar drives whichever one
 * was last used.
 */
export interface Range { from: number; to: number }
export interface Result { count: number; /** Which match is current, from 1; 0 when there is none. */ at: number }

export interface FindTarget {
  /** The panel the editor fills, for placing the bar. */
  host(): HTMLElement | null;
  /** Selected text on one line, to start the search with. */
  selected(): string;
  search(query: string, matchCase: boolean): Result;
  step(direction: 1 | -1): Result;
  replace(text: string): Result;
  replaceAll(text: string): Result;
  /** Removes the highlights and hands the keyboard back to the editor. */
  close(): void;
  /** Starts a note at the cursor, or after the selection. */
  addNote(): void;
}

/** Every match of `query` in `text`, left to right, none overlapping. */
export function matchesIn(text: string, query: string, matchCase: boolean): Range[] {
  if (!query) return [];
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found: Range[] = [];
  for (const m of text.matchAll(new RegExp(literal, matchCase ? "gu" : "giu"))) {
    found.push({ from: m.index, to: m.index + m[0].length });
  }
  return found;
}

/** The first match at or after `pos`, wrapping round to the top. */
export const firstFrom = (ranges: Range[], pos: number): number => Math.max(0, ranges.findIndex((r) => r.from >= pos));

const targets = new Set<FindTarget>();
let last: FindTarget | null = null;

export function registerFindTarget(target: FindTarget): () => void {
  targets.add(target);
  const onFocus = (e: FocusEvent) => {
    if (e.target instanceof Node && target.host()?.contains(e.target)) last = target;
  };
  document.addEventListener("focusin", onFocus);
  return () => {
    document.removeEventListener("focusin", onFocus);
    targets.delete(target);
    if (last === target) last = null;
  };
}

/** The editor to act on: the one last typed in, or else whichever is on screen. */
export const findTarget = (): FindTarget | null => last ?? targets.values().next().value ?? null;
