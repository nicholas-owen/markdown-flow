import { parseGithubPath, type GithubPath } from "../workspace/backends";

/** A branch name as people write it. Proposal branches will arrive URL-encoded ("mf%2Falice%2F…"). */
function refName(ref: string): string {
  try { return decodeURIComponent(ref); } catch { return ref; }
}

/** The file's page on github.com, or the repository at that branch when there is no file. */
export function githubWebUrl({ owner, repo, ref, path }: GithubPath): string {
  const base = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const at = refName(ref).split("/").map(encodeURIComponent).join("/"); // GitHub's own form: "blob/feature/x/…"
  if (!path) return `${base}/tree/${at}`;
  return `${base}/blob/${at}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** "plan.md — acme/docs (main) — markdown-flow", or "plan.md — markdown-flow" for a local file. */
export function windowTitle(name: string, path: string | null): string {
  const here = path ? parseGithubPath(path) : null;
  const where = here ? ` — ${here.owner}/${here.repo} (${refName(here.ref)})` : "";
  return `${name}${where} — markdown-flow`;
}

/** What the toolbar pill and the status bar say about a GitHub file. Read-only until proposals exist. */
export function whereLabel(p: GithubPath): { state: string; repo: string; ref: string } {
  return { state: "Read-only", repo: `${p.owner}/${p.repo}`, ref: refName(p.ref) };
}
