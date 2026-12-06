import { useMemo } from "react";
import { Heading, extractHeadings } from "../workspace/outline";

interface Props {
  text: string;
  onSelect: (h: Heading) => void;
}

export default function Outline({ text, onSelect }: Props) {
  const headings = useMemo(() => extractHeadings(text), [text]);
  const minLevel = headings.length ? Math.min(...headings.map((h) => h.level)) : 1;

  return (
    <section className="outline" aria-label="Outline">
      <h2 className="label">Outline</h2>
      {headings.length === 0 ? (
        <p className="muted small">No headings yet.</p>
      ) : (
        <ul>
          {headings.map((h) => (
            <li key={h.index}>
              <button
                type="button"
                className="tree-row"
                style={{ paddingLeft: 8 + (h.level - minLevel) * 14 }}
                onClick={() => onSelect(h)}
                title={h.text}
              >
                <span className="ellipsis">{h.text || "(empty heading)"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
