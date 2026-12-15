import { decodeRef as refName, parseGithubPath, type GithubPath } from "../workspace/backends";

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

/** Whether a ref is one of the app's proposal branches ("mf/<login>/…"). */
export const isProposalRef = (ref: string) => refName(ref).startsWith("mf/");

/**
 * What the toolbar pill and the status bar say about a GitHub file: "Draft" on a proposal's
 * branch, "Viewing" anywhere else (saving from there starts a proposal).
 */
export function whereLabel(p: GithubPath): { state: string; repo: string; ref: string } {
  return { state: isProposalRef(p.ref) ? "Draft" : "Viewing", repo: `${p.owner}/${p.repo}`, ref: refName(p.ref) };
}
