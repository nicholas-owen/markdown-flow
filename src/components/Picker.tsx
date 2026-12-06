import { useEffect, useRef, useState } from "react";

export interface PickerOption { value: string; tag?: string }

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: PickerOption[] | null;
  /** Shown in the text box used for "Other…", and when there is no list. */
  placeholder: string;
  /** Text shown on the button when nothing is chosen. */
  empty: string;
}

/**
 * A compact choice: one line showing the current value, a list that drops over the dialog
 * when clicked, and "Other…" at its end to type a value that is not listed.
 */
export default function Picker({ label, value, onChange, options, placeholder, empty }: Props) {
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useRef(`pk${Math.random().toString(36).slice(2, 7)}`).current;

  // With no list (still loading, or it failed) the field is a plain text box.
  const list = options && options.length > 0 ? options : null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const choose = (v: string) => { onChange(v); setTyping(false); setOpen(false); };

  return (
    <div className="gh-field" ref={root}>
      <span className="label" id={`${id}-l`}>{label}</span>
      {typing || !list ? (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} spellCheck={false} autoComplete="off" aria-labelledby={`${id}-l`} />
      ) : (
        <div className="gh-pick">
          <button
            type="button"
            className="gh-current"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-labelledby={`${id}-l ${id}-v`}
            onClick={() => setOpen((o) => !o)}
            onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}
          >
            <span id={`${id}-v`} className="gh-repo-name">{value || empty}</span>
            <span aria-hidden="true">▾</span>
          </button>
          {open && (
            <ul className="gh-repos" role="listbox" aria-labelledby={`${id}-l`}>
              {list.map((o) => (
                <li key={o.value} role="option" aria-selected={o.value === value}>
                  <button type="button" className={"gh-repo" + (o.value === value ? " on" : "")} onClick={() => choose(o.value)}>
                    <span className="gh-repo-name">{o.value}</span>
                    {o.tag && <span className="gh-tag">{o.tag}</span>}
                  </button>
                </li>
              ))}
              <li role="option" aria-selected="false">
                <button type="button" className="gh-repo gh-other" onClick={() => { onChange(""); setTyping(true); setOpen(false); }}>Other…</button>
              </li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
