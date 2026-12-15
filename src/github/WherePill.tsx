import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { parseGithubPath } from "../workspace/backends";
import GithubIcon from "../components/GithubIcon";
import { githubWebUrl, isProposalRef, whereLabel } from "./where";

interface Props {
  /** The path of the file in front. The pill shows only for GitHub files. */
  path: string | null;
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
 * Where the file in front lives, when it comes from GitHub: "Read-only · acme/docs" in the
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

export default function WherePill({ path, onSaveCopy, onOpenLink, onCopied, onOtherRepo }: Props) {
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
  const { state, repo, ref } = whereLabel(here);
  const url = githubWebUrl(here);
  const draft = isProposalRef(here.ref);
  const full = `${state} · ${repo} (${ref})${here.path ? ` · ${here.path}` : ""}`;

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
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={full}
        title={full}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="where-icon">{draft ? <PencilIcon size={13} /> : <LockIcon size={13} />}</span>
        <span className="where-text ellipsis">
          <span className="where-state">{state}</span>
          <span className="where-repo"> · {repo}</span>
        </span>
      </button>
      {open && (
        <div className="menu where-menu" role="group" aria-label={`${repo} on GitHub`}>
          <div className="where-head">
            <span className="where-head-repo"><GithubIcon size={14} />{repo}</span>
            <span className="muted small">{ref}{here.path ? ` · ${here.path}` : ""}</span>
            <span className="muted small">{draft
              ? "Your proposal. Saving adds to it. The main version doesn't change unless someone merges it on GitHub."
              : "Saving starts a proposal of your own. The main version doesn't change."}</span>
          </div>
          <div className="menu-sep" role="separator" />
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
