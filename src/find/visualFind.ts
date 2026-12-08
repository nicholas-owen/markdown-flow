import { insertNote } from "../editor/noteView";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import type { Node } from "@milkdown/kit/prose/model";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { FindTarget, firstFrom, matchesIn, Range, Result } from "./find";

interface Found { query: string; matchCase: boolean; ranges: Range[]; current: number }
const NONE: Found = { query: "", matchCase: false, ranges: [], current: 0 };
const key = new PluginKey<Found>("mf-find");

/** Matches in the page's text. A match may run across bold or italic, but not across blocks. */
export function matchesInDoc(doc: Node, query: string, matchCase: boolean): Range[] {
  const found: Range[] = [];
  doc.descendants((block, pos) => {
    if (!block.isTextblock) return true;
    let text = "";
    // Images, equations and the like hold their place, so positions stay true.
    block.forEach((child) => { text += child.isText ? child.text! : "￼".repeat(child.nodeSize); });
    for (const m of matchesIn(text, query, matchCase)) found.push({ from: pos + 1 + m.from, to: pos + 1 + m.to });
    return false;
  });
  return found;
}

export const visualFindPlugin = () => new Plugin<Found>({
  key,
  state: {
    init: () => NONE,
    apply(tr, found) {
      const next = tr.getMeta(key) as Found | undefined;
      if (next) return next;
      if (!tr.docChanged || !found.query) return found;
      const ranges = matchesInDoc(tr.doc, found.query, found.matchCase);
      return { ...found, ranges, current: Math.min(found.current, Math.max(0, ranges.length - 1)) };
    },
  },
  props: {
    decorations(state: EditorState) {
      const f = key.getState(state);
      if (!f?.ranges.length) return null;
      return DecorationSet.create(state.doc, f.ranges.map((r, i) =>
        Decoration.inline(r.from, r.to, { class: i === f.current ? "find-hit find-now" : "find-hit" })));
    },
  },
});

export function visualFindTarget(getView: () => EditorView | null, host: () => HTMLElement | null): FindTarget {
  const state = (): Found => { const v = getView(); return (v && key.getState(v.state)) || NONE; };
  const result = (): Result => {
    const f = state();
    return { count: f.ranges.length, at: f.ranges.length ? f.current + 1 : 0 };
  };
  const show = (found: Found): Result => {
    const view = getView();
    if (!view) return { count: 0, at: 0 };
    const hit = found.ranges[found.current];
    const tr = view.state.tr.setMeta(key, found);
    if (hit) tr.setSelection(TextSelection.create(tr.doc, hit.from, hit.to));
    view.dispatch(tr);
    view.dom.querySelector(".find-now")?.scrollIntoView?.({ block: "center", inline: "nearest" });
    return result();
  };
  const searchFrom = (query: string, matchCase: boolean, pos: number) => {
    const view = getView();
    if (!view) return { count: 0, at: 0 };
    const ranges = matchesInDoc(view.state.doc, query, matchCase);
    return show({ query, matchCase, ranges, current: firstFrom(ranges, pos) });
  };

  return {
    host,
    selected: () => {
      const view = getView();
      if (!view) return "";
      const { from, to, $from, $to } = view.state.selection;
      return $from.sameParent($to) ? view.state.doc.textBetween(from, to) : "";
    },
    search: (query, matchCase) => searchFrom(query, matchCase, getView()?.state.selection.from ?? 0),
    step(direction) {
      const f = state();
      if (!f.ranges.length) return result();
      return show({ ...f, current: (f.current + direction + f.ranges.length) % f.ranges.length });
    },
    replace(text) {
      const view = getView(), f = state();
      const hit = f.ranges[f.current];
      if (!view || !hit) return result();
      view.dispatch(view.state.tr.insertText(text, hit.from, hit.to));
      return searchFrom(f.query, f.matchCase, hit.from + text.length);
    },
    replaceAll(text) {
      const view = getView(), f = state();
      if (!view || !f.ranges.length) return result();
      const tr = view.state.tr;
      // Last first, so earlier positions stay put.
      [...f.ranges].reverse().forEach((r) => tr.insertText(text, r.from, r.to));
      view.dispatch(tr);
      return result();
    },
    addNote() {
      const v = getView();
      if (v?.editable) insertNote(v);
    },
    close() {
      const view = getView();
      if (!view) return;
      view.dispatch(view.state.tr.setMeta(key, NONE));
      view.focus();
    },
  };
}
