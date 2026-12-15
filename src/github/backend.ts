import { FileBackend, decodeRef, encodeRef, parseGithubPath, registerBackend } from "../workspace/backends";
import { GithubError, githubGet } from "./api";
import { GitTreeItem, RepoTree, childrenOf, decodeBlob, toRepoTree } from "./tree";

/** A repository's whole tree, and the commit it was read at (null when that isn't known, such as for a tag). */
interface Snapshot { tree: RepoTree; commit: string | null }

const snapshots = new Map<string, Promise<Snapshot>>();
const key = (p: { owner: string; repo: string; ref: string }) => `${p.owner}/${p.repo}@${decodeRef(p.ref)}`;
const isOid = (x: string) => /^([0-9a-f]{40}|[0-9a-f]{64})$/i.test(x);

/** Reads the tree at one commit. */
export async function treeAt(owner: string, repo: string, commit: string): Promise<RepoTree> {
  const r = await githubGet<{ tree: GitTreeItem[] }>(`/repos/${owner}/${repo}/git/trees/${commit}?recursive=1`);
  return toRepoTree(r.tree);
}

/** The commit a branch points at now. */
export async function branchHead(owner: string, repo: string, branch: string): Promise<string> {
  const b = await githubGet<{ commit: { sha: string } }>(`/repos/${owner}/${repo}/branches/${encodeRef(branch)}`);
  if (!isOid(b.commit?.sha ?? "")) throw new Error(`GitHub did not say where ${branch} is`);
  return b.commit.sha;
}

/**
 * The repository's whole tree, fetched once and kept until `forgetRepo` or a refresh. A branch
 * is read at the commit it points at, which is remembered: a proposal starts from exactly the
 * version that was opened, and a save can tell whether others changed the file since.
 */
function snapshotFor(p: { owner: string; repo: string; ref: string }): Promise<Snapshot> {
  const k = key(p);
  let s = snapshots.get(k);
  if (!s) {
    const ref = decodeRef(p.ref);
    s = (async (): Promise<Snapshot> => {
      if (isOid(ref)) return { tree: await treeAt(p.owner, p.repo, ref), commit: ref };
      // Not a branch (a tag, say): read it by name. Any other failure is passed on.
      const commit = await branchHead(p.owner, p.repo, ref).catch((e) => {
        if (e instanceof GithubError && e.kind === "not_found") return null;
        throw e;
      });
      if (commit) return { tree: await treeAt(p.owner, p.repo, commit), commit };
      const r = await githubGet<{ tree: GitTreeItem[] }>(`/repos/${p.owner}/${p.repo}/git/trees/${encodeRef(ref)}?recursive=1`);
      return { tree: toRepoTree(r.tree), commit: null };
    })();
    snapshots.set(k, s);
    s.catch(() => snapshots.delete(k)); // do not cache a failure
  }
  return s;
}

const treeFor = async (p: { owner: string; repo: string; ref: string }) => (await snapshotFor(p)).tree;

export const forgetRepo = (p: { owner: string; repo: string; ref: string }) => snapshots.delete(key(p));

/** Which commit a GitHub file was opened at, and its content's hash (null for a new file). */
export async function openedAt(path: string): Promise<{ commit: string | null; blob: string | null }> {
  const p = parseGithubPath(path);
  if (!p) throw new Error("Not a GitHub path");
  const s = await snapshotFor(p);
  const item = s.tree.get(p.path);
  return { commit: s.commit, blob: item && item.type === "blob" ? item.sha : null };
}

/** A file's text from its content hash. */
export async function readBlob(owner: string, repo: string, sha: string): Promise<string> {
  const cached = blobs.get(sha);
  if (cached !== undefined) return cached;
  const blob = await githubGet<{ content: string }>(`/repos/${owner}/${repo}/git/blobs/${sha}`);
  const text = decodeBlob(blob.content);
  blobs.set(sha, text);
  return text;
}

/** Blobs never change for a given hash, so each is fetched once. */
const blobs = new Map<string, string>();

const github: FileBackend = {
  async readText(path) {
    const p = parseGithubPath(path);
    if (!p) throw new Error("Not a GitHub path");
    const item = (await treeFor(p)).get(p.path);
    if (!item || item.type !== "blob") throw new Error(`${p.path} was not found in ${p.owner}/${p.repo}`);
    return readBlob(p.owner, p.repo, item.sha);
  },

  async writeText() {
    throw new Error("GitHub files are saved as proposals, not written directly.");
  },

  async listDir(dir) {
    const p = parseGithubPath(dir);
    if (!p) throw new Error("Not a GitHub path");
    return childrenOf(await treeFor(p), p, p.path);
  },
};

registerBackend("github", github);
