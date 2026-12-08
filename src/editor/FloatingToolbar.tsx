import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { EditorView } from "@milkdown/kit/prose/view";
import { formatKeys } from "../commands/keys";
import { Box, placeBubble } from "./toolbarPlace";
import { insertNote } from "./noteView";
import DiagramPicker, { PickerPlace } from "./DiagramPicker";
import {
  Formats, formatsAt, hasFormattableSelection, insertBlock, Insert, Level, onEmptyLine,
  setLevel, toggleInline, toggleList, toggleQuote,
} from "./selectionFormat";

const LEVELS: { level: Level; label: string }[] = [
  { level: 0, label: "Text" },
  { level: 1, label: "Heading 1" },
  { level: 2, label: "Heading 2" },
  { level: 3, label: "Heading 3" },
];

const INSERTS: { what: Insert; label: string }[] = [
  { what: "table", label: "Table" },
  { what: "diagram", label: "Mermaid diagram" },
  { what: "code", label: "Code block" },
  { what: "divider", label: "Divider" },
  { what: "note", label: "Note" },
];

const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;

type Place =
  | { kind: "selection"; x: number; top: number; bottom: number; formats: Formats; pane: Box }
  | { kind: "line"; left: number; middle: number; pane: Box };

/**
 * The Visual editor's floating tools: a bubble of formats above selected text, and a "+" beside
 * an empty line for things to insert. Both stay inside the editor's panel and never take the focus.
 */
export default function FloatingToolbar({ getView }: { getView: () => EditorView | null }) {
  const [place, setPlace] = useState<Place | null>(null);
  const [menu, setMenu] = useState(false);
  const [diagrams, setDiagrams] = useState<PickerPlace | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  // While the mouse is selecting, stay out of its way.
  const dragging = useRef(false);
  // Escape hides the tools until the selection changes.
  const dismissed = useRef("");
  const getViewRef = useRef(getView);
  getViewRef.current = getView;

  const measure = useCallback((): Place | null => {
    const view = getViewRef.current();
    if (!view || !view.hasFocus() || dragging.current || !view.editable) return null;
    const { state } = view;
    const key = `${state.selection.from}:${state.selection.to}`;
    if (dismissed.current === key) return null;
    dismissed.current = "";
    const host = view.dom.closest(".visual-host");
    if (!host) return null;
    const r = host.getBoundingClientRect();
    // The part of the panel's inside that is on screen, without its scrollbars.
    const pane: Box = { left: r.left, top: r.top, right: r.left + host.clientWidth, bottom: r.top + host.clientHeight };
    const visible = (y: number) => y >= pane.top && y <= pane.bottom;

    if (hasFormattableSelection(state)) {
      const a = view.coordsAtPos(state.selection.from);
      const b = view.coordsAtPos(state.selection.to, -1);
      if (!visible(a.top) && !visible(b.bottom)) return null;
      const x = Math.abs(a.top - b.top) < 4 ? (a.left + b.right) / 2 : a.left;
      return { kind: "selection", x, top: a.top, bottom: b.bottom, formats: formatsAt(state), pane };
    }
    if (onEmptyLine(state)) {
      const at = view.coordsAtPos(state.selection.from);
      const middle = (at.top + at.bottom) / 2;
      return visible(middle) ? { kind: "line", left: at.left, middle, pane } : null;
    }
    return null;
  }, []);

  const refresh = useCallback(() => {
    // After the editor has caught up with the browser's selection.
    requestAnimationFrame(() => setPlace(measure()));
  }, [measure]);

  useEffect(() => {
    const own = (t: EventTarget | null) => t instanceof Node && !!bar.current?.contains(t);
    const down = (e: MouseEvent) => {
      if (own(e.target)) return;
      dragging.current = true;
      dismissed.current = "";
      setMenu(false);
      setPlace(null);
    };
    const up = () => { dragging.current = false; refresh(); };
    const changed = () => { setMenu(false); refresh(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !bar.current) return;
      // The "+" beside an empty line is not something to close first, unless its list is open.
      if (bar.current.classList.contains("ft-line") && !bar.current.querySelector(".ft-menu")) return;
      const sel = getViewRef.current()?.state.selection;
      if (sel) dismissed.current = `${sel.from}:${sel.to}`;
      e.preventDefault(); // so Escape does not also leave focus mode
      setMenu(false);
      setPlace(null);
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("mouseup", up, true);
    document.addEventListener("selectionchange", changed);
    document.addEventListener("keydown", key, true);
    document.addEventListener("keyup", refresh);
    document.addEventListener("focusin", refresh);
    document.addEventListener("focusout", refresh);
    document.addEventListener("scroll", refresh, true);
    window.addEventListener("resize", refresh);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("mouseup", up, true);
      document.removeEventListener("selectionchange", changed);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("keyup", refresh);
      document.removeEventListener("focusin", refresh);
      document.removeEventListener("focusout", refresh);
      document.removeEventListener("scroll", refresh, true);
      window.removeEventListener("resize", refresh);
    };
  }, [refresh]);

  // Keep the tools, and any list they open, inside the panel.
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el || !place) return;
    const { pane } = place;
    if (place.kind === "selection") {
      // A narrow panel wraps the buttons onto a second row.
      el.style.maxWidth = `${pane.right - pane.left - 8}px`;
      el.style.left = el.style.top = "0px";
      const at = placeBubble(pane, { width: el.offsetWidth, height: el.offsetHeight }, place);
      el.style.left = `${at.left}px`;
      el.style.top = `${at.top}px`;
    } else {
      el.style.left = `${Math.max(pane.left + 4, place.left - 30)}px`;
      el.style.top = `${Math.max(pane.top, Math.min(pane.bottom - 22, place.middle - 11))}px`;
    }
    const list = el.querySelector<HTMLElement>(".ft-menu");
    if (list) {
      delete list.dataset.up;
      if (list.getBoundingClientRect().bottom > pane.bottom - 4) list.dataset.up = "";
    }
  }, [place, menu]);

  if (!place && !diagrams) return null;

  const act = (run: (view: EditorView) => void) => {
    const view = getViewRef.current();
    if (!view) return;
    run(view);
    view.focus();
    setMenu(false);
    refresh();
  };

  if (diagrams) {
    return (
      <DiagramPicker
        place={diagrams}
        onPick={(type) => { setDiagrams(null); act((v) => insertBlock(v, "diagram", undefined, type.code)); }}
        onClose={() => setDiagrams(null)}
      />
    );
  }
  if (!place) return null;

  const button = (label: string, on: boolean, run: (view: EditorView) => void, content: ReactNode, keys?: string) => (
    <button
      type="button"
      className="ft-btn"
      aria-label={label}
      aria-pressed={on}
      title={keys ? `${label} (${formatKeys(keys)})` : label}
      onClick={() => act(run)}
    >
      {content}
    </button>
  );

  // Pressing on the tools must not move the focus, or the selection would be lost.
  const keep = (e: React.MouseEvent) => e.preventDefault();

  if (place.kind === "line") {
    return createPortal(
      <div ref={bar} className="ft-line" onMouseDown={keep}>
        <button type="button" className="ft-plus" aria-label="Insert" title="Insert a table, diagram, code block or divider" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <Icon><path d="M10 5v10M5 10h10" /></Icon>
        </button>
        {menu && (
          <div className="ft-menu" role="menu">
            {INSERTS.map((i) => (
              <button key={i.what} type="button" role="menuitem" onClick={() => {
                const { what } = i;
                // Not through act(), which would take the focus back from the note's box.
                if (what === "note") { setMenu(false); setPlace(null); const v = getViewRef.current(); if (v) insertNote(v); return; }
                if (what !== "diagram") return act((v) => insertBlock(v, what));
                const pane = getViewRef.current()?.dom.closest(".visual-host")?.getBoundingClientRect();
                const at = bar.current?.getBoundingClientRect();
                setMenu(false);
                if (pane && at) setDiagrams({ x: at.left, y: at.bottom + 4, pane });
              }}>{i.label}</button>
            ))}
          </div>
        )}
      </div>,
      document.body,
    );
  }

  const note = (
    <button type="button" className="ft-btn" aria-label="Add note" title="Add note" onClick={() => {
      const v = getViewRef.current();
      setPlace(null);
      if (v) insertNote(v);
    }}>
      <Icon><path d="M3 4h14v10H9l-4 3v-3H3zM10 6.5v5M7.5 9h5" /></Icon>
    </button>
  );

  const f = place.formats;
  return createPortal(
    <div ref={bar} className="ft-bar" role="toolbar" aria-label="Format selection" onMouseDown={keep}>
      {!f.inTable && (
        <>
          <button type="button" className="ft-btn ft-level" aria-label="Text style" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            {LEVELS.find((l) => l.level === f.level)?.label ?? "Style"}
            <Icon><path d="M6 8l4 4 4-4" /></Icon>
          </button>
          {menu && (
            <div className="ft-menu" role="menu">
              {LEVELS.map((l) => (
                <button key={l.level} type="button" role="menuitemradio" aria-checked={l.level === f.level} onClick={() => act((v) => setLevel(v, l.level))}>{l.label}</button>
              ))}
            </div>
          )}
          <span className="ft-sep" />
        </>
      )}
      {button("Bold", f.marks.has("strong"), (v) => toggleInline(v, "strong"), <Icon><path d="M6 4h5a3 3 0 010 6H6zM6 10h6a3 3 0 010 6H6z" /></Icon>, "Mod+B")}
      {button("Italic", f.marks.has("emphasis"), (v) => toggleInline(v, "emphasis"), <Icon><path d="M9 4h6M5 16h6M12 4L8 16" /></Icon>, "Mod+I")}
      {button("Strikethrough", f.marks.has("strike_through"), (v) => toggleInline(v, "strike_through"), <Icon><path d="M4 10h12M14 6.5C13.5 5 12 4 10 4 7.8 4 6.2 5.200 6.200 7M6 13.500C6.5 15 8 16 10 16c2.2 0 3.8-1.2 3.8-3" /></Icon>)}
      {button("Code", f.marks.has("inlineCode"), (v) => toggleInline(v, "inlineCode"), <Icon><path d="M7 6l-4 4 4 4M13 6l4 4-4 4" /></Icon>, "Mod+E")}
      {!f.inTable && (
        <>
          <span className="ft-sep" />
          {button("Bulleted list", f.list === "bullet_list", (v) => toggleList(v, "bullet_list"), <Icon><path d="M8 5h9M8 10h9M8 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01" /></Icon>)}
          {button("Numbered list", f.list === "ordered_list", (v) => toggleList(v, "ordered_list"), <Icon><path d="M9 5h8M9 10h8M9 15h8M3 4l1.5-1v4M3 13h2.5L3 17h2.500" /></Icon>)}
          {button("Quote", f.quote, toggleQuote, <Icon><path d="M4 4v12M8 6h9M8 10h9M8 14h6" /></Icon>)}
        </>
      )}
      <span className="ft-sep" />
      {note}
    </div>,
    document.body,
  );
}
