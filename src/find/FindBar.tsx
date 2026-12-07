import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { FindTarget, Result } from "./find";

interface Props {
  target: FindTarget;
  /** Open with the replace row showing. */
  replacing: boolean;
  /** Changes each time the shortcut is pressed again, to take the keyboard back. */
  nonce: number;
  onClose: () => void;
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

/** The find (and replace) bar, floating in the top corner of the editor it searches. */
export default function FindBar({ target, replacing, nonce, onClose }: Props) {
  const [query, setQuery] = useState(() => target.selected());
  const [text, setText] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [replace, setReplace] = useState(replacing);
  const [result, setResult] = useState<Result>({ count: 0, at: 0 });
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); input.current?.select(); }, [nonce]);
  useEffect(() => { if (replacing) setReplace(true); }, [replacing, nonce]);
  useEffect(() => { setResult(target.search(query, matchCase)); }, [target, query, matchCase]);

  useLayoutEffect(() => {
    const place = () => {
      const el = box.current;
      const r = target.host()?.getBoundingClientRect();
      if (!el || !r) return;
      el.style.width = `${Math.min(360, r.width - 16)}px`;
      el.style.top = `${r.top + 8}px`;
      el.style.left = `${r.right - el.offsetWidth - 8}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [target]);

  const close = () => { target.close(); onClose(); };
  const onKeyDown = (e: KeyboardEvent, enter: () => void) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Enter") { e.preventDefault(); enter(); }
  };
  const step = (d: 1 | -1) => setResult(target.step(d));

  return (
    <div ref={box} className="find-bar" role="search" aria-label="Find in document">
      <div className="find-row">
        <input
          ref={input} value={query} placeholder="Find" aria-label="Find"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => onKeyDown(e, () => step(e.shiftKey ? -1 : 1))}
        />
        <span className="find-count" aria-live="polite">{query ? (result.count ? `${result.at}/${result.count}` : "None") : ""}</span>
        <button type="button" aria-label="Match case" title="Match case" aria-pressed={matchCase} onClick={() => setMatchCase((m) => !m)}>Aa</button>
        <button type="button" aria-label="Previous match" title="Previous (Shift+Enter)" onClick={() => step(-1)}><Icon d="M5 12l5-5 5 5" /></button>
        <button type="button" aria-label="Next match" title="Next (Enter)" onClick={() => step(1)}><Icon d="M5 8l5 5 5-5" /></button>
        <button type="button" aria-label="Show replace" title="Replace" aria-pressed={replace} onClick={() => setReplace((r) => !r)}><Icon d="M4 7h10l-3-3M16 13H6l3 3" /></button>
        <button type="button" aria-label="Close find" title="Close (Esc)" onClick={close}><Icon d="M5 5l10 10M15 5L5 15" /></button>
      </div>
      {replace && (
        <div className="find-row">
          <input
            value={text} placeholder="Replace with" aria-label="Replace with"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => onKeyDown(e, () => setResult(target.replace(text)))}
          />
          <button type="button" className="find-text" onClick={() => setResult(target.replace(text))}>Replace</button>
          <button type="button" className="find-text" onClick={() => setResult(target.replaceAll(text))}>All</button>
        </div>
      )}
    </div>
  );
}
