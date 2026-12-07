import { Fragment } from "react";
import { formatKeys } from "../commands/keys";
import { FORMATS, type FormatId } from "./formatting";

interface Props {
  /** Formats on where the cursor is: their buttons show as pressed. */
  active: ReadonlySet<FormatId>;
  onFormat: (id: FormatId) => void;
}

/** Formatting buttons above the visual editor. */
export default function FormatBar({ active, onFormat }: Props) {
  return (
    <div className="format-bar" role="toolbar" aria-label="Formatting">
      {FORMATS.map((f, i) => (
        <Fragment key={f.id}>
          {i > 0 && FORMATS[i - 1].group !== f.group && <span className="format-sep" aria-hidden="true" />}
          <button
            type="button"
            className={`format-btn format-${f.id}`}
            aria-label={f.title}
            aria-pressed={active.has(f.id)}
            title={f.keys ? `${f.title} (${formatKeys(f.keys)})` : f.title}
            // Keep the editor's selection: a click on the button must not move focus away first.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onFormat(f.id)}
          >
            {f.label}
          </button>
        </Fragment>
      ))}
    </div>
  );
}
