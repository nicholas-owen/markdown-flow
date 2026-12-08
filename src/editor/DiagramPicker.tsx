import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DIAGRAM_GROUPS, DIAGRAM_TYPES, DiagramType, FLOWCHART, matchTypes } from "./diagramTypes";
import { loadUsage, recordUse } from "./diagramUsage";

export interface PickerPlace { x: number; y: number; /** The editor's panel, to stay inside. */ pane: DOMRect }

interface Props {
  place: PickerPlace;
  /** Show each type's Mermaid keyword, which is what the Source editor writes. */
  keywords?: boolean;
  onPick: (type: DiagramType) => void;
  onBack?: () => void;
  onClose: () => void;
}

/**
 * Diagram types as icons, with a line describing the one pointed at: a short row of the ones you
 * use, or everything in groups. Typing searches them all, arrows move and Enter inserts. It never
 * takes the focus from the editor.
 */
export default function DiagramPicker({ place, keywords, onPick, onBack, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState<DiagramType>(FLOWCHART);
  const [all, setAll] = useState(false); // always opens small
  // Read once, so nothing moves while the box is open.
  const [row] = useState(() => loadUsage().row.flatMap((id) => DIAGRAM_TYPES.filter((t) => t.id === id)));
  const grouped = all || !!query;
  const found = grouped ? matchTypes(query) : row;
  const shown = found.includes(current) ? current : found[0];

  const pick = (t: DiagramType) => { recordUse(t.id); onPick(t); };
  const showAll = () => setAll(!all);

  const live = useRef({ query, found, shown, pick, onBack, onClose });
  live.current = { query, found, shown, pick, onBack, onClose };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const l = live.current;
      // Shortcuts such as Ctrl+S carry on as usual.
      if (e.ctrlKey || e.metaKey || e.altKey || e.key === "Shift") return;
      const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (e.key === "Escape") (l.onBack ?? l.onClose)();
      else if (e.key === "Enter") { if (l.shown) l.pick(l.shown); }
      else if (move) {
        const n = l.found.length;
        if (n) setCurrent(l.found[(l.found.indexOf(l.shown!) + move + n) % n]);
      } else if (e.key === "Backspace") setQuery(l.query.slice(0, -1));
      else if (e.key.length === 1) setQuery(l.query + e.key);
      else return l.onClose();
      e.preventDefault();
      e.stopPropagation();
    };
    const outside = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target))) live.current.onClose(); };
    const away = () => live.current.onClose();
    // On the window and capturing, so the keys never reach the editor underneath.
    window.addEventListener("keydown", key, true);
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("resize", away);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("mousedown", outside, true);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", away);
      window.removeEventListener("blur", away);
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const { pane, x, y } = place;
    el.style.maxWidth = `${pane.width - 8}px`;
    el.style.maxHeight = `${Math.min(pane.height - 8, window.innerHeight - 16)}px`;
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.max(pane.left + 4, Math.min(x, pane.right - w - 4))}px`;
    el.style.top = `${Math.max(pane.top + 4, Math.min(y, pane.bottom - h - 4))}px`;
  }, [place, grouped]);

  const icon = (t: DiagramType) => (
    <button
      key={t.id}
      type="button"
      className={t === shown ? "on" : undefined}
      aria-label={`${t.name}: ${t.about}`}
      disabled={!found.includes(t)}
      onMouseEnter={() => setCurrent(t)}
      onFocus={() => setCurrent(t)}
      onClick={() => pick(t)}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d={t.icon} /></svg>
    </button>
  );

  return createPortal(
    <div ref={box} className="dgm" role="dialog" aria-label="Insert a diagram" onMouseDown={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <div className="dgm-head">
        {onBack && (
          <button type="button" className="dgm-back" aria-label="Back" title="Back (Esc)" onClick={onBack}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg>
          </button>
        )}
        <span>{query ? `Filter: ${query}` : "Diagrams"}</span>
        {all && !query && (
          <button type="button" className="dgm-back dgm-less" aria-label="Show fewer diagram types" aria-expanded title="Fewer" onClick={showAll}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 12l5-5 5 5" /></svg>
          </button>
        )}
      </div>
      {grouped ? (
        <div className="dgm-groups">
          {DIAGRAM_GROUPS.map((g) => (
            <div key={g.name} role="group" aria-label={g.name}>
              <p className="dgm-group">{g.name}</p>
              <div className="dgm-row">{g.types.map(icon)}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="dgm-row dgm-short" role="group" aria-label="Your diagrams">
          {row.map(icon)}
          <button type="button" className="dgm-more" aria-label="Show all diagram types" aria-expanded={false} title="All diagrams" onClick={showAll}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5" /></svg>
          </button>
        </div>
      )}
      <div className="dgm-about" aria-live="polite">
        {shown ? (
          <>
            <b>{shown.name}{keywords && <code>{shown.code.split(/\s/)[0]}</code>}</b>
            <span>{shown.about}</span>
          </>
        ) : <span>No diagram matches. Press Backspace.</span>}
      </div>
    </div>,
    document.body,
  );
}
