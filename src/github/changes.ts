/**
 * What a proposal changes, worked out in the app with nothing sent anywhere: a plain summary of
 * which sections of each note changed (for the pull request's description), and a line-by-line
 * comparison (for the Changes view).
 */

export interface FileChange {
  path: string;
  /** The text in the main version, or null for a new file. */
  before: string | null;
  /** The text in the proposal, or null for a removed file. */
  after: string | null;
}

/** A note's sections, by heading: "" for the text before the first heading. */
export function sections(md: string): Map<string, string> {
  const body = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ""); // past any front matter
  const out = new Map<string, string>();
  let name = "";
  let lines: string[] = [];
  let fence: string | null = null;
  const put = () => {
    let key = name;
    for (let n = 2; out.has(key); n++) key = `${name} (${n})`; // the same heading twice
    out.set(key, lines.join("\n").trim());
  };
  for (const line of body.split(/\r?\n/)) {
    const f = /^\s*(```+|~~~+)/.exec(line);
    if (f) fence = fence === null ? f[1][0] : fence === f[1][0] ? null : fence;
    const h = fence === null && !f ? /^#{1,6}[ \t]+(.+?)[ \t#]*$/.exec(line) : null;
    if (h) {
      put();
      name = h[1].trim();
      lines = [];
    } else {
      lines.push(line);
    }
  }
  put();
  if (out.get("") === "") out.delete("");
  return out;
}

const quote = (s: string) => `“${s}”`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** One file's change in a few words: "updated “Day two”, added “Budget”". */
export function summariseFile(c: FileChange): string {
  if (c.before === null) return "added this file";
  if (c.after === null) return "removed this file";
  if (c.before === c.after) return "no changes";
  const a = sections(c.before);
  const b = sections(c.after);
  const label = (k: string) => (k === "" ? "the introduction" : quote(k));
  const updated = [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k)).map(label);
  const added = [...b.keys()].filter((k) => !a.has(k)).map(label);
  const removed = [...a.keys()].filter((k) => !b.has(k)).map(label);
  const parts: string[] = [];
  if (updated.length) parts.push(`updated ${list(updated)}`);
  if (added.length) parts.push(`added ${list(added)}`);
  if (removed.length) parts.push(`removed ${list(removed)}`);
  return parts.length ? parts.join("; ") : "small changes";
}

/** The pull request's description the app starts with. The user can change all of it. */
export function describe(changes: FileChange[]): string {
  const lines = changes.map((c) => `- **${c.path}**: ${summariseFile(c)}`);
  return ["Proposed in markdown-flow.", "", "Changes:", ...lines].join("\n");
}

export type Line = { kind: "same" | "add" | "del"; text: string } | { kind: "gap"; count: number };

/** Comparisons bigger than this many line pairs aren't worked out here: GitHub shows them. */
export const MAX_COMPARE = 4_000_000;

/**
 * The lines of `before` and `after`, each kept, added or removed. Null when the files are too
 * large to compare here.
 */
export function lineDiff(before: string, after: string): Line[] | null {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const midA = a.slice(start, endA), midB = b.slice(start, endB);
  if (midA.length * midB.length > MAX_COMPARE) return null;
  // The longest common run of lines, then a walk through it.
  const n = midA.length, m = midB.length;
  const len = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    len[i][j] = midA[i] === midB[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  }
  const out: Line[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && midA[i] === midB[j]) { out.push({ kind: "same", text: midA[i] }); i++; j++; }
    else if (j < m && (i === n || len[i][j + 1] >= len[i + 1][j])) { out.push({ kind: "add", text: midB[j] }); j++; }
    else { out.push({ kind: "del", text: midA[i] }); i++; }
  }
  for (const text of a.slice(endA)) out.push({ kind: "same", text });
  return out;
}

/** Long runs of unchanged lines folded away, keeping `context` lines around each change. */
export function folded(lines: Line[], context = 3): Line[] {
  const changed = lines.map((l) => l.kind === "add" || l.kind === "del");
  const keep = lines.map((_, i) => {
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) if (changed[k]) return true;
    return false;
  });
  const out: Line[] = [];
  let hidden = 0;
  lines.forEach((l, i) => {
    if (keep[i]) {
      if (hidden) { out.push({ kind: "gap", count: hidden }); hidden = 0; }
      out.push(l);
    } else hidden++;
  });
  if (hidden) out.push({ kind: "gap", count: hidden });
  return out;
}
