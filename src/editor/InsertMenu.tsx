import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Insert } from "./selectionFormat";
import DiagramPicker from "./DiagramPicker";
import type { DiagramType } from "./diagramTypes";
import { addWord, checkWord, ignoreWord, onOpenSpellingMenu, suggestions, type SpellingHit } from "../spelling/spelling";

export type Inserter = (what: Insert, diagram?: DiagramType) => void;

interface Props {
  /** Visual shows tiles with pictures; Source lists the Markdown each one writes. */
  variant: "visual" | "source";
  host: RefObject<HTMLElement | null>;
  hasSelection: () => boolean;
  /** For a click at this point, gives the function that inserts there. */
  at: (x: number, y: number) => Inserter | null;
  /** The misspelt word that this underline marks. */
  spellingAt: (underline: Element) => SpellingHit | null;
  /** The word the cursor is in, right or wrong, and where to open the menu for it. */
  spellingAtCursor: () => { hit: SpellingHit; x: number; y: number } | null;
}

interface Open {
  x: number;
  y: number;
  insert: Inserter;
  hit: SpellingHit | null;
  /** Opened with the keyboard, so the corrections show at once and the first takes the focus. */
  keyboard: boolean;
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
 * Right-click in an editor, with nothing selected, for things to insert there. On a misspelt
 * word, a Spelling submenu with corrections comes first. With a selection, or with Shift held, the system's own menu
 * opens as usual.
 */
export default function InsertMenu({ variant, host, hasSelection, at, spellingAt, spellingAtCursor }: Props) {
  const [open, setOpen] = useState<Open | null>(null);
  /** Corrections for the word clicked: null while they are looked up. */
  const [fixes, setFixes] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Whether the Spelling submenu is showing, and whether the keyboard goes to it. */
  const [sub, setSub] = useState<"mouse" | "keyboard" | null>(null);
  const parent = useRef<HTMLButtonElement>(null);
  const flyout = useRef<HTMLDivElement>(null);
  /** Whether the diagram types are showing in place of the first choices. */
  const [types, setTypes] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const props = useRef({ hasSelection, at, spellingAt, spellingAtCursor });
  props.current = { hasSelection, at, spellingAt, spellingAtCursor };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const show = (next: Open) => {
      setTypes(false);
      setFixes(null);
      setProblem(null);
      setSub(next.keyboard ? "keyboard" : null);
      setOpen(next);
    };
    // Asked before the click lands: macOS selects the word under a right-click.
    let selected = false;
    const down = (e: MouseEvent) => { if (e.button === 2) selected = props.current.hasSelection(); };
    const context = (e: MouseEvent) => {
      const target = e.target as Element;
      // The underline itself has to be under the pointer, not just the nearest text.
      const underline = target.closest(".misspelt");
      const hit = underline ? props.current.spellingAt(underline) : null;
      // What is selected now: on Windows and Linux a right-click elsewhere has just cleared it,
      // though the editor may not have heard yet. A misspelt word that is itself selected
      // (double-clicked, say) still gets corrections.
      const now = window.getSelection()?.toString().trim() ?? "";
      const kept = selected && !!now && now !== hit?.word;
      if (e.shiftKey || kept || !target.closest(".cm-content, .cm-scroller, .ProseMirror")) return;
      if (target.closest("input, textarea")) return;
      const insert = props.current.at(e.clientX, e.clientY);
      if (!insert) return;
      e.preventDefault();
      // Below a misspelt word, so it can still be read.
      const y = hit && underline ? Math.max(e.clientY, underline.getBoundingClientRect().bottom + 2) : e.clientY;
      show({ x: e.clientX, y, insert, hit, keyboard: false });
    };
    // Asked for with the keyboard, for the word at the cursor.
    const stop = onOpenSpellingMenu(el, (none) => {
      const word = props.current.spellingAtCursor();
      const insert = word && props.current.at(word.x, word.y);
      if (!word || !insert) { none(); return; }
      void checkWord(word.hit.word).catch(() => false).then((wrong) => {
        if (wrong) show({ x: word.x, y: word.y, insert, hit: word.hit, keyboard: true });
        else none();
      });
    });
    el.addEventListener("mousedown", down, true);
    el.addEventListener("contextmenu", context, true);
    return () => {
      el.removeEventListener("mousedown", down, true);
      el.removeEventListener("contextmenu", context, true);
      stop();
    };
  }, [host]);

  const hit = open?.hit ?? null;
  useEffect(() => {
    if (!hit) return;
    let gone = false;
    suggestions(hit.word)
      .then((found) => { if (!gone) setFixes(found); })
      .catch(() => { if (!gone) { setFixes([]); setProblem("Corrections could not be looked up."); } });
    return () => { gone = true; };
  }, [hit]);

  useEffect(() => {
    if (sub === "keyboard" && fixes) flyout.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
  }, [sub, fixes]);

  useEffect(() => {
    // The diagram picker looks after itself.
    if (!open || types) return;
    const close = () => setOpen(null);
    const outside = (e: Event) => { if (!(e.target instanceof Node && menu.current?.contains(e.target))) close(); };
    const key = (e: KeyboardEvent) => {
      const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
      // The arrows stay within the submenu, or within the menu itself.
      const inSub = !!flyout.current?.contains(document.activeElement);
      const list = items.filter((i) => !!flyout.current?.contains(i) === inSub);
      if ((inSub && e.key === "ArrowLeft") || (document.activeElement === parent.current && e.key === "ArrowRight")) {
        e.preventDefault();
        e.stopPropagation();
        setSub(inSub ? null : "keyboard");
        if (inSub) parent.current?.focus({ preventScroll: true });
        return;
      }
      const now = list.indexOf(document.activeElement as HTMLElement);
      const step = e.key === "ArrowDown" || (now >= 0 && e.key === "ArrowRight") ? 1 : e.key === "ArrowUp" || (now >= 0 && e.key === "ArrowLeft") ? -1 : 0;
      if (step && list.length) {
        e.preventDefault();
        e.stopPropagation();
        list[now < 0 ? (step > 0 ? 0 : list.length - 1) : (now + step + list.length) % list.length].focus({ preventScroll: true });
        return;
      }
      if (now >= 0 && (e.key === "Enter" || e.key === " ")) return; // presses the button
      if (e.key === "Escape" || (now >= 0 && e.key === "Tab")) {
        e.preventDefault();
        e.stopPropagation();
        if (now >= 0 || open.keyboard) open.hit?.focus();
      }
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

  // The submenu goes beside the menu, on whichever side has room.
  useLayoutEffect(() => {
    const el = flyout.current, box = menu.current?.getBoundingClientRect(), row = parent.current?.getBoundingClientRect();
    if (!el || !box || !row) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const right = box.right + 4, left = box.left - w - 4;
    el.style.left = `${right + w <= window.innerWidth - 4 ? right : Math.max(4, left)}px`;
    el.style.top = `${Math.max(4, Math.min(row.top - 7, window.innerHeight - h - 4))}px`;
  }, [open, sub, fixes, problem]);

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
  const finish = (hit: SpellingHit, act: () => void) => { setOpen(null); act(); hit.focus(); };
  return createPortal(
    <div ref={menu} className={`im im-${variant}`} onMouseDown={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      {hit && (
        <div className="im-parent">
          <button
            ref={parent}
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={!!sub}
            onMouseEnter={() => setSub((s) => s ?? "mouse")}
            onClick={(e) => setSub(e.detail === 0 ? "keyboard" : "mouse")}
          >
            {variant === "visual" ? <Icon><path d="M2.5 12l3-8 3 8M3.6 9.2h3.8M11 12V4h2.2a2 2 0 010 4H11h2.6a2 2 0 010 4zM8 16l2 2 5-4" /></Icon> : <code>abc</code>}
            <span>Spelling</span>
            <svg className="im-more" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" /></svg>
          </button>
        </div>
      )}
      {hit && sub && (
        <div ref={flyout} className="im-spell" role="menu" aria-label={`Spelling: ${hit.word}`}>
          {fixes?.map((fix) => (
            <button key={fix} type="button" role="menuitem" className="im-fix" onClick={() => { setOpen(null); hit.replace(fix); }}>{fix}</button>
          ))}
          {!fixes?.length && <p role="status">{problem ?? (fixes ? "No corrections found" : "Looking up…")}</p>}
          <div className="im-sep" role="separator" />
          <button type="button" role="menuitem" onClick={() => {
            addWord(hit.word).then(() => finish(hit, () => {}), () => { setFixes((f) => f ?? []); setProblem("The word could not be added."); });
          }}>Add to dictionary</button>
          <button type="button" role="menuitem" title="Until markdown-flow closes" onClick={() => finish(hit, () => ignoreWord(hit.word))}>Ignore</button>
          {!!fixes?.length && problem && <p role="status">{problem}</p>}
        </div>
      )}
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
