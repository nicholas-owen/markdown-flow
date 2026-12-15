import { GithubError, githubFetch, githubGet } from "./api";

export interface RepoInfo {
  full_name: string;
  private: boolean;
  default_branch: string;
  pushed_at: string | null;
  description: string | null;
}

/** Most recently pushed first, then by name. */
export function sortRepos(repos: RepoInfo[]): RepoInfo[] {
  return [...repos].sort((a, b) => (b.pushed_at ?? "").localeCompare(a.pushed_at ?? "") || a.full_name.localeCompare(b.full_name));
}

/** Repositories whose name contains every word typed. */
export function filterRepos(repos: RepoInfo[], text: string): RepoInfo[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return repos.filter((r) => words.every((w) => r.full_name.toLowerCase().includes(w)));
}

const PAGES = 5; // up to 500 repositories per installation

/** One place the app is installed: a user's or an organisation's account. */
export interface Installation {
  id: number;
  app_slug?: string;
  account: { login: string; id: number; type: string } | null;
}

/** An organisation whose repositories could not be listed, and why. */
export interface OrgProblem {
  /** The organisation's name, or null when GitHub only gave its number. */
  login: string | null;
  kind: "sso" | "ip_blocked" | "other";
  /** Where to sign on, for single sign-on: always a github.com page. */
  signOnUrl: string | null;
  message: string;
}

export interface Access {
  repos: RepoInfo[];
  problems: OrgProblem[];
  /** How many accounts the app is installed on. None means nothing can be opened yet. */
  installations: number;
  /** The app's name on GitHub, for its install page (github.com/apps/<slug>). */
  appSlug: string | null;
}

/** An organisation's own single sign-on page. */
export const signOnPage = (org: string) => `https://github.com/orgs/${encodeURIComponent(org)}/sso`;

function problemFor(err: unknown, inst: Installation): OrgProblem {
  const login = inst.account?.login ?? null;
  if (err instanceof GithubError && err.kind === "sso") {
    return { login, kind: "sso", signOnUrl: err.ssoUrl ?? (login ? signOnPage(login) : null), message: err.message };
  }
  if (err instanceof GithubError && err.kind === "ip_blocked") return { login, kind: "ip_blocked", signOnUrl: null, message: err.message };
  return { login, kind: "other", signOnUrl: null, message: err instanceof Error ? err.message : String(err) };
}

/**
 * Every repository the signed-in user has given the app access to, and the organisations that
 * could not be listed, for example because they need single sign-on. One organisation saying
 * no never hides the others. Being offline or signed out fails the whole list.
 */
export async function listAccess(): Promise<Access> {
  const { data, ssoOrgs } = await githubFetch<{ installations: Installation[] }>("/user/installations?per_page=100");
  const seen = new Map<string, RepoInfo>();
  const problems: OrgProblem[] = [];
  const unnamed = new Set(ssoOrgs); // organisations GitHub left out of the list, by number
  for (const inst of data.installations) {
    if (inst.account) unnamed.delete(String(inst.account.id));
    try {
      let partial = false;
      for (let page = 1; page <= PAGES; page++) {
        const r = await githubFetch<{ repositories: RepoInfo[] }>(`/user/installations/${inst.id}/repositories?per_page=100&page=${page}`);
        for (const repo of r.data.repositories) seen.set(repo.full_name, repo);
        if (r.ssoOrgs.length) partial = true;
        if (r.data.repositories.length < 100) break;
      }
      if (partial && inst.account) {
        problems.push({ login: inst.account.login, kind: "sso", signOnUrl: signOnPage(inst.account.login), message: "Some repositories are hidden until you sign on." });
      }
    } catch (err) {
      if (err instanceof GithubError && (err.kind === "offline" || err.kind === "signed_out")) throw err;
      problems.push(problemFor(err, inst));
    }
  }
  if (unnamed.size) {
    problems.push({ login: null, kind: "sso", signOnUrl: null, message: `${unnamed.size === 1 ? "An organisation needs" : `${unnamed.size} organisations need`} you to sign on before ${unnamed.size === 1 ? "its" : "their"} repositories can be listed.` });
  }
  return {
    repos: sortRepos([...seen.values()]),
    problems,
    installations: data.installations.length,
    appSlug: data.installations.map((i) => i.app_slug).find((slug) => !!slug && /^[a-z0-9-]{1,100}$/i.test(slug)) ?? null,
  };
}

/** Every repository the signed-in user has given the app access to. */
export async function listRepos(): Promise<RepoInfo[]> {
  return (await listAccess()).repos;
}

/** A repository's branch names, with its default branch first. */
export async function listBranches(fullName: string): Promise<{ names: string[]; defaultBranch: string }> {
  const info = await githubGet<{ default_branch: string }>(`/repos/${fullName}`);
  const names: string[] = [];
  for (let page = 1; page <= PAGES; page++) {
    const r = await githubGet<{ name: string }[]>(`/repos/${fullName}/branches?per_page=100&page=${page}`);
    names.push(...r.map((b) => b.name));
    if (r.length < 100) break;
  }
  return { names: orderBranches(names, info.default_branch), defaultBranch: info.default_branch };
}

/** The default branch first, the rest alphabetical. */
export function orderBranches(names: string[], defaultBranch: string): string[] {
  return [defaultBranch, ...names.filter((n) => n !== defaultBranch).sort((a, b) => a.localeCompare(b))];
}
