import { insertMarkdown } from "../editor/sourceInsert";
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { FindTarget, firstFrom, matchesIn, Range, Result } from "./find";

interface Found { query: string; matchCase: boolean; ranges: Range[]; current: number }
const NONE: Found = { query: "", matchCase: false, ranges: [], current: 0 };

const setFound = StateEffect.define<Found>();

export const sourceFindField = StateField.define<Found>({
  create: () => NONE,
  update(found, tr) {
    for (const e of tr.effects) if (e.is(setFound)) return e.value;
    if (!tr.docChanged || !found.query) return found;
    const ranges = matchesIn(tr.state.doc.toString(), found.query, found.matchCase);
    return { ...found, ranges, current: Math.min(found.current, Math.max(0, ranges.length - 1)) };
  },
  provide: (field) => EditorView.decorations.from(field, (found) => Decoration.set(
    found.ranges.map((r, i) => Decoration.mark({ class: i === found.current ? "find-hit find-now" : "find-hit" }).range(r.from, r.to)),
  )),
});

export function sourceFindTarget(view: EditorView): FindTarget {
  const state = () => view.state.field(sourceFindField);
  const result = (): Result => {
    const f = state();
    return { count: f.ranges.length, at: f.ranges.length ? f.current + 1 : 0 };
  };
  /** Marks match `current` and brings it into view. */
  const show = (found: Found): Result => {
    const hit = found.ranges[found.current];
    view.dispatch({
      selection: hit ? { anchor: hit.from, head: hit.to } : undefined,
      effects: [setFound.of(found), ...(hit ? [EditorView.scrollIntoView(hit.from, { y: "center" })] : [])],
    });
    return result();
  };
  const searchFrom = (query: string, matchCase: boolean, pos: number) => {
    const ranges = matchesIn(view.state.doc.toString(), query, matchCase);
    return show({ query, matchCase, ranges, current: firstFrom(ranges, pos) });
  };

  return {
    host: () => view.dom.parentElement,
    selected: () => {
      const { from, to } = view.state.selection.main;
      const text = view.state.sliceDoc(from, to);
      return text.includes("\n") ? "" : text;
    },
    search: (query, matchCase) => searchFrom(query, matchCase, view.state.selection.main.from),
    step(direction) {
      const f = state();
      if (!f.ranges.length) return result();
      return show({ ...f, current: (f.current + direction + f.ranges.length) % f.ranges.length });
    },
    replace(text) {
      const f = state();
      const hit = f.ranges[f.current];
      if (!hit) return result();
      view.dispatch({ changes: { from: hit.from, to: hit.to, insert: text }, userEvent: "input.replace" });
      // Carry on after the new text, so a replacement containing the query is not found again.
      return searchFrom(f.query, f.matchCase, hit.from + text.length);
    },
    replaceAll(text) {
      const f = state();
      if (!f.ranges.length) return result();
      view.dispatch({ changes: f.ranges.map((r) => ({ from: r.from, to: r.to, insert: text })), userEvent: "input.replace.all" });
      return result();
    },
    addNote() {
      insertMarkdown(view, "note");
    },
    close() {
      view.dispatch({ effects: setFound.of(NONE) });
      view.focus();
    },
  };
}
