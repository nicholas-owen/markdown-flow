import type { TreeEntry } from "./tree";

/**
 * Where a file lives. Local files are plain paths ("C:\notes\a.md"). Files that live
 * elsewhere get a path with a scheme in front, such as "github://owner/repo@main/docs/a.md",
 * so the rest of the app can keep treating every file as one string.
 */
export interface FileBackend {
  readText(path: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  listDir(dir: string): Promise<TreeEntry[]>;
}

const SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;

/** The scheme of a path ("github"), or null for a local path. Drive letters are not schemes. */
export function schemeOf(path: string): string | null {
  const m = SCHEME.exec(path);
  return m ? m[1].toLowerCase() : null;
}

export const isRemotePath = (path: string) => schemeOf(path) !== null;

const backends = new Map<string, FileBackend>();

/** Makes a back end answer for every path that starts with `scheme://`. */
export function registerBackend(scheme: string, backend: FileBackend): void {
  backends.set(scheme.toLowerCase(), backend);
}

/** The back end for a remote path, or null for a local one. Throws if none is registered. */
export function backendFor(path: string): FileBackend | null {
  const scheme = schemeOf(path);
  if (!scheme) return null;
  const b = backends.get(scheme);
  if (!b) throw new Error(`No file back end for "${scheme}://" paths`);
  return b;
}

/** A file inside a GitHub repository. `ref` is a branch, tag or commit. */
export interface GithubPath {
  owner: string;
  repo: string;
  ref: string;
  /** Path inside the repository, with no leading slash. Empty for the repository root. */
  path: string;
}

/**
 * A branch name as it sits in a path. Branch names may hold "/" ("mf/alice/trip-7f3a"), which
 * would end the ref early, so the ref is URL-encoded: "mf%2Falice%2Ftrip-7f3a".
 */
export const encodeRef = (branch: string) => encodeURIComponent(branch);

/** The branch name back from a path's ref. A stray "%" (a branch really called "50%") stays as it is. */
export function decodeRef(ref: string): string {
  try { return decodeURIComponent(ref); } catch { return ref; }
}

/** A repository's top folder at a branch, as a path. The branch is encoded: it may hold "/". */
export const githubRoot = (owner: string, repo: string, branch: string) =>
  formatGithubPath({ owner, repo, ref: encodeRef(branch), path: "" });

export function formatGithubPath({ owner, repo, ref, path }: GithubPath): string {
  const inner = path.replace(/^\/+/, "");
  return `github://${owner}/${repo}@${ref}${inner ? "/" + inner : ""}`;
}

/** Reads "github://owner/repo@ref/dir/file.md"; null if it is not one. */
export function parseGithubPath(p: string): GithubPath | null {
  const m = /^github:\/\/([^/@]+)\/([^/@]+)@([^/]+)(?:\/(.*))?$/i.exec(p);
  if (!m) return null;
  return { owner: m[1], repo: m[2], ref: m[3], path: m[4] ?? "" };
}
