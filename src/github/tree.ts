import { TreeEntry, sortEntries, visibleEntry } from "../workspace/tree";
import { formatGithubPath, GithubPath } from "../workspace/backends";

/** One item of GitHub's "git tree" answer. */
export interface GitTreeItem {
  path: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size?: number;
}

/** A repository's whole tree, by path. */
export type RepoTree = Map<string, GitTreeItem>;

export const toRepoTree = (items: GitTreeItem[]): RepoTree => new Map(items.map((i) => [i.path, i]));

/** The folders and Markdown files directly inside `dir` (a path inside the repository). */
export function childrenOf(tree: RepoTree, base: Omit<GithubPath, "path">, dir: string): TreeEntry[] {
  const prefix = dir ? dir.replace(/\/+$/, "") + "/" : "";
  const out: TreeEntry[] = [];
  for (const item of tree.values()) {
    if (!item.path.startsWith(prefix)) continue;
    const rest = item.path.slice(prefix.length);
    if (!rest || rest.includes("/")) continue;
    const isDir = item.type === "tree";
    if (item.type === "commit") continue; // a submodule
    if (!visibleEntry(rest, isDir)) continue;
    out.push({ name: rest, path: formatGithubPath({ ...base, path: item.path }), isDir });
  }
  return sortEntries(out);
}

/** GitHub sends file contents as base64 with line breaks; this gives back the UTF-8 text. */
export function decodeBlob(base64: string): string {
  const bin = atob(base64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}
