import { Suspense, lazy, useMemo, useState } from "react";
import { splitFrontMatter } from "./frontMatter";

// The YAML parser comes with the editor, so it is only fetched once a note has properties.
const PropertiesEditor = lazy(() => import("./PropertiesEditor"));

interface Props {
  text: string;
  onChange: (text: string) => void;
}

/** Sidebar section for a note's front matter. Light until there is something to edit. */
export default function Properties({ text, onChange }: Props) {
  const fm = useMemo(() => splitFrontMatter(text), [text]);
  const [open, setOpen] = useState(false); // user asked to add properties to a note that has none
  const has = fm.yaml !== null;

  return (
    <section className="properties" aria-label="Properties">
      <h2 className="label">Properties</h2>
      {has || open ? (
        <Suspense fallback={<p className="muted small">Loading…</p>}>
          <PropertiesEditor text={text} onChange={onChange} startAdding={!has} />
        </Suspense>
      ) : (
        <>
          <p className="muted small">Metadata such as tags, dates or status, saved as YAML front matter at the top of the note.</p>
          <button type="button" className="prop-add" onClick={() => setOpen(true)}>+ Add properties</button>
        </>
      )}
    </section>
  );
}
