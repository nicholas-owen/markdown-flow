import { GithubError } from "./api";
import { branchHead, forgetRepo, openedAt, readBlob, treeAt } from "./backend";
import { RepoAccess, openPull, repoAccess, saveProposal, startProposal, utf8Base64 } from "./writeApi";
import { decodeRef, encodeRef, formatGithubPath, parseGithubPath } from "../workspace/backends";

/**
 * Proposals: saving a GitHub file never changes the version everyone reads. The first save in a
 * repository starts a proposal (a branch of the user's own, "mf/<login>/…", and a draft pull
 * request); later saves add to it. See GITHUB-COLLABORATION-DESIGN.md.
 *
 * One open proposal per repository: files saved from the main version join it.
 */
export interface Proposal {
  owner: string;
  repo: string;
  /** The branch it is proposed to, usually the default branch. */
  base: string;
  branch: string;
  /** The commit the branch points at, as far as this computer knows. Every save names it. */
  headOid: string;
  /** The pull request, once opened. */
  number: number | null;
  url: string;
  title: string;
  files: string[];
}

const STORE_KEY = "mf-proposals";
const repoKey = (owner: string, repo: string) => `${owner}/${repo}`.toLowerCase();

function readStore(): Record<string, Proposal> {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") ?? {}; } catch { return {}; }
}
function writeStore(all: Record<string, Proposal>) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch { /* kept for this session only */ }
}

/** The open proposal in a repository, if this computer has one. */
export function proposalFor(owner: string, repo: string): Proposal | null {
  return readStore()[repoKey(owner, repo)] ?? null;
}
export function rememberProposal(p: Proposal) {
  writeStore({ ...readStore(), [repoKey(p.owner, p.repo)]: p });
}
export function forgetProposal(owner: string, repo: string) {
  const all = readStore();
  delete all[repoKey(owner, repo)];
  writeStore(all);
}

/** Whether a path is on one of the app's proposal branches. */
export const onProposalBranch = (path: string | null) => {
  const p = path ? parseGithubPath(path) : null;
  return !!p && decodeRef(p.ref).startsWith("mf/");
};

/** A proposal's title: the note's first heading, or "Update <file>". */
export function titleFor(text: string, fileName: string): string {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ""); // past any front matter
  const heading = /^#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(body)?.[1]?.trim();
  return (heading ? `Update ${heading}` : `Update ${fileName}`).slice(0, 120);
}

/** What the app writes into a new pull request. The user can change it on GitHub. */
export function pullBody(files: string[]): string {
  return ["Proposed in markdown-flow.", "", "Changed:", ...files.map((f) => `- \`${f}\``)].join("\n");
}

/** Plain words for why a repository can't be saved to. */
export function readOnlyReason(owner: string, repo: string, access: RepoAccess): string {
  if (access.route === "fork") return `You can read ${owner}/${repo} but not change it. Proposing changes through your own copy (a fork) comes in a later version.`;
  switch (access.reason) {
    case "archived": return `${owner}/${repo} is archived, so nothing can be saved to it.`;
    case "app_permissions": return `markdown-flow doesn't have permission to save to ${owner}'s repositories yet. It needs approving on GitHub, by ${owner} or an owner of it.`;
    default: return `You can read ${owner}/${repo} but not change it.`;
  }
}

/** Write access is checked once per repository per session. */
const accessCache = new Map<string, Promise<RepoAccess>>();
export function accessFor(owner: string, repo: string): Promise<RepoAccess> {
  const k = repoKey(owner, repo);
  let a = accessCache.get(k);
  if (!a) {
    a = repoAccess(owner, repo);
    accessCache.set(k, a);
    a.catch(() => accessCache.delete(k)); // a refusal is never remembered
  }
  return a;
}
export const forgetAccess = () => accessCache.clear();

export type SaveOutcome =
  /** Saved as a commit on the proposal's branch. `path` is the file's path on that branch. */
  | { kind: "saved"; path: string; proposal: Proposal; note: string | null }
  /** Nothing can be saved to this repository: offer a copy on this computer. */
  | { kind: "read_only"; reason: string }
  /** The user said no in the confirmation. */
  | { kind: "cancelled" }
  /**
   * The file is different on the proposal's branch from the version being saved over. Nothing
   * was saved: the user chooses which to keep. `theirs` is that version, and `path` the
   * file on the proposal's branch: either choice moves the tab there, and "Keep mine" saves over
   * it as a new commit (both versions stay in the proposal's history).
   */
  | { kind: "differs"; theirs: string; path: string; why: string };

/** The text of one file at one commit, or null if it is not there. */
async function fileAt(owner: string, repo: string, commit: string, path: string): Promise<{ blob: string | null; text: string | null }> {
  const item = (await treeAt(owner, repo, commit)).get(path);
  if (!item || item.type !== "blob") return { blob: null, text: null };
  return { blob: item.sha, text: await readBlob(owner, repo, item.sha) };
}

/**
 * Saves a GitHub file as part of the repository's proposal, starting one if needed. Throws a
 * GithubError when GitHub refuses; the caller keeps the edits either way.
 */
export async function saveToGithub(path: string, text: string, fileName: string): Promise<SaveOutcome> {
  const p = parseGithubPath(path);
  if (!p || !p.path) throw new GithubError("Not a file on GitHub", "invalid");
  const { owner, repo } = p;
  const ref = decodeRef(p.ref);
  let proposal = proposalFor(owner, repo);
  const opened = await openedAt(path);

  // A proposal branch this computer has no record of (a cleared store, another computer):
  // carry on with it, from the version that was opened.
  if (ref.startsWith("mf/") && (!proposal || proposal.branch !== ref)) {
    if (!opened.commit) throw new GithubError("Can't tell which version of the proposal this is. Open the file again.", "invalid");
    const access = await accessFor(owner, repo);
    proposal = { owner, repo, base: access.default_branch, branch: ref, headOid: opened.commit, number: null, url: "", title: titleFor(text, fileName), files: [] };
  }

  if (!proposal) {
    const access = await accessFor(owner, repo);
    if (access.route !== "branch") return { kind: "read_only", reason: readOnlyReason(owner, repo, access) };
    if (!opened.commit) throw new GithubError("Can't tell which version of this file was opened. Open it again from the repository.", "invalid");
    const title = titleFor(text, fileName);
    let started;
    try {
      started = await startProposal(owner, repo, opened.commit, title);
    } catch (e) {
      if (e instanceof GithubError && e.kind === "cancelled") return { kind: "cancelled" };
      throw e;
    }
    proposal = { owner, repo, base: ref, branch: started.branch, headOid: started.head_oid, number: null, url: "", title, files: [] };
    rememberProposal(proposal);
  } else if (ref !== proposal.branch) {
    // Saved from another branch (usually main) into the open proposal: only if the proposal
    // hasn't changed this file, or saving would undo its changes there.
    const there = await fileAt(owner, repo, proposal.headOid, p.path);
    if (there.blob !== opened.blob) {
      return {
        kind: "differs", theirs: there.text ?? "", path: onBranch(p, proposal.branch),
        why: `${fileName} is different in your proposal “${proposal.title}”.`,
      };
    }
  }
  return commit(proposal, p.path, text, fileName, proposal.headOid);
}

const onBranch = (p: { owner: string; repo: string; path: string }, branch: string) =>
  formatGithubPath({ owner: p.owner, repo: p.repo, ref: encodeRef(branch), path: p.path });

async function commit(proposal: Proposal, filePath: string, text: string, fileName: string, expected: string): Promise<SaveOutcome> {
  const { owner, repo, branch } = proposal;
  const files = [{ path: filePath, base64: utf8Base64(text) }];
  const message = `Update ${fileName}`;
  let oid: string;
  try {
    oid = (await saveProposal(owner, repo, branch, expected, files, [], message)).oid;
  } catch (e) {
    if (!(e instanceof GithubError) || e.kind !== "moved") throw e;
    // The branch moved on (another computer, a co-author). If this file wasn't touched there,
    // save on top of their work; if it was, let the user choose.
    const head = await branchHead(owner, repo, branch);
    const [mine, theirs] = await Promise.all([fileAt(owner, repo, expected, filePath), fileAt(owner, repo, head, filePath)]);
    if (mine.blob !== theirs.blob) {
      rememberProposal({ ...proposal, headOid: head });
      return {
        kind: "differs", theirs: theirs.text ?? "", path: onBranch({ owner, repo, path: filePath }, branch),
        why: `${fileName} was changed in your proposal on GitHub since you opened it (another computer, or a co-author).`,
      };
    }
    oid = (await saveProposal(owner, repo, branch, head, files, [], message)).oid;
  }

  let saved: Proposal = { ...proposal, headOid: oid, files: [...new Set([...proposal.files, filePath])] };
  rememberProposal(saved);
  forgetRepo({ owner, repo, ref: branch }); // the branch's tree is new: read it afresh

  let note: string | null = null;
  if (saved.number === null) {
    try {
      const pr = await openPull(owner, repo, branch, saved.base, saved.title, pullBody(saved.files));
      saved = { ...saved, number: pr.number, url: pr.url };
      rememberProposal(saved);
    } catch (e) {
      // The save itself worked: the pull request is tried again at the next save.
      note = `Saved to your proposal, but its pull request couldn't be opened yet: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { kind: "saved", path: onBranch({ owner, repo, path: filePath }, branch), proposal: saved, note };
}
