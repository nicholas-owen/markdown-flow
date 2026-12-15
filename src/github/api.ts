import { isTauri } from "../workspace/fs";

export interface DeviceStart {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}
export interface PollResult { status: "pending" | "slow_down" | "done" | "denied" | "expired"; interval: number | null }
export interface GithubStatus { configured: boolean; signed_in: boolean; login: string | null }

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export const githubAvailable = isTauri;
export const deviceStart = () => call<DeviceStart>("github_device_start");
export const devicePoll = (deviceCode: string) => call<PollResult>("github_device_poll", { deviceCode });
export const githubStatus = () => call<GithubStatus>("github_status");
export const githubSignOut = () => call<void>("github_sign_out");

/** Why GitHub said no, as the Rust side sorts it (src-tauri/src/github/mod.rs, error_kind), plus "offline". */
export type GithubErrorKind =
  | "sso" | "ip_blocked" | "rate_limited" | "not_found" | "forbidden" | "signed_out" | "conflict" | "server" | "other"
  | "offline"
  // From saving (src-tauri/src/github/write.rs):
  | "moved" | "rules" | "secret" | "too_large" | "invalid" | "cancelled";

/** A refusal from GitHub, with its kind and, for single sign-on, where to sign on. */
export class GithubError extends Error {
  constructor(message: string, readonly kind: GithubErrorKind, readonly status: number | null = null, readonly ssoUrl: string | null = null) {
    super(message);
    this.name = "GithubError";
  }
}

interface ApiReply { status: number; body: string; kind?: string | null; sso_url?: string | null; sso_orgs?: string[] }

const KINDS: GithubErrorKind[] = ["sso", "ip_blocked", "rate_limited", "not_found", "forbidden", "signed_out", "conflict", "server", "other"];

/** An https page on github.com itself, and nothing else (the Rust side checks this too). */
export function isGithubPage(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "github.com" && !u.port && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Plain words for each kind of refusal. GitHub's own message is kept only where it adds something. */
export function explain(kind: GithubErrorKind, ghMessage: string | null): string {
  switch (kind) {
    case "sso": return "This organisation uses single sign-on. Sign on to it on github.com, then try again.";
    case "ip_blocked": return "This organisation only accepts connections from certain networks. Try your organisation's VPN, or connect from its network.";
    case "rate_limited": return "GitHub is limiting how often the app can ask. Wait a minute, then try again.";
    case "not_found": return "Not found on GitHub. Check the name, and that the markdown-flow app is installed on this repository.";
    case "forbidden": return ghMessage ? `GitHub refused: ${ghMessage}` : "GitHub refused this request.";
    case "signed_out": return "Your GitHub sign-in has ended. Sign in again.";
    case "conflict": return "Someone else changed the same part. Bring in their changes first.";
    case "server": return "GitHub is having trouble. Try again in a moment.";
    case "offline": return "Could not reach GitHub. Check your internet connection.";
    case "moved": return "Your proposal changed on GitHub since this was opened (another computer or a co-author saved first).";
    case "rules": return ghMessage ?? "This repository's rules don't allow this change.";
    case "secret": return "GitHub found something that looks like a password or key, and refused the save. Remove it, then save again.";
    case "too_large": return ghMessage ?? "This is too large to save to GitHub.";
    case "invalid": return ghMessage ?? "markdown-flow can't save this to GitHub.";
    case "cancelled": return "Cancelled.";
    default: return ghMessage ?? "GitHub refused this request.";
  }
}

/** A failed call to the Rust side, as a GithubError: offline, signed out, or something else. */
export function fromInvokeError(e: unknown): GithubError {
  const text = e instanceof Error ? e.message : String(e);
  if (text.startsWith("Could not reach GitHub")) return new GithubError(explain("offline", null), "offline");
  if (text === "Not signed in to GitHub" || text === "Signed out") return new GithubError(explain("signed_out", null), "signed_out");
  return new GithubError(text, "other");
}

/** A GitHub answer that worked, and the organisations (by number) whose results it left out until the user signs on. */
export interface GithubAnswer<T> { data: T; ssoOrgs: string[] }

/** GET against api.github.com. The sign-in token is added by the app's Rust side, never seen here. */
export async function githubFetch<T>(path: string): Promise<GithubAnswer<T>> {
  let r: ApiReply;
  try {
    r = await call<ApiReply>("github_api_get", { path });
  } catch (e) {
    throw fromInvokeError(e);
  }
  if (r.status >= 400) {
    let ghMessage: string | null = null;
    try { ghMessage = JSON.parse(r.body).message ?? null; } catch { /* no message */ }
    const kind = KINDS.includes(r.kind as GithubErrorKind) ? (r.kind as GithubErrorKind) : "other";
    const ssoUrl = r.sso_url && isGithubPage(r.sso_url) ? r.sso_url : null;
    throw new GithubError(explain(kind, ghMessage), kind, r.status, ssoUrl);
  }
  return { data: JSON.parse(r.body) as T, ssoOrgs: r.sso_orgs ?? [] };
}

/** GET against api.github.com, for when only the answer matters. */
export async function githubGet<T>(path: string): Promise<T> {
  return (await githubFetch<T>(path)).data;
}
