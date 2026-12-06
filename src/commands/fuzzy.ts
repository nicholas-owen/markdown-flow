export interface Match {
  score: number;
  /** Positions in the text that matched, for highlighting. */
  indexes: number[];
}

const WORD_START = /[\s\-_./\\:]/;

/**
 * Fuzzy match: every character of `query` must appear in `text`, in order. A run of
 * consecutive characters, or a match at the start of a word, scores higher; a plain
 * substring match beats a scattered one. Returns null when it does not match.
 */
export function fuzzyMatch(query: string, text: string): Match | null {
  const q = query.toLowerCase();
  if (!q) return { score: 0, indexes: [] };
  const t = text.toLowerCase();

  const sub = t.indexOf(q);
  if (sub >= 0) {
    const atWord = sub === 0 || WORD_START.test(t[sub - 1]);
    return {
      score: 100 + (sub === 0 ? 20 : 0) + (atWord ? 10 : 0) - sub * 0.5 - t.length * 0.01,
      indexes: Array.from({ length: q.length }, (_, i) => sub + i),
    };
  }

  const indexes: number[] = [];
  let score = 0, from = 0, last = -2;
  for (let qi = 0; qi < q.length; qi++) {
    const at = t.indexOf(q[qi], from);
    if (at < 0) return null;
    score += 1;
    if (at === last + 1) score += 5;
    if (at === 0 || WORD_START.test(t[at - 1])) score += 4;
    score -= (at - from) * 0.1;
    indexes.push(at);
    last = at;
    from = at + 1;
  }
  return { score: score - t.length * 0.01, indexes };
}

/** Best matches first. Items that do not match are dropped. */
export function rank<T>(items: T[], query: string, text: (item: T) => string, limit = 60): { item: T; match: Match }[] {
  const out: { item: T; match: Match }[] = [];
  for (const item of items) {
    const match = fuzzyMatch(query, text(item));
    if (match) out.push({ item, match });
  }
  out.sort((a, b) => b.match.score - a.match.score);
  return out.slice(0, limit);
}
