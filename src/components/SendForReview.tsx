import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import GithubIcon from "./GithubIcon";
import { describe } from "../github/changes";
import { proposalChanges, reviewerNames, sendProposal, type ProposalView } from "../github/proposals";

interface Props {
  view: ProposalView;
  onClose: () => void;
  /** Opens a github.com page in the browser (asking first, as every link does). */
  onOpenLink: (url: string) => void;
  /** Called once GitHub has it: the proposal is in review. */
  onSent: () => void;
}

// GitHub's own limits on a pull request, with the same margin the Rust side keeps (rules.rs).
const MAX_TITLE = 256;
const MAX_BODY = 60_000;
const bytes = (s: string) => new TextEncoder().encode(s).length;

/**
 * Sends a proposal for review: the title and description are the user's to write, starting from
 * a summary the app works out of what changed. Sending is confirmed again in a native dialog
 * (src-tauri/src/github/write.rs), which nothing in the page can click.
 */
export default function SendForReview({ view, onClose, onOpenLink, onSent }: Props) {
  const [title, setTitle] = useState(view.title);
  const [body, setBody] = useState<string | null>(null);
  const [reviewers, setReviewers] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    proposalChanges(view.owner, view.repo)
      .then((changes) => { if (live) setBody(describe(changes)); })
      .catch(() => { if (live) setBody("Proposed in markdown-flow."); }); // offline: a plain start
    return () => { live = false; };
  }, [view.owner, view.repo]);

  useEffect(() => { dialog.current?.querySelector<HTMLElement>("input")?.focus(); }, []);

  const tooLong = bytes(title.trim()) > MAX_TITLE ? "The title is too long for GitHub." : body !== null && bytes(body) > MAX_BODY ? "The description is too long for GitHub." : null;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (body === null || !title.trim() || tooLong) return;
    setBusy(true);
    setError(null);
    try {
      if ((await sendProposal(view.owner, view.repo, title, body, reviewerNames(reviewers))) === "sent") { onSent(); onClose(); }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && !busy) { e.preventDefault(); e.stopPropagation(); onClose(); }
  };

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }} onKeyDown={onKeyDown}>
      <div className="gdlg rdlg" role="dialog" aria-modal="true" aria-labelledby="review-title" ref={dialog}>
        <button type="button" className="sd-close" aria-label="Close" onClick={onClose} disabled={busy}>×</button>
        <h2 id="review-title" className="gh-title"><GithubIcon /> Send for review</h2>
        <p className="muted">People who can see {view.owner}/{view.repo} can read your proposal and comment on it. The main version doesn't change unless someone merges it.</p>
        <form onSubmit={(e) => void send(e)}>
          <label className="gh-field">
            <span className="label">Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required />
          </label>
          <label className="gh-field">
            <span className="label">Description</span>
            <textarea value={body ?? ""} onChange={(e) => setBody(e.target.value)} rows={9} disabled={body === null}
              placeholder={body === null ? "Working out what changed…" : undefined} />
          </label>
          <label className="gh-field">
            <span className="label">Reviewers <span className="muted">(optional)</span></span>
            <input value={reviewers} onChange={(e) => setReviewers(e.target.value)} placeholder="GitHub names, such as alice, bob" spellCheck={false} />
          </label>
          {view.url && (
            <p className="muted small">
              Have Copilot on GitHub? <button type="button" className="link-btn" onClick={() => onOpenLink(view.url)}>Open the pull request</button> to have it write a summary there.
            </p>
          )}
          {(error || tooLong) && <p className="gh-error" role="alert">{error ?? tooLong}</p>}
          <div className="gh-actions end">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="btn primary" disabled={busy || body === null || !title.trim() || !!tooLong}>{busy ? "Sending…" : "Send for review"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
