/**
 * Which app shortcuts apply depends on where the keyboard is: a shortcut must not act on a
 * document hidden behind a dialog, or pull the layout out from under someone typing in a box.
 */
export type KeyContext = "editor" | "field" | "dialog" | "palette";

/** Commands that rearrange the window. */
const LAYOUT = new Set(["view.source", "view.split", "view.visual", "view.sidebar", "view.focus"]);
/** Commands that switch the palette between its modes. */
const PALETTE = new Set(["nav.quickOpen", "ui.commands"]);
/** Text zoom changes no document and moves nothing, so it works wherever the keyboard is. */
const ZOOM = new Set(["view.zoomIn", "view.zoomOut", "view.zoomReset"]);

export function keyContext(target: EventTarget | null, doc: Document = document): KeyContext {
  // Every dialog sits on a ".scrim" covering the window.
  const scrim = doc.querySelector(".scrim");
  if (scrim) return scrim.querySelector(".palette") ? "palette" : "dialog";
  if (!(target instanceof Element)) return "editor";
  // Text boxes first: the diagram's boxes live inside the Visual editor.
  if (target.closest("input, textarea, select")) return "field";
  const editable = target.closest('[contenteditable="true"]');
  return editable && !editable.matches(".ProseMirror, .cm-content") ? "field" : "editor";
}

export function shortcutAllowed(id: string, context: KeyContext): boolean {
  if (ZOOM.has(id)) return true;
  if (context === "dialog") return false;
  if (context === "palette") return PALETTE.has(id);
  if (context === "field") return !LAYOUT.has(id) && id !== "edit.note" && id !== "edit.spelling";
  return true;
}

/** Boxes on a diagram that only apply what was typed when they lose focus. */
export function pendingDiagramText(target: EventTarget | null): HTMLElement | null {
  return target instanceof HTMLElement && target.matches(".diagram-label-input, .dp-text input") ? target : null;
}
