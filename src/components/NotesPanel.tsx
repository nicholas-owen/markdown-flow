import { useMemo } from "react";
import { FoundNote, listNotes } from "../editor/notes";

interface Props {
  text: string;
  onSelect: (note: FoundNote) => void;
}

/** Every note in the document, to jump to. */
export default function NotesPanel({ text, onSelect }: Props) {
  const notes = useMemo(() => listNotes(text), [text]);

  return (
    <section className="outline notes-panel" aria-label="Notes">
      <h2 className="label">Notes{notes.length > 0 && ` · ${notes.length}`}</h2>
      {notes.length === 0 ? (
        <p className="muted small">No notes yet. Right-click in an editor to add one.</p>
      ) : (
        <ul>
          {notes.map((n, i) => (
            <li key={i}>
              <button type="button" className="tree-row note-row" onClick={() => onSelect(n)} title={n.text}>
                <span>{n.text || "(empty note)"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
