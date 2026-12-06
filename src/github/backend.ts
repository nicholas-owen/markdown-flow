import { FileBackend, parseGithubPath, registerBackend } from "../workspace/backends";
import { githubGet } from "./api";
import { GitTreeItem, RepoTree, childrenOf, decodeBlob, toRepoTree } from "./tree";

const trees = new Map<string, Promise<RepoTree>>();
const key = (p: { owner: string; repo: string; ref: string }) => `${p.owner}/${p.repo}@${p.ref}`;

/** The repository's whole tree, fetched once and kept until `forgetRepo` or a refresh. */
function treeFor(p: { owner: string; repo: string; ref: string }): Promise<RepoTree> {
  const k = key(p);
  let t = trees.get(k);
  if (!t) {
    t = githubGet<{ tree: GitTreeItem[] }>(
      `/repos/${p.owner}/${p.repo}/git/trees/${encodeURIComponent(p.ref)}?recursive=1`,
    ).then((r) => toRepoTree(r.tree));
    trees.set(k, t);
    t.catch(() => trees.delete(k)); // do not cache a failure
  }
  return t;
}

export const forgetRepo = (p: { owner: string; repo: string; ref: string }) => trees.delete(key(p));

/** Blobs never change for a given hash, so each is fetched once. */
const blobs = new Map<string, string>();

const github: FileBackend = {
  async readText(path) {
    const p = parseGithubPath(path);
    if (!p) throw new Error("Not a GitHub path");
    const item = (await treeFor(p)).get(p.path);
    if (!item || item.type !== "blob") throw new Error(`${p.path} was not found in ${p.owner}/${p.repo}`);
    const cached = blobs.get(item.sha);
    if (cached !== undefined) return cached;
    const blob = await githubGet<{ content: string }>(`/repos/${p.owner}/${p.repo}/git/blobs/${item.sha}`);
    const text = decodeBlob(blob.content);
    blobs.set(item.sha, text);
    return text;
  },

  async writeText() {
    throw new Error("Saving to GitHub is not available yet. This repository is open read-only.");
  },

  async listDir(dir) {
    const p = parseGithubPath(dir);
    if (!p) throw new Error("Not a GitHub path");
    return childrenOf(await treeFor(p), p, p.path);
  },
};

registerBackend("github", github);
