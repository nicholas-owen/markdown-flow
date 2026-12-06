import { githubGet } from "./api";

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

/** Every repository the signed-in user has given the app access to. */
export async function listRepos(): Promise<RepoInfo[]> {
  const { installations } = await githubGet<{ installations: { id: number }[] }>("/user/installations?per_page=100");
  const seen = new Map<string, RepoInfo>();
  for (const inst of installations) {
    for (let page = 1; page <= PAGES; page++) {
      const r = await githubGet<{ repositories: RepoInfo[] }>(`/user/installations/${inst.id}/repositories?per_page=100&page=${page}`);
      for (const repo of r.repositories) seen.set(repo.full_name, repo);
      if (r.repositories.length < 100) break;
    }
  }
  return sortRepos([...seen.values()]);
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
