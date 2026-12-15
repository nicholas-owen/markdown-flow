import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import GithubIcon from "./GithubIcon";
import Picker from "./Picker";
import { DeviceStart, deviceStart, devicePoll, GithubError, githubGet, githubSignOut, githubStatus, GithubStatus } from "../github/api";
import { forgetRepo } from "../github/backend";
import { githubRoot } from "../workspace/backends";
import { openExternal } from "../workspace/fs";
import { Access, OrgProblem, listAccess, listBranches, signOnPage } from "../github/repos";

interface Props {
  onClose: () => void;
  /** Called with the repository's root path ("github://owner/repo@branch") to open it as the folder. */
  onOpen: (folder: string) => void;
}

type Phase =
  | { k: "loading" }
  | { k: "off" }
  | { k: "out"; error?: string }
  | { k: "code"; start: DeviceStart }
  | { k: "in"; login: string | null };

/** "owner/repo", or a github.com address for one; null if it is neither. */
export function parseRepo(text: string): { owner: string; repo: string } | null {
  const m = /^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(text.trim());
  return m ? { owner: m[1], repo: m[2] } : null;
}

/** Sign in to GitHub, then open one of your repositories as the working folder. Read-only for now. */
export default function GithubDialog({ onClose, onOpen }: Props) {
  const [phase, setPhase] = useState<Phase>({ k: "loading" });
  const [repoText, setRepoText] = useState("");
  const [branch, setBranch] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Where to sign on, when opening a repository failed for want of single sign-on. */
  const [errorSignOn, setErrorSignOn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [access, setAccess] = useState<Access | null>(null);
  const repos = access?.repos ?? null;
  /** How many times the list was fetched again with "Try again"; after one, signing in again is offered too. */
  const [tries, setTries] = useState(0);
  const [branches, setBranches] = useState<string[] | null>(null);
  const [repoError, setRepoError] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refresh = useCallback(async () => {
    try {
      const s: GithubStatus = await githubStatus();
      if (!alive.current) return;
      setPhase(!s.configured ? { k: "off" } : s.signed_in ? { k: "in", login: s.login } : { k: "out" });
    } catch (e) {
      if (alive.current) setPhase({ k: "out", error: String(e) });
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  // Once signed in, list the repositories the app can reach, so none need typing.
  const signedIn = phase.k === "in";
  useEffect(() => {
    if (!signedIn) return;
    setAccess(null);
    setRepoError(null);
    listAccess()
      .then((a) => { if (!alive.current) return; setAccess(a); setRepoText((t) => t || (a.repos[0]?.full_name ?? "")); })
      .catch((e) => { if (alive.current) setRepoError(e instanceof Error ? e.message : String(e)); });
  }, [signedIn, tries]);

  // While a code is showing, ask GitHub at its pace whether it has been approved.
  const code = phase.k === "code" ? phase.start : null;
  useEffect(() => {
    if (!code) return;
    let stop = false;
    let wait = Math.max(code.interval, 5) * 1000;
    let timer = 0;
    const tick = async () => {
      try {
        const r = await devicePoll(code.device_code);
        if (stop) return;
        if (r.status === "done") { await refresh(); return; }
        if (r.status === "denied") { setPhase({ k: "out", error: "Sign-in was cancelled on GitHub." }); return; }
        if (r.status === "expired") { setPhase({ k: "out", error: "The code ran out of time. Try again." }); return; }
        if (r.status === "slow_down") wait = (r.interval ?? wait / 1000 + 5) * 1000;
      } catch (e) {
        if (!stop) setPhase({ k: "out", error: String(e) });
        return;
      }
      timer = window.setTimeout(tick, wait);
    };
    timer = window.setTimeout(tick, wait);
    return () => { stop = true; window.clearTimeout(timer); };
  }, [code, refresh]);

  const signIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const start = await deviceStart();
      setPhase({ k: "code", start });
      openExternal(start.verification_uri).catch((e) => setError(`Could not open the browser (${String(e)}). Go to ${start.verification_uri} yourself.`));
    } catch (e) {
      setPhase({ k: "out", error: String(e) });
    } finally {
      setBusy(false);
    }
  };

  // Branches of the chosen repository. The repository's own default comes first and is chosen.
  const repoName = parseRepo(repoText);
  const repoKey = repoName ? `${repoName.owner}/${repoName.repo}` : "";
  useEffect(() => {
    setBranches(null);
    if (!repoKey) return;
    let stale = false;
    const t = window.setTimeout(() => {
      listBranches(repoKey)
        .then((r) => { if (!stale && alive.current) { setBranches(r.names); setBranch(r.defaultBranch); } })
        .catch(() => { if (!stale && alive.current) setBranch(""); }); // no list: the box takes a typed name, or stays empty for the default
    }, 300);
    return () => { stale = true; window.clearTimeout(t); };
  }, [repoKey]);

  const signOut = async () => { await githubSignOut(); setPhase({ k: "out" }); };
  /** Signs in afresh, so a sign-on made since the last sign-in counts. */
  const signInAgain = async () => { await githubSignOut(); setAccess(null); await signIn(); };
  const tryAgain = () => { setError(null); setErrorSignOn(null); setTries((n) => n + 1); };
  const visit = (url: string) => openExternal(url).catch((e) => setError(`Could not open the browser (${String(e)}).`));

  const openRepo = async (e: FormEvent) => {
    e.preventDefault();
    const r = parseRepo(repoText);
    if (!r) { setError("Type the repository as owner/name, for example nicholas-owen/markdown-flow."); return; }
    setError(null);
    setErrorSignOn(null);
    setBusy(true);
    try {
      const info = await githubGet<{ default_branch: string }>(`/repos/${r.owner}/${r.repo}`);
      const ref = branch.trim() || info.default_branch;
      forgetRepo({ ...r, ref }); // a fresh look at the branch each time it is opened
      onOpen(githubRoot(r.owner, r.repo, ref));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      if (err instanceof GithubError && err.kind === "sso") setErrorSignOn(err.ssoUrl ?? signOnPage(r.owner));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
  };

  useEffect(() => { dialog.current?.querySelector<HTMLElement>("input, button")?.focus(); }, [phase.k]);

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={onKeyDown}>
      <div className="gdlg" role="dialog" aria-modal="true" aria-labelledby="gh-title" ref={dialog}>
        <button type="button" className="sd-close" aria-label="Close" onClick={onClose}>×</button>
        <h2 id="gh-title" className="gh-title"><GithubIcon /> GitHub</h2>

        {phase.k === "loading" && <p className="muted">Checking…</p>}

        {phase.k === "off" && (
          <p className="muted">GitHub sign-in is not set up in this build yet, so repositories cannot be opened.</p>
        )}

        {phase.k === "out" && (
          <>
            <p className="muted">Sign in on github.com to open your repositories here. markdown-flow never sees your password.</p>
            <p className="muted small">If your repositories belong to an organisation that uses single sign-on, sign on to it in your browser first.</p>
            {phase.error && <p className="gh-error" role="alert">{phase.error}</p>}
            <button type="button" className="btn primary" onClick={() => void signIn()} disabled={busy}>Sign in with GitHub</button>
          </>
        )}

        {phase.k === "code" && (
          <>
            <p className="muted">Enter this code on the GitHub page that just opened, then approve.</p>
            <div className="gh-code" aria-live="polite">{phase.start.user_code}</div>
            <div className="gh-actions">
              <button type="button" className="btn" onClick={() => openExternal(phase.start.verification_uri).catch((e) => setError(String(e)))}>Open GitHub again</button>
              <button type="button" className="btn" onClick={() => setPhase({ k: "out" })}>Cancel</button>
            </div>
            {error && <p className="gh-error" role="alert">{error}</p>}
            <p className="muted small">Waiting for you to approve at {phase.start.verification_uri}…</p>
          </>
        )}

        {phase.k === "in" && (
          <form onSubmit={(e) => void openRepo(e)}>
            <p className="muted">Signed in{phase.login ? <> as <strong>{phase.login}</strong></> : null}. Saving a file from a repository starts a proposal of your own; the main version doesn't change.</p>
            <Picker
              label="Repository"
              value={repoText}
              onChange={(v) => { setRepoText(v); setError(null); }}
              options={repos ? repos.map((r) => ({ value: r.full_name, tag: r.private ? "private" : undefined })) : null}
              placeholder="owner/name"
              empty="Choose a repository"
            />
            <Picker
              label="Branch"
              value={branch}
              onChange={setBranch}
              options={branches ? branches.map((n) => ({ value: n, tag: n === branches[0] ? "default" : undefined })) : null}
              placeholder="the repository's default"
              empty="Default"
            />
            {repoError && <p className="gh-error" role="alert">Could not list your repositories: {repoError}</p>}
            {access && access.installations === 0 && (
              <p className="muted small">
                markdown-flow isn't installed on any of your repositories yet. Install the markdown-flow app on GitHub for the repositories you want to open, then try again.
              </p>
            )}
            {access && access.problems.length > 0 && (
              <ul className="gh-orgs" aria-label="Organisations that could not be listed">
                {access.problems.map((p, i) => (
                  <OrgRow key={`${p.login ?? "?"}-${i}`} problem={p} retried={tries > 0} onVisit={visit} onTryAgain={tryAgain} onSignInAgain={() => void signInAgain()} />
                ))}
              </ul>
            )}
            {error && <p className="gh-error" role="alert">{error}</p>}
            {errorSignOn && (
              <div className="gh-actions">
                <button type="button" className="btn" onClick={() => visit(errorSignOn)}>Sign on</button>
                <button type="button" className="btn" onClick={tryAgain}>Try again</button>
              </div>
            )}
            <div className="gh-actions">
              <button type="submit" className="btn primary" disabled={busy || !repoText.trim()}>{busy ? "Opening…" : "Open"}</button>
              <button type="button" className="btn" onClick={() => void signOut()}>Sign out</button>
              {access?.appSlug && (
                <button type="button" className="btn" onClick={() => visit(`https://github.com/apps/${access.appSlug}/installations/new`)}>Add repositories…</button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * An organisation whose repositories could not be listed. For single sign-on: sign on in the
 * browser, then try again; if that is not enough (the sign-in predates the sign-on), sign in again.
 */
function OrgRow({ problem, retried, onVisit, onTryAgain, onSignInAgain }: {
  problem: OrgProblem;
  retried: boolean;
  onVisit: (url: string) => void;
  onTryAgain: () => void;
  onSignInAgain: () => void;
}) {
  const name = problem.login ?? "An organisation";
  const title = problem.kind === "sso" ? (problem.login ? `${name} needs you to sign on` : problem.message)
    : problem.kind === "ip_blocked" ? `${name} only accepts connections from certain networks`
    : `Could not list ${problem.login ?? "an organisation"}'s repositories`;
  const detail = problem.kind === "sso" ? (problem.login ? "It uses single sign-on. Sign on in your browser, then try again." : "Sign on to it on github.com, then try again.")
    : problem.kind === "ip_blocked" ? "Try your organisation's VPN, or connect from its network, then try again."
    : problem.message;
  return (
    <li className="gh-org">
      <span className="gh-org-title"><span className="gh-tag">{problem.kind === "sso" ? "Needs sign-on" : problem.kind === "ip_blocked" ? "Network" : "Not listed"}</span>{title}</span>
      <span className="muted small">{detail}</span>
      <span className="gh-actions">
        {problem.signOnUrl && <button type="button" className="btn" onClick={() => onVisit(problem.signOnUrl as string)}>Sign on{problem.login ? ` to ${problem.login}` : ""}</button>}
        <button type="button" className="btn" onClick={onTryAgain}>Try again</button>
        {problem.kind === "sso" && retried && <button type="button" className="btn" onClick={onSignInAgain}>Sign in to GitHub again</button>}
      </span>
    </li>
  );
}
