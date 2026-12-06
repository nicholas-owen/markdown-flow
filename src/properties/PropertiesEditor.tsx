import { KeyboardEvent, useEffect, useMemo, useState } from "react";
import { buildFrontMatter, splitFrontMatter } from "./frontMatter";
import {
  PropKind, PropValue, Property, defaultValue, readProperties, removeProperty, renameProperty, setProperty,
} from "./yamlEdit";

interface Props {
  /** The whole note. */
  text: string;
  /** Called with the whole note after a change. */
  onChange: (text: string) => void;
  /** Opened from "Add properties" on a note that has none yet. */
  startAdding: boolean;
}

const KINDS: { id: Exclude<PropKind, "other">; label: string }[] = [
  { id: "text", label: "Text" },
  { id: "number", label: "Number" },
  { id: "checkbox", label: "Checkbox" },
  { id: "date", label: "Date" },
  { id: "list", label: "List" },
];

/** A text box that saves on Enter or when it loses focus, so typing does not rewrite the note per key. */
function CommitInput({ value, onCommit, type = "text", label, placeholder }: {
  value: string; onCommit: (v: string) => void; type?: string; label: string; placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const done = () => { if (draft !== value) onCommit(draft); };
  return (
    <input
      className="prop-input"
      type={type}
      value={draft}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={done}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") { e.preventDefault(); done(); (e.target as HTMLElement).blur(); }
        else if (e.key === "Escape") { setDraft(value); (e.target as HTMLElement).blur(); }
      }}
    />
  );
}

function ListValue({ prop, onSet }: { prop: Property; onSet: (v: string[]) => void }) {
  const items = prop.value as string[];
  const [draft, setDraft] = useState("");
  const add = () => {
    // "a, b" adds two; a pasted or typed comma never ends up inside a tag.
    const added = draft.split(",").map((s) => s.trim()).filter((s, i, all) => s && !items.includes(s) && all.indexOf(s) === i);
    if (added.length) onSet([...items, ...added]);
    setDraft("");
  };
  return (
    <div className="chips">
      {items.map((t) => (
        <span className="chip" key={t}>
          {t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onSet(items.filter((x) => x !== t))}>×</button>
        </span>
      ))}
      <input
        className="chip-input"
        value={draft}
        placeholder={items.length ? "" : "Add…"}
        aria-label={`Add to ${prop.key}`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
          else if (e.key === "Backspace" && !draft && items.length) onSet(items.slice(0, -1));
        }}
      />
    </div>
  );
}

/** The editable list of a note's front matter properties. Loaded only when needed (it pulls in the YAML parser). */
export default function PropertiesEditor({ text, onChange, startAdding }: Props) {
  const fm = useMemo(() => splitFrontMatter(text), [text]);
  const parsed = useMemo(() => (fm.yaml === null ? null : readProperties(fm.yaml)), [fm.yaml]);
  const [adding, setAdding] = useState(startAdding);
  const [newKey, setNewKey] = useState("");
  const [newKind, setNewKind] = useState<Exclude<PropKind, "other">>("text");

  const eol = fm.raw.includes("\r\n") || (!fm.raw && text.includes("\r\n")) ? "\r\n" : "\n";
  // Writes new YAML back in front of the unchanged body.
  const write = (yaml: string) => onChange(buildFrontMatter(yaml, eol) + fm.body);
  const set = (key: string, v: PropValue) => write(setProperty(fm.yaml ?? "", key, v));

  if (parsed && !parsed.ok) {
    return (
      <div className="props-note" role="alert">
        <p className="small">This note's front matter is not valid YAML, so it can't be shown as properties.</p>
        <p className="muted small">{parsed.reason}</p>
        <p className="muted small">Fix it in the source view.</p>
      </div>
    );
  }
  const props = parsed?.ok ? parsed.props : [];

  const add = () => {
    const key = newKey.trim();
    if (!key || props.some((p) => p.key === key)) return;
    set(key, defaultValue(newKind));
    setNewKey("");
    setAdding(false);
  };

  return (
    <div className="props">
      {props.map((p) => (
        <div className="prop" key={p.key}>
          <div className="prop-head">
            <CommitInput
              value={p.key}
              label={`Name of ${p.key}`}
              onCommit={(n) => write(renameProperty(fm.yaml ?? "", p.key, n))}
            />
            <button type="button" className="prop-del" aria-label={`Delete ${p.key}`} title="Delete property"
              onClick={() => write(removeProperty(fm.yaml ?? "", p.key))}>×</button>
          </div>
          {p.kind === "checkbox" ? (
            <label className="prop-check">
              <input type="checkbox" checked={p.value as boolean} onChange={(e) => set(p.key, e.target.checked)} />
              <span className="small">{p.value ? "Yes" : "No"}</span>
            </label>
          ) : p.kind === "number" ? (
            <CommitInput type="number" value={String(p.value)} label={p.key}
              onCommit={(v) => { const n = Number(v); if (v.trim() !== "" && Number.isFinite(n)) set(p.key, n); }} />
          ) : p.kind === "date" ? (
            <CommitInput type={/^\d{4}-\d{2}-\d{2}$/.test(p.value as string) ? "date" : "text"} value={p.value as string}
              label={p.key} onCommit={(v) => set(p.key, v)} />
          ) : p.kind === "list" ? (
            <ListValue prop={p} onSet={(v) => set(p.key, v)} />
          ) : p.kind === "other" ? (
            <pre className="prop-raw" title="Edit this one in the source view">{p.raw}</pre>
          ) : (
            <CommitInput value={p.value as string} label={p.key} onCommit={(v) => set(p.key, v)} />
          )}
        </div>
      ))}

      {adding ? (
        <div className="prop-new">
          <input
            className="prop-input"
            autoFocus
            value={newKey}
            placeholder="Property name"
            aria-label="New property name"
            onChange={(e) => setNewKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); add(); }
              else if (e.key === "Escape") { setAdding(false); setNewKey(""); }
            }}
          />
          <select className="prop-input" value={newKind} aria-label="Property type" onChange={(e) => setNewKind(e.target.value as typeof newKind)}>
            {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
          <div className="prop-actions">
            <button type="button" className="btn primary" onClick={add} disabled={!newKey.trim() || props.some((p) => p.key === newKey.trim())}>Add</button>
            <button type="button" className="btn" onClick={() => { setAdding(false); setNewKey(""); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="prop-add" onClick={() => setAdding(true)}>+ Add property</button>
      )}
    </div>
  );
}
