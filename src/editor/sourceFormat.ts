/**
 * Bold, italic and inline code in the Source pane, on the same keys as the Visual pane. Each
 * key wraps the selection in Markdown marks, or removes them if it is already wrapped.
 */
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";

/** Heading, list, task and quote markers at the start of a line, which stay outside the marks. */
const PREFIX = /^\s*(?:(?:#{1,6}|[-*+]|\d+[.)]|>)\s+(?:\[[ xX]\]\s+)?)*/;

/** How many of the mark's character sit in a row, walking from `at` in direction `step`. */
function run(text: string, at: number, step: 1 | -1, ch: string): number {
  let n = 0;
  while (text[at + n * step] === ch) n++;
  return n;
}

/** Whether a run of that length includes this mark: "***" is bold and italic, "**" only bold. */
const has = (length: number, mark: string) => (mark === "*" ? length % 2 === 1 : length >= mark.length);

export function toggleMark(mark: "**" | "*" | "`") {
  return ({ state, dispatch }: { state: EditorState; dispatch: (tr: Transaction) => void }): boolean => {
    const ch = mark[0];
    const size = mark.length;
    const doc = state.doc.toString();

    const change = state.changeByRange((range) => {
      let { from, to } = range;
      // Spaces at either end stay outside, or Markdown would not read the marks.
      while (from < to && /\s/.test(doc[from])) from++;
      while (to > from && /\s/.test(doc[to - 1])) to--;

      // Several lines: mark each line's own text.
      if (doc.slice(from, to).includes("\n")) {
        const changes: { from: number; insert: string }[] = [];
        for (let pos = from; pos <= to; ) {
          const line = state.doc.lineAt(pos);
          const start = Math.max(from, line.from + PREFIX.exec(line.text)![0].length);
          const end = Math.min(to, line.from + line.text.trimEnd().length);
          if (end > start) changes.push({ from: start, insert: mark }, { from: end, insert: mark });
          pos = line.to + 1;
        }
        const set = state.changes(changes);
        return { changes: set, range: EditorSelection.range(set.mapPos(from, -1), set.mapPos(to, 1)) };
      }

      // Marks just outside the selection: remove them.
      const before = run(doc, from - 1, -1, ch);
      const after = run(doc, to, 1, ch);
      if (has(Math.min(before, after), mark)) {
        return {
          changes: [{ from: from - size, to: from }, { from: to, to: to + size }],
          range: EditorSelection.range(from - size, to - size),
        };
      }
      // Marks inside the selection (they were selected too): remove them.
      const inner = doc.slice(from, to);
      if (inner.length > size * 2 && has(Math.min(run(inner, 0, 1, ch), run(inner, inner.length - 1, -1, ch)), mark)) {
        return {
          changes: [{ from, to: from + size }, { from: to - size, to }],
          range: EditorSelection.range(from, to - size * 2),
        };
      }
      // Otherwise add them; with nothing selected the cursor lands between the pair.
      return {
        changes: [{ from, insert: mark }, { from: to, insert: mark }],
        range: EditorSelection.range(from + size, to + size),
      };
    });

    dispatch(state.update(change, { userEvent: "input.format", scrollIntoView: true }));
    return true;
  };
}

export const formatKeymap: KeyBinding[] = [
  { key: "Mod-b", run: toggleMark("**") },
  { key: "Mod-i", run: toggleMark("*") }, // replaces CodeMirror's "select enclosing block"
  { key: "Mod-e", run: toggleMark("`") },
];
