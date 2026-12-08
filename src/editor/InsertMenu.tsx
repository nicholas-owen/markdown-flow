import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Insert } from "./selectionFormat";
import DiagramPicker from "./DiagramPicker";
import type { DiagramType } from "./diagramTypes";

export type Inserter = (what: Insert, diagram?: DiagramType) => void;

interface Props {
  /** Visual shows tiles with pictures; Source lists the Markdown each one writes. */
  variant: "visual" | "source";
  host: RefObject<HTMLElement | null>;
  hasSelection: () => boolean;
  /** For a click at this point, gives the function that inserts there. */
  at: (x: number, y: number) => Inserter | null;
}

const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;

const ITEMS: { what: Insert; label: string; long: string; mark: string; icon: ReactNode }[] = [
  { what: "table", label: "Table", long: "Table", mark: "| |", icon: <path d="M3 4h14v12H3zM3 8h14M8 8v8M13 8v8" /> },
  { what: "diagram", label: "Diagram", long: "Mermaid diagram", mark: "-->", icon: <path d="M7 3h6v4H7zM3 13h5v4H3zM12 13h5v4h-5zM10 7v3M5.5 13v-3h9v3" /> },
  { what: "code", label: "Code", long: "Code block", mark: "```", icon: <path d="M7 6l-4 4 4 4M13 6l4 4-4 4" /> },
  { what: "divider", label: "Divider", long: "Divider", mark: "---", icon: <path d="M3 10h14M6 5h8M6 15h8" /> },
  { what: "note", label: "Note", long: "Note", mark: "<!--", icon: <path d="M3 4h14v10H9l-4 3v-3H3z" /> },
];

/**
 * Right-click in an editor, with nothing selected, for things to insert there. With a selection,
 * or with Shift held, the system's own menu opens as usual.
 */
export default function InsertMenu({ variant, host, hasSelection, at }: Props) {
  const [open, setOpen] = useState<{ x: number; y: number; insert: Inserter } | null>(null);
  /** Whether the diagram types are showing in place of the first choices. */
  const [types, setTypes] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const props = useRef({ hasSelection, at });
  props.current = { hasSelection, at };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    // Asked before the click lands: macOS selects the word under a right-click.
    let selected = false;
    const down = (e: MouseEvent) => { if (e.button === 2) selected = props.current.hasSelection(); };
    const context = (e: MouseEvent) => {
      const target = e.target as Element;
      if (e.shiftKey || selected || !target.closest(".cm-content, .cm-scroller, .ProseMirror")) return;
      if (target.closest("input, textarea")) return;
      const insert = props.current.at(e.clientX, e.clientY);
      if (!insert) return;
      e.preventDefault();
      setTypes(false);
      setOpen({ x: e.clientX, y: e.clientY, insert });
    };
    el.addEventListener("mousedown", down, true);
    el.addEventListener("contextmenu", context, true);
    return () => {
      el.removeEventListener("mousedown", down, true);
      el.removeEventListener("contextmenu", context, true);
    };
  }, [host]);

  useEffect(() => {
    // The diagram picker looks after itself.
    if (!open || types) return;
    const close = () => setOpen(null);
    const outside = (e: Event) => { if (!(e.target instanceof Node && menu.current?.contains(e.target))) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); }
      if (e.key !== "Shift") close();
    };
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("scroll", close, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("mousedown", outside, true);
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [open, types]);

  // At the pointer, kept inside the editor's panel.
  useLayoutEffect(() => {
    const el = menu.current;
    const pane = host.current?.getBoundingClientRect();
    if (!el || !pane || !open) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    el.style.left = `${Math.max(4, Math.min(open.x, pane.right - w - 4))}px`;
    el.style.top = `${Math.max(4, open.y + h > pane.bottom - 4 ? open.y - h : open.y)}px`;
  }, [open, types, host]);

  if (!open) return null;
  if (types) {
    const pane = host.current?.getBoundingClientRect();
    if (!pane) return null;
    return (
      <DiagramPicker
        place={{ x: open.x, y: open.y, pane }}
        keywords={variant === "source"}
        onPick={(type) => { setOpen(null); open.insert("diagram", type); }}
        onBack={() => setTypes(false)}
        onClose={() => setOpen(null)}
      />
    );
  }
  return createPortal(
    <div ref={menu} className={`im im-${variant}`} onMouseDown={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <div className="im-items" role="menu" aria-label="Insert">
        {ITEMS.map((i) => (
          <button key={i.what} type="button" role="menuitem" aria-label={`Insert ${i.long.toLowerCase()}`} onClick={() => { if (i.what === "diagram") setTypes(true); else { setOpen(null); open.insert(i.what); } }}>
            {variant === "visual" ? <><Icon>{i.icon}</Icon>{i.label}</> : <><code>{i.mark}</code>{i.long}</>}
          </button>
        ))}
      </div>
      <p className="im-hint">Shift+right-click for Paste</p>
    </div>,
    document.body,
  );
}
