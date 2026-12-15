import { KeyboardEvent, useEffect, useRef, useState } from "react";
import GithubIcon from "./GithubIcon";
import { folded, lineDiff, summariseFile, type FileChange } from "../github/changes";
import { proposalChanges, type ProposalView } from "../github/proposals";

interface Props {
  view: ProposalView;
  onClose: () => void;
  onOpenLink: (url: string) => void;
}

/** What a proposal changes, file by file, as a plain comparison of lines. */
export default function ChangesDialog({ view, onClose, onOpenLink }: Props) {
  const [changes, setChanges] = useState<FileChange[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    proposalChanges(view.owner, view.repo)
      .then((c) => { if (live) setChanges(c); })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [view.owner, view.repo]);

  useEffect(() => { dialog.current?.querySelector<HTMLElement>(".sd-close")?.focus(); }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
  };
  const onGithub = view.url ? `${view.url}/files` : "";

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={onKeyDown}>
      <div className="gdlg cdlg" role="dialog" aria-modal="true" aria-labelledby="changes-title" ref={dialog}>
        <button type="button" className="sd-close" aria-label="Close" onClick={onClose}>×</button>
        <h2 id="changes-title" className="gh-title"><GithubIcon /> Changes in “{view.title}”</h2>
        <p className="muted">Compared with the main version{onGithub && <> · <button type="button" className="link-btn" onClick={() => onOpenLink(onGithub)}>See them on GitHub</button></>}</p>
        {error && <p className="gh-error" role="alert">Couldn't read the changes: {error}</p>}
        {!error && changes === null && <p className="muted">Reading the changes…</p>}
        {changes?.length === 0 && <p className="muted">This proposal has no changes recorded on this computer yet.</p>}
        {changes?.map((c) => <FileDiff key={c.path} change={c} />)}
      </div>
    </div>
  );
}

function FileDiff({ change }: { change: FileChange }) {
  const lines = lineDiff(change.before ?? "", change.after ?? "");
  return (
    <section className="chg-file">
      <h3 className="chg-head"><span className="chg-path">{change.path}</span> <span className="muted small">{summariseFile(change)}</span></h3>
      {lines === null ? (
        <p className="muted small">Too large to compare here. See it on GitHub.</p>
      ) : (
        <pre className="chg-lines">
          {folded(lines).map((l, i) => l.kind === "gap"
            ? <span key={i} className="chg-gap">⋯ {l.count} unchanged line{l.count === 1 ? "" : "s"}</span>
            : <span key={i} className={`chg-${l.kind}`}><span className="chg-mark" aria-label={l.kind === "add" ? "added" : l.kind === "del" ? "removed" : undefined}>{l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}</span>{l.text || " "}</span>)}
        </pre>
      )}
    </section>
  );
}
