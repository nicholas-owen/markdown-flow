import { stripNotes } from "../editor/notes";

/** Words in a Markdown document: runs of non-space characters, ignoring bare markers and notes. */
export function countWords(text: string): number {
  return stripNotes(text).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** "42" seconds -> "0:42", 3725 -> "1:02:05". */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** Fraction of the goal reached, 0 to 1 (0 when there is no goal). */
export function progress(words: number, goal: number): number {
  return goal > 0 ? Math.min(1, Math.max(0, words / goal)) : 0;
}

/** Reads a saved whole number, or the fallback if missing or nonsense. */
export function readNumber(raw: string | null, fallback: number, min = 1, max = 1_000_000): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
