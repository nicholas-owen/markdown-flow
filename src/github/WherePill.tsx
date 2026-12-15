import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { encodeRef, formatGithubPath, parseGithubPath } from "../workspace/backends";
import GithubIcon from "../components/GithubIcon";
import { githubWebUrl, pillLabel, whereLabel, type ProposalLike } from "./where";

interface Props {
  /** The path of the file in front. The pill shows only for GitHub files. */
  path: string | null;
  /** Where the file's proposal stands, from GitHub, when it's on a proposal's branch. */
  view?: (ProposalLike & { base: string; url: string; behindBy: number }) | null;
  /** Brings the main version's newer changes into the proposal. */
  onBringIn?: () => void;
  /** Moves this tab onto another version of the file: the main version, for a finished proposal. */
  onSwitchTo?: (path: string) => void;
  /** Opens the Send for review dialog. */
  onSendForReview?: () => void;
  /** Opens the Changes view. */
  onShowChanges?: () => void;
  onSaveCopy: () => void;
  onOpenLink: (url: string) => void;
  onCopied: (ok: boolean) => void;
  onOtherRepo: () => void;
}

/** A small padlock, drawn like the other toolbar icons. */
export function LockIcon({ size = 12 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}

/**
 * Where the file in front lives, when it comes from GitHub: "Viewing · acme/docs" in the
 * toolbar, with that file's actions in a menu. It gives way before the search box does: the
 * repository name goes first, then the state, leaving the icon.
 */
/** A pencil: a draft of your own. */
export function PencilIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.5 2.5l3 3L6 13H3v-3z" /><path d="M9 4l3 3" />
    </svg>
  );
}

/** What the menu says about each state. */
function explain(state: string, behindBy: number): string {
  switch (state) {
    case "Draft": return "Your proposal. Saving adds to it. The main version doesn't change unless someone merges it on GitHub.";
    case "In review": return "Sent for review. Saving adds to it, and reviewers see the new changes.";
    case "Main changed": return `The main version has ${behindBy === 1 ? "a newer change" : `${behindBy} newer changes`} that your proposal doesn't have. Bring them in to stay up to date.`;
    case "Published": return "Merged into the main version. Switch to it to carry on from there; saving here starts a new proposal.";
    case "Closed": return "Closed without merging. Switch to the main version, or keep working: saving here starts a new proposal with your version.";
    default: return "Saving starts a proposal of your own. The main version doesn't change.";
  }
}

export default function WherePill({ path, view = null, onBringIn, onSwitchTo, onSendForReview, onShowChanges, onSaveCopy, onOpenLink, onCopied, onOtherRepo }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const here = path ? parseGithubPath(path) : null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    root.current?.querySelector<HTMLElement>(".menu-item")?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Another file in front closes the menu.
  useEffect(() => { setOpen(false); }, [path]);

  if (!here) return null;
  const { repo, ref } = whereLabel(here);
  const { state, detail, tone } = pillLabel(here, view);
  const url = githubWebUrl(here);
  const mine = view && view.branch === ref ? view : null;
  const full = `${state} · ${detail === repo ? repo : `${detail} · ${repo}`} (${ref})${here.path ? ` · ${here.path}` : ""}`;
  // The same file in the main version, for a proposal that has been published or closed.
  const mainPath = mine?.base && here.path ? formatGithubPath({ ...here, ref: encodeRef(mine.base) }) : null;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
      return;
    }
    if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const items = Array.from(root.current?.querySelectorAll<HTMLElement>(".menu-item") ?? []);
      const i = items.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
  };
  const go = (fn: () => void) => () => { setOpen(false); fn(); };
  const copy = async () => {
    setOpen(false);
    try { await navigator.clipboard.writeText(url); onCopied(true); } catch { onCopied(false); }
  };

  return (
    <div className="where" ref={root} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className="where-pill"
        data-tone={tone}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={full}
        title={full}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="where-icon">{tone === "viewing" || tone === "done" ? <LockIcon size={13} /> : <PencilIcon size={13} />}</span>
        <span className="where-text ellipsis">
          <span className="where-state">{state}</span>
          <span className="where-repo"> · {detail}</span>
        </span>
      </button>
      {open && (
        <div className="menu where-menu" role="group" aria-label={`${repo} on GitHub`}>
          <div className="where-head">
            <span className="where-head-repo"><GithubIcon size={14} />{repo}</span>
            <span className="muted small">{ref}{here.path ? ` · ${here.path}` : ""}</span>
            {mine && <span className="where-head-title">{mine.title}</span>}
            <span className="muted small">{explain(state, mine?.behindBy ?? 0)}</span>
          </div>
          <div className="menu-sep" role="separator" />
          {state === "Draft" && mine?.number && onSendForReview && <button type="button" className="menu-item" onClick={go(onSendForReview)}>Send for review…</button>}
          {state === "Main changed" && onBringIn && <button type="button" className="menu-item" onClick={go(onBringIn)}>Bring in latest</button>}
          {(state === "Draft" || state === "In review" || state === "Main changed") && mine && onShowChanges && <button type="button" className="menu-item" onClick={go(onShowChanges)}>Changes</button>}
          {(state === "Published" || state === "Closed") && mainPath && onSwitchTo && <button type="button" className="menu-item" onClick={go(() => onSwitchTo(mainPath))}>Switch to the main version</button>}
          {mine?.number && mine.url && <button type="button" className="menu-item" onClick={go(() => onOpenLink(mine.url))}>Open pull request #{mine.number}</button>}
          <button type="button" className="menu-item" onClick={go(onSaveCopy)}>Save a copy…</button>
          <button type="button" className="menu-item" onClick={go(() => onOpenLink(url))}>Open on GitHub</button>
          <button type="button" className="menu-item" onClick={() => void copy()}>Copy GitHub link</button>
          <div className="menu-sep" role="separator" />
          <button type="button" className="menu-item" onClick={go(onOtherRepo)}>Open another repository…</button>
        </div>
      )}
    </div>
  );
}
