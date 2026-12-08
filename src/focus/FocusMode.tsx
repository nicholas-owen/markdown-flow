import { ReactNode, useEffect, useRef, useState } from "react";
import { countWords, formatDuration, progress, readNumber } from "./helpers";

interface Props {
  /** The document's Markdown, for the word count. */
  text: string;
  onExit: () => void;
  /** The visual editor. */
  children: ReactNode;
}

const KEY_GOAL = "mf-focus-goal";
const KEY_TYPEWRITER = "mf-focus-typewriter";
const KEY_DIM = "mf-focus-dim";

const flag = (key: string, fallback: boolean) => {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v === "on"; } catch { return fallback; }
};
const save = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* ignore */ } };

const RING = 2 * Math.PI * 12;

/** Distraction-free writing view: one column of text, the current paragraph lit, a quiet bar. */
export default function FocusMode({ text, onExit, children }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [goal, setGoal] = useState(() => readNumber((() => { try { return localStorage.getItem(KEY_GOAL); } catch { return null; } })(), 1000));
  const [editing, setEditing] = useState(false);
  const [typewriter, setTypewriter] = useState(() => flag(KEY_TYPEWRITER, true));
  const [dim, setDim] = useState(() => flag(KEY_DIM, true));
  const [seconds, setSeconds] = useState(0);
  const [idle, setIdle] = useState(false);

  const words = countWords(text);

  // The editor uses Escape to select the paragraph around the cursor, which would keep it from
  // ever leaving focus mode, so take the key before the editor does. Anything that popped up
  // over the page (menus, toolbar) has had it first and marked it as used.
  const exit = useRef(onExit);
  exit.current = onExit;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !(e.target as Element).classList?.contains("ProseMirror")) return;
      e.preventDefault();
      e.stopPropagation();
      exit.current();
    };
    el.addEventListener("keydown", onKey, true);
    return () => el.removeEventListener("keydown", onKey, true);
  }, []);

  // Session timer.
  useEffect(() => {
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // The bar fades while you type and returns when the mouse moves.
  useEffect(() => {
    let timer = 0;
    const wake = () => { setIdle(false); window.clearTimeout(timer); timer = window.setTimeout(() => setIdle(true), 3000); };
    wake();
    window.addEventListener("mousemove", wake);
    window.addEventListener("keydown", wake);
    return () => { window.clearTimeout(timer); window.removeEventListener("mousemove", wake); window.removeEventListener("keydown", wake); };
  }, []);

  // Typewriter scrolling: keep the line being written a little above the middle of the window.
  useEffect(() => {
    if (!typewriter) return;
    let frame = 0;
    const centre = () => {
      const host = root.current?.querySelector<HTMLElement>(".visual-host");
      const pm = host?.querySelector(".ProseMirror");
      const sel = window.getSelection();
      if (!host || !pm || !sel || !sel.rangeCount || !sel.anchorNode || !pm.contains(sel.anchorNode)) return;
      const range = sel.getRangeAt(0).cloneRange();
      range.collapse(false);
      let rect: DOMRect | undefined = range.getClientRects()[0];
      if (!rect || (rect.height === 0 && rect.top === 0)) {
        const node = sel.focusNode;
        const el = node instanceof Element ? node : node?.parentElement;
        rect = el?.getBoundingClientRect();
      }
      if (!rect) return;
      const box = host.getBoundingClientRect();
      const delta = rect.top + rect.height / 2 - (box.top + box.height * 0.45);
      if (Math.abs(delta) > 8) host.scrollBy({ top: delta, behavior: "smooth" });
    };
    const onSel = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(centre); };
    document.addEventListener("selectionchange", onSel);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("selectionchange", onSel); };
  }, [typewriter]);

  const commitGoal = (raw: string) => {
    const g = readNumber(raw.replace(/[, ]/g, ""), goal);
    setGoal(g);
    save(KEY_GOAL, String(g));
    setEditing(false);
  };

  const frac = progress(words, goal);

  return (
    <div className={"focus-shell" + (dim ? " dim" : "")} ref={root}>
      {children}

      <div className={"focus-bar" + (idle ? " idle" : "")} role="toolbar" aria-label="Focus mode">
        <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true" className="focus-ring">
          <circle cx="15" cy="15" r="12" fill="none" stroke="var(--border)" strokeWidth="3.5" />
          <circle cx="15" cy="15" r="12" fill="none" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round"
            strokeDasharray={`${RING * frac} ${RING}`} transform="rotate(-90 15 15)" />
        </svg>
        <span className="focus-words" aria-live="off">
          <b>{words.toLocaleString()}</b>
          <span className="muted"> of </span>
          {editing ? (
            <input
              className="focus-goal"
              type="text"
              inputMode="numeric"
              defaultValue={String(goal)}
              aria-label="Word goal"
              autoFocus
              onBlur={(e) => commitGoal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); commitGoal((e.target as HTMLInputElement).value); }
                else if (e.key === "Escape") { e.stopPropagation(); setEditing(false); }
              }}
            />
          ) : (
            <button type="button" className="focus-goal-btn" onClick={() => setEditing(true)} title="Set your word goal">
              {goal.toLocaleString()} words
            </button>
          )}
        </span>
        <span className="focus-sep" />
        <span className="focus-time" title="Time in focus mode">{formatDuration(seconds)}</span>
        <span className="focus-sep" />
        <button type="button" className="focus-toggle" role="switch" aria-checked={typewriter}
          onClick={() => { setTypewriter(!typewriter); save(KEY_TYPEWRITER, typewriter ? "off" : "on"); }}>
          Typewriter<span className="knob" aria-hidden="true" />
        </button>
        <button type="button" className="focus-toggle" role="switch" aria-checked={dim}
          onClick={() => { setDim(!dim); save(KEY_DIM, dim ? "off" : "on"); }}>
          Dim<span className="knob" aria-hidden="true" />
        </button>
        <button type="button" className="focus-exit" onClick={onExit}>Exit · Esc</button>
      </div>
    </div>
  );
}
