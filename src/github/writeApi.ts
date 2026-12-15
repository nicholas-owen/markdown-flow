import { GithubError, explain, fromInvokeError, type GithubErrorKind } from "./api";

/**
 * The page's side of writing to GitHub: one function per Rust command in
 * src-tauri/src/github/write.rs. Rust checks every input and asks the user before starting a
 * proposal or sending it for review; these only pass values and turn refusals into GithubErrors.
 */

const KINDS: GithubErrorKind[] = [
  "sso", "ip_blocked", "rate_limited", "not_found", "forbidden", "signed_out", "conflict", "server", "other", "offline",
  "moved", "rules", "secret", "too_large", "invalid", "cancelled",
];

/** A refusal from a write command: `{ kind, message, sso_url }`, or a plain error. */
export function fromWriteError(e: unknown): GithubError {
  if (e && typeof e === "object" && "kind" in e && "message" in e) {
    const w = e as { kind: string; message: string; sso_url?: string | null };
    const kind = KINDS.includes(w.kind as GithubErrorKind) ? (w.kind as GithubErrorKind) : "other";
    // GitHub's own words where they say more than ours; ours where GitHub's are technical.
    const plain = ["forbidden", "rules", "too_large", "invalid", "other"].includes(kind) ? explain(kind, w.message) : explain(kind, null);
    return new GithubError(plain, kind, null, w.sso_url ?? null);
  }
  return fromInvokeError(e);
}

async function run<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw fromWriteError(e);
  }
}

export interface RepoAccess {
  default_branch: string;
  /** "branch": proposals in the repository; "fork": only through a fork (not yet built); "read_only". */
  route: "branch" | "fork" | "read_only";
  reason: "archived" | "app_permissions" | "no_access" | null;
}
export interface Started { branch: string; head_oid: string }
export interface Opened { number: number; url: string; draft: boolean }
export interface FileChange { path: string; base64: string }

export const repoAccess = (owner: string, repo: string) => run<RepoAccess>("github_repo_access", { owner, repo });

export const startProposal = (owner: string, repo: string, baseOid: string, title: string) =>
  run<Started>("github_start_proposal", { owner, repo, baseOid, title });

export const saveProposal = (owner: string, repo: string, branch: string, expectedHead: string, files: FileChange[], deletions: string[], message: string) =>
  run<{ oid: string }>("github_save_proposal", { owner, repo, branch, expectedHead, files, deletions, message });

export const openPull = (owner: string, repo: string, branch: string, base: string, title: string, body: string) =>
  run<Opened>("github_open_pull", { owner, repo, branch, base, title, body });

/** Text as base64 of its UTF-8, the way GitHub takes file contents. */
export function utf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
