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

/**
 * A folder's name for people: for a repository's top folder "docs@mf/alice/trip-7f3a", with the
 * branch's slashes shown as slashes; otherwise the last part of the path.
 */
export function folderName(path: string): string {
  const p = parseGithubPath(path);
  if (!p) return path.split(/[\\/]/).pop() ?? path;
  return p.path ? p.path.split("/").pop()! : `${p.repo}@${refName(p.ref)}`;
}

/** Whether a ref is one of the app's proposal branches ("mf/<login>/…"). */
export const isProposalRef = (ref: string) => refName(ref).startsWith("mf/");

export type Tone = "viewing" | "draft" | "review" | "warn" | "done";

/** The proposal's state, as the pill shows it: its parts as plain data, for the pill and the status bar. */
export interface ProposalLike { branch: string; state: "draft" | "in_review" | "main_changed" | "published" | "closed"; title: string; number: number | null }

/**
 * What the pill says: the state, a detail (the repository, the proposal's title or its pull
 * request's number) and the colour. `view` is the proposal's state from GitHub, if known.
 */
export function pillLabel(p: GithubPath, view: ProposalLike | null): { state: string; detail: string; tone: Tone } {
  const repo = `${p.owner}/${p.repo}`;
  if (!isProposalRef(p.ref)) return { state: "Viewing", detail: repo, tone: "viewing" };
  const v = view && view.branch === refName(p.ref) ? view : null;
  const num = v?.number ? `#${v.number}` : repo;
  switch (v?.state) {
    case "in_review": return { state: "In review", detail: num, tone: "review" };
    case "main_changed": return { state: "Main changed", detail: v.title, tone: "warn" };
    case "published": return { state: "Published", detail: num, tone: "done" };
    case "closed": return { state: "Closed", detail: num, tone: "done" };
    case "draft": return { state: "Draft", detail: v.title, tone: "draft" };
    default: return { state: "Draft", detail: repo, tone: "draft" };
  }
}

/**
 * What the toolbar pill and the status bar say about a GitHub file: "Draft" on a proposal's
 * branch, "Viewing" anywhere else (saving from there starts a proposal).
 */
export function whereLabel(p: GithubPath): { state: string; repo: string; ref: string } {
  return { state: isProposalRef(p.ref) ? "Draft" : "Viewing", repo: `${p.owner}/${p.repo}`, ref: refName(p.ref) };
}
