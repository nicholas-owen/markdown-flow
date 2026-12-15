import { GithubError } from "./api";
import { branchHead, forgetRepo, openedAt, readBlob, treeAt } from "./backend";
import { RepoAccess, bringInLatest, findPull, openPull, pullStatus, repoAccess, saveProposal, sendForReview, startProposal, utf8Base64, type PullStatus } from "./writeApi";
import type { FileChange } from "./changes";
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
  /** The commit it started from, on `base`. */
  baseOid?: string;
  /** Whether GitHub opened its pull request as a draft (not offered for every repository). */
  openedAsDraft?: boolean;
  /** Whether it was sent for review from this app. */
  sent?: boolean;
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
const FINISHED_KEY = "mf-proposals-finished";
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

/**
 * Proposals whose pull request was merged or closed, by branch: their tabs say so, and saving
 * from them starts a new proposal. The most recent 50 are kept.
 */
export interface Finished { owner: string; repo: string; branch: string; base: string; baseOid?: string; state: "published" | "closed"; number: number | null; url: string; title: string }

function readFinished(): Finished[] {
  try { const v = JSON.parse(localStorage.getItem(FINISHED_KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function finishedFor(owner: string, repo: string, branch: string): Finished | null {
  const k = repoKey(owner, repo);
  return readFinished().find((f) => repoKey(f.owner, f.repo) === k && f.branch === branch) ?? null;
}
function rememberFinished(p: Proposal, state: Finished["state"]) {
  const rest = readFinished().filter((f) => !(repoKey(f.owner, f.repo) === repoKey(p.owner, p.repo) && f.branch === p.branch));
  const f: Finished = { owner: p.owner, repo: p.repo, branch: p.branch, base: p.base, baseOid: p.baseOid, state, number: p.number, url: p.url, title: p.title };
  try { localStorage.setItem(FINISHED_KEY, JSON.stringify([f, ...rest].slice(0, 50))); } catch { /* this session only */ }
}
function finish(p: Proposal, state: Finished["state"]) {
  rememberFinished(p, state);
  if (state === "published" && p.base) forgetRepo({ owner: p.owner, repo: p.repo, ref: p.base }); // the merge changed it
  forgetProposal(p.owner, p.repo);
}

/** Whether a path is on one of the app's proposal branches. */
export const onProposalBranch = (path: string | null) => {
  const p = path ? parseGithubPath(path) : null;
  return !!p && decodeRef(p.ref).startsWith("mf/");
};

/**
 * Where to open a GitHub file from: a file the open proposal has changed opens from the
 * proposal's branch, so its tab is the proposal's version (and the one already open, if it is).
 * Anything else opens where it was asked for.
 */
export function preferProposal(path: string): string {
  const p = parseGithubPath(path);
  if (!p || !p.path) return path;
  const proposal = proposalFor(p.owner, p.repo);
  if (!proposal || decodeRef(p.ref) !== proposal.base || !proposal.files.includes(p.path)) return path;
  return onBranch(p, proposal.branch);
}

/** The other way: where the file list shows a file open from the proposal's branch. */
export function listedPath(path: string): string {
  const p = parseGithubPath(path);
  if (!p || !p.path) return path;
  const proposal = proposalFor(p.owner, p.repo);
  if (!proposal || decodeRef(p.ref) !== proposal.branch) return path;
  return onBranch(p, proposal.base);
}

/**
 * Catches up with the branch of a file open from GitHub, the main version or a proposal's: if
 * it has moved on GitHub (a merge, the website, another computer, a co-author), its files are
 * read afresh, and for a proposal this computer's record moves with it. The caller then compares
 * each open tab with the new version: tabs without edits reload, tabs with edits ask which
 * version to keep. Returns whether the branch had moved.
 */
export async function catchUp(path: string): Promise<boolean> {
  const p = parseGithubPath(path);
  if (!p) return false;
  const branch = decodeRef(p.ref);
  if (/^([0-9a-f]{40}|[0-9a-f]{64})$/i.test(branch)) return false; // a commit never moves
  const head = await branchHead(p.owner, p.repo, branch).catch((e) => {
    if (e instanceof GithubError && e.kind === "not_found") return null; // a tag, or a deleted branch
    throw e;
  });
  if (!head) return false;
  const opened = await openedAt(path);
  const proposal = proposalFor(p.owner, p.repo);
  if (proposal?.branch === branch && proposal.headOid !== head) rememberProposal({ ...proposal, headOid: head });
  if (opened.commit === head) return false;
  forgetRepo({ owner: p.owner, repo: p.repo, ref: p.ref });
  return true;
}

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

  // A tab from a proposal that was published or closed: its edits go to the open proposal, or
  // a new one from the main version as it is now, unless the file changed there meanwhile.
  const finished = ref.startsWith("mf/") ? finishedFor(owner, repo, ref) : null;
  if (finished) {
    const known = [opened.blob];
    if (finished.baseOid) known.push((await fileAt(owner, repo, finished.baseOid, p.path)).blob);
    if (proposal) {
      const there = await fileAt(owner, repo, proposal.headOid, p.path);
      if (!known.includes(there.blob)) {
        return { kind: "differs", theirs: there.text ?? "", path: onBranch(p, proposal.branch), why: `${fileName} is different in your proposal “${proposal.title}”.` };
      }
      return commit(proposal, p.path, text, fileName, proposal.headOid);
    }
    const head = await branchHead(owner, repo, finished.base);
    const there = await fileAt(owner, repo, head, p.path);
    if (!known.includes(there.blob)) {
      return {
        kind: "differs", theirs: there.text ?? "", path: onBranch(p, finished.base),
        why: `${fileName} has changed in the main version since your proposal was ${finished.state === "published" ? "published" : "closed"}.`,
      };
    }
    const started = await start(owner, repo, finished.base, head, text, fileName);
    if (!("branch" in started)) return started;
    return commit(started, p.path, text, fileName, started.headOid);
  }

  // A proposal branch this computer has no record of (a cleared store, another computer):
  // carry on with it, from the version that was opened.
  if (ref.startsWith("mf/") && (!proposal || proposal.branch !== ref)) {
    if (!opened.commit) throw new GithubError("Can't tell which version of the proposal this is. Open the file again.", "invalid");
    const access = await accessFor(owner, repo);
    proposal = { owner, repo, base: access.default_branch, branch: ref, headOid: opened.commit, number: null, url: "", title: titleFor(text, fileName), files: [] };
  }

  if (!proposal) {
    if (!opened.commit) throw new GithubError("Can't tell which version of this file was opened. Open it again from the repository.", "invalid");
    const started = await start(owner, repo, ref, opened.commit, text, fileName);
    if (!("branch" in started)) return started;
    proposal = started;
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

/** Starts a proposal on `base` at `baseOid`, after checking access and asking the user. */
async function start(owner: string, repo: string, base: string, baseOid: string, text: string, fileName: string): Promise<Proposal | SaveOutcome> {
  const access = await accessFor(owner, repo);
  if (access.route !== "branch") return { kind: "read_only", reason: readOnlyReason(owner, repo, access) };
  const title = titleFor(text, fileName);
  let started;
  try {
    started = await startProposal(owner, repo, baseOid, title);
  } catch (e) {
    if (e instanceof GithubError && e.kind === "cancelled") return { kind: "cancelled" };
    throw e;
  }
  const proposal: Proposal = { owner, repo, base, baseOid, branch: started.branch, headOid: started.head_oid, number: null, url: "", title, files: [] };
  rememberProposal(proposal);
  return proposal;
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
      saved = { ...saved, number: pr.number, url: pr.url, openedAsDraft: pr.draft };
      rememberProposal(saved);
    } catch (e) {
      // The save itself worked: the pull request is tried again at the next save.
      note = `Saved to your proposal, but its pull request couldn't be opened yet: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { kind: "saved", path: onBranch({ owner, repo, path: filePath }, branch), proposal: saved, note };
}

// ---- Where a proposal stands --------------------------------------------------------------------

export type ProposalState = "draft" | "in_review" | "main_changed" | "published" | "closed";

/** What the pill says about the proposal a tab belongs to. */
export interface ProposalView {
  owner: string;
  repo: string;
  branch: string;
  base: string;
  state: ProposalState;
  title: string;
  number: number | null;
  url: string;
  /** Commits on the main version the proposal doesn't have yet. */
  behindBy: number;
}

/** The pill's state from GitHub's answer. "Main changed" comes first: it's the one to act on. */
export function stateFrom(p: Pick<Proposal, "sent" | "openedAsDraft">, s: Pick<PullStatus, "state" | "draft" | "behind_by">): ProposalState {
  if (s.state === "merged") return "published";
  if (s.state === "closed") return "closed";
  if (s.behind_by > 0) return "main_changed";
  // Where GitHub opened it as a draft, "ready for review" on GitHub counts too.
  return p.sent || (p.openedAsDraft !== false && !s.draft) ? "in_review" : "draft";
}

/**
 * Where the proposal of the file at `path` stands, asking GitHub. Null for a file that isn't on
 * a proposal's branch. A proposal found merged or closed is finished here: the next save starts
 * a new one.
 */
export async function proposalView(path: string): Promise<ProposalView | null> {
  const p = parseGithubPath(path);
  if (!p) return null;
  const branch = decodeRef(p.ref);
  if (!branch.startsWith("mf/")) return null;
  const { owner, repo } = p;
  const done = finishedFor(owner, repo, branch);
  if (done) return { owner, repo, branch, base: done.base, state: done.state, title: done.title, number: done.number, url: done.url, behindBy: 0 };
  let proposal = proposalFor(owner, repo);
  const view = (pr: Proposal, state: ProposalState, behindBy = 0): ProposalView =>
    ({ owner, repo, branch, base: pr.base, state, title: pr.title, number: pr.number, url: pr.url, behindBy });
  if (!proposal || proposal.branch !== branch || proposal.number === null) {
    // No record of this proposal's pull request here (another computer, a cleared store, or a
    // pull request that couldn't be opened): look for it on GitHub by its branch.
    const number = await findPull(owner, repo, branch);
    const fallback: Proposal = proposal?.branch === branch ? proposal : {
      owner, repo, base: "", branch, headOid: "", number: null, url: "", title: branch.split("/").slice(2).join("/"), files: [],
    };
    if (number === null) return view(fallback, "draft");
    const status = await pullStatus(owner, repo, number);
    const found: Proposal = { ...fallback, base: status.base, number, url: status.url, headOid: fallback.headOid || status.head_oid };
    const state = stateFrom(found, status);
    if (state === "published" || state === "closed") {
      if (proposal?.branch === branch) finish(found, state);
      else rememberFinished(found, state);
    } else if (!proposal || proposal.branch === branch) {
      rememberProposal(found); // this computer carries on with it
    }
    return view(found, state, status.behind_by);
  }
  const status = await pullStatus(owner, repo, proposal.number);
  const state = stateFrom(proposal, status);
  if (state === "published" || state === "closed") finish(proposal, state);
  return view(proposal, state, status.behind_by);
}

/**
 * Brings the latest from the main version into the proposal, as a merge GitHub makes. On
 * "conflict" nothing changes: both sides changed the same lines.
 */
export async function bringIn(owner: string, repo: string) {
  const proposal = proposalFor(owner, repo);
  if (!proposal) throw new GithubError("There's no open proposal here.", "invalid");
  // The main version as it is now becomes the point the proposal is compared from.
  const baseNow = await branchHead(owner, repo, proposal.base);
  const r = await bringInLatest(owner, repo, proposal.branch, proposal.base);
  if (r.outcome === "merged" && r.oid) {
    rememberProposal({ ...proposal, headOid: r.oid, baseOid: baseNow });
    forgetRepo({ owner, repo, ref: proposal.branch });
  }
  return r;
}

/**
 * What the open proposal in a repository changes: each of its files as it is in the main version
 * (where the proposal started, or last brought in the latest) and as it is in the proposal now.
 */
export async function proposalChanges(owner: string, repo: string): Promise<FileChange[]> {
  const proposal = proposalFor(owner, repo);
  if (!proposal) return [];
  const [from, to] = await Promise.all([
    proposal.baseOid ? Promise.resolve(proposal.baseOid) : branchHead(owner, repo, proposal.base),
    branchHead(owner, repo, proposal.branch),
  ]);
  return Promise.all(proposal.files.map(async (path) => {
    const [a, b] = await Promise.all([fileAt(owner, repo, from, path), fileAt(owner, repo, to, path)]);
    return { path, before: a.text, after: b.text };
  }));
}

/** Sends the open proposal for review with the title and description the user wrote. */
export async function sendProposal(owner: string, repo: string, title: string, body: string, reviewers: string[]): Promise<"sent" | "cancelled"> {
  const proposal = proposalFor(owner, repo);
  if (!proposal?.number) throw new GithubError("This proposal has no pull request yet. Save it again first.", "invalid");
  try {
    await sendForReview(owner, repo, proposal.number, title, body, reviewers);
  } catch (e) {
    if (e instanceof GithubError && e.kind === "cancelled") return "cancelled";
    throw e;
  }
  rememberProposal({ ...proposal, title: title.trim(), sent: true });
  return "sent";
}

/** GitHub user names from what someone typed: "bob, @carol dave" gives ["bob", "carol", "dave"]. */
export function reviewerNames(text: string): string[] {
  return text.split(/[\s,;]+/).map((x) => x.replace(/^@/, "")).filter((x) => /^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(x));
}
