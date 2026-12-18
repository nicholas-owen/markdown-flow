/**
 * Notes in the Visual editor: each note (`<!-- mf-note: ... -->`) shows as a small speech
 * bubble. Clicking it opens a box to read, change or delete the note. Other comments are
 * ordinary HTML, and show as written.
 */
import { htmlSchema } from "@milkdown/kit/preset/commonmark";
import { $remark, $view } from "@milkdown/kit/utils";
import type { Node as PmNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView, NodeView } from "@milkdown/kit/prose/view";
import { remarkNoteLines } from "./noteLines";
import { EMPTY_NOTE, isNote, noteHtml, noteText } from "./notes";

const BUBBLE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z"/></svg>';

let closeOpen: (() => void) | null = null;

/** Where the note at `pos` sits, which decides how its text can be written. */
function placeOf(view: EditorView, pos: number) {
  const $pos = view.state.doc.resolve(pos);
  let inTable = false;
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === "table") inTable = true;
  return { alone: $pos.parent.type.name === "paragraph" && $pos.parent.childCount === 1, inTable };
}

/** Removes a note, along with the space before it, or its whole line if it had one to itself. */
export function deleteNote(view: EditorView, pos: number): void {
  const { state } = view;
  const node = state.doc.nodeAt(pos);
  if (!node) return;
  const $pos = state.doc.resolve(pos);
  // An empty paragraph would be written into the file as "<br />".
  if (placeOf(view, pos).alone && $pos.depth && $pos.node(-1).childCount > 1) {
    view.dispatch(state.tr.delete($pos.before(), $pos.after()));
    return;
  }
  const before = $pos.nodeBefore;
  const space = before?.isText && before.text!.endsWith(" ") ? 1 : 0;
  view.dispatch(state.tr.delete(pos - space, pos + node.nodeSize));
}

/**
 * Opens the box for the note at `pos`. A note left with no text is removed. With `focus` off
 * the keyboard stays where it is, and the box only shows the note until clicked in.
 */
export function openNote(view: EditorView, pos: number, { focus = true } = {}): void {
  closeOpen?.();
  const node = view.state.doc.nodeAt(pos);
  const anchor = view.nodeDOM(pos);
  if (!node || !(anchor instanceof HTMLElement)) return;
  const original: string = node.attrs.value;
  const before = noteText(original);

  const box = document.createElement("div");
  box.className = "note-pop";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Note");
  const text = document.createElement("textarea");
  text.value = before;
  text.placeholder = "Write a note";
  text.setAttribute("aria-label", "Note text");
  const actions = document.createElement("div");
  const button = (label: string) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    actions.append(b);
    return b;
  };
  const remove = button("Delete");
  const done = button("Done");
  box.append(text, actions);
  if (!view.editable) { text.readOnly = true; remove.hidden = true; }
  document.body.append(box);

  const at = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(at.left - 12, window.innerWidth - box.offsetWidth - 8))}px`;
  const below = at.bottom + 6;
  box.style.top = `${below + box.offsetHeight > window.innerHeight - 8 ? Math.max(8, at.top - box.offsetHeight - 6) : below}px`;

  const close = (action: "keep" | "delete" | "cancel") => {
    if (closeOpen !== dismiss) return;
    closeOpen = null;
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("scroll", scrolled, true);
    document.removeEventListener("keydown", typedElsewhere, true);
    box.remove();
    // The document may have been reloaded underneath the box.
    if (view.isDestroyed || !view.editable) return;
    const now = view.state.doc.nodeAt(pos);
    if (!now || now.attrs.value !== original) return;
    // A note that was only shown, and not touched, is left alone even if it is empty.
    if (action === "keep" && !focus && text.value === before) return;
    const value = action === "cancel" ? before : text.value.trim();
    if (action === "delete" || !value) { deleteNote(view, pos); return; }
    if (value === before) return;
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, value: noteHtml(value, placeOf(view, pos)) }));
  };
  const dismiss = () => close("keep");
  const outside = (e: Event) => { if (!box.contains(e.target as Node)) close("keep"); };
  const scrolled = (e: Event) => { if (!box.contains(e.target as Node)) close("keep"); };
  // Typing in the editor, while the box is only showing, puts it away.
  const typedElsewhere = (e: KeyboardEvent) => { if (!box.contains(e.target as Node)) close("keep"); };
  closeOpen = dismiss;

  const finish = (action: "keep" | "delete" | "cancel") => { close(action); if (!view.isDestroyed) view.focus(); };
  remove.addEventListener("click", () => finish("delete"));
  done.addEventListener("click", () => finish("keep"));
  box.addEventListener("keydown", (e) => {
    e.stopPropagation(); // the app's shortcuts are not for the note
    if (e.key === "Escape") { e.preventDefault(); finish("cancel"); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish("keep"); }
  });
  document.addEventListener("mousedown", outside, true);
  document.addEventListener("scroll", scrolled, true);
  document.addEventListener("keydown", typedElsewhere, true);
  if (focus) text.focus();
}

/** Opens the box for the note drawn as `mark`. */
export function showNote(view: EditorView, mark: Element, options?: { focus?: boolean }): void {
  let found = -1;
  view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.type.name === "html" && view.nodeDOM(pos) === mark) found = pos;
  });
  if (found >= 0) openNote(view, found, options);
}

/**
 * Adds an empty note and opens it: after the selected text, or at `pos`, past the end of any
 * word there. Where text cannot go (a diagram, code, between blocks) it gets its own line.
 */
export function insertNote(view: EditorView, pos?: number): void {
  const { state } = view;
  const html = state.schema.nodes.html;
  if (!html) return;
  const note = html.create({ value: EMPTY_NOTE });
  let at = pos ?? state.selection.to;
  at = Math.max(0, Math.min(at, state.doc.content.size));
  let $at = state.doc.resolve(at);
  let tr = state.tr;
  if ($at.parent.inlineContent && !$at.parent.type.spec.code) {
    while (at < $at.end() && /[\p{L}\p{N}]/u.test(state.doc.textBetween(at, at + 1))) at++;
    const space = at > $at.start() && !/\s$/.test(state.doc.textBetween(at - 1, at)) ? " " : "";
    if (space) tr.insertText(space, at);
    at += space.length;
    tr.insert(at, note);
  } else {
    if ($at.depth) at = $at.after(1);
    tr = tr.insert(at, state.schema.nodes.paragraph.create(null, note));
    at += 1;
  }
  $at = tr.doc.resolve(at + note.nodeSize);
  tr.setSelection(TextSelection.near($at));
  view.dispatch(tr);
  openNote(view, at);
}

/** Reads text written after a comment on the same line as ordinary text. */
export const noteLines = $remark("noteLines", () => remarkNoteLines);

/** Draws raw HTML as Milkdown does, except notes, which become the bubble. */
export const noteView = $view(htmlSchema.node, () => (initial: PmNode, view: EditorView, getPos): NodeView => {
  const dom = document.createElement("span");
  const draw = (node: PmNode) => {
    const value: string = node.attrs.value ?? "";
    dom.dataset.type = "html";
    dom.dataset.value = value;
    if (!isNote(value)) {
      dom.className = "";
      dom.textContent = value;
      return;
    }
    const label = noteText(value);
    dom.className = "mf-note";
    dom.innerHTML = BUBBLE;
    dom.title = label || "Empty note";
    dom.setAttribute("role", "button");
    dom.setAttribute("aria-label", `Note: ${label}`);
  };
  draw(initial);
  dom.addEventListener("click", (e) => {
    const pos = getPos();
    if (pos == null || !dom.classList.contains("mf-note")) return;
    e.preventDefault();
    openNote(view, pos);
  });
  return {
    dom,
    update(next) {
      if (next.type !== initial.type) return false;
      draw(next);
      return true;
    },
    stopEvent: (e) => dom.classList.contains("mf-note") && e.type !== "dragstart",
    ignoreMutation: () => true,
  };
});
