import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import GithubIcon from "./GithubIcon";
import Picker from "./Picker";
import { DeviceStart, deviceStart, devicePoll, githubGet, githubSignOut, githubStatus, GithubStatus } from "../github/api";
import { forgetRepo } from "../github/backend";
import { formatGithubPath } from "../workspace/backends";
import { openExternal } from "../workspace/fs";
import { RepoInfo, listBranches, listRepos } from "../github/repos";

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
  const [busy, setBusy] = useState(false);
  const [repos, setRepos] = useState<RepoInfo[] | null>(null);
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
    setRepos(null);
    setRepoError(null);
    listRepos()
      .then((r) => { if (!alive.current) return; setRepos(r); setRepoText((t) => t || (r[0]?.full_name ?? "")); })
      .catch((e) => { if (alive.current) setRepoError(e instanceof Error ? e.message : String(e)); });
  }, [signedIn]);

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

  const openRepo = async (e: FormEvent) => {
    e.preventDefault();
    const r = parseRepo(repoText);
    if (!r) { setError("Type the repository as owner/name, for example nicholas-owen/markdown-flow."); return; }
    setError(null);
    setBusy(true);
    try {
      const info = await githubGet<{ default_branch: string }>(`/repos/${r.owner}/${r.repo}`);
      const ref = branch.trim() || info.default_branch;
      forgetRepo({ ...r, ref }); // a fresh look at the branch each time it is opened
      onOpen(formatGithubPath({ ...r, ref, path: "" }));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
            <p className="muted">Signed in{phase.login ? <> as <strong>{phase.login}</strong></> : null}. Repositories open read-only for now.</p>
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
            {error && <p className="gh-error" role="alert">{error}</p>}
            <div className="gh-actions">
              <button type="submit" className="btn primary" disabled={busy || !repoText.trim()}>{busy ? "Opening…" : "Open"}</button>
              <button type="button" className="btn" onClick={() => void signOut()}>Sign out</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
