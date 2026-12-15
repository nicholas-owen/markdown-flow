import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A small GitHub behind the mocked invoke: commits are trees of path → text, branches point at
 * commits, and the write commands behave as src-tauri/src/github/write.rs does (a save names the
 * head it expects, and is refused as "moved" if the branch is elsewhere).
 */
let n = 0;
const oid = () => (++n).toString(16).padStart(40, "0");
let commits: Map<string, Map<string, string>>;
let branches: Map<string, string>;
let access: { default_branch: string; route: string; reason: string | null };
let startAnswer: "ok" | "cancel";
let pullFails: boolean;
let pull: { state: "open" | "closed" | "merged"; draft: boolean; behind_by: number };
let bringAnswer: "merge" | "conflict";
let reviewAnswer: "ok" | "cancel";
let calls: { cmd: string; args: Record<string, unknown> }[];

const blobSha = (text: string) => createHash("sha1").update(text).digest("hex");
const blobs = new Map<string, string>();
const reply = (body: unknown, status = 200) => ({ status, body: JSON.stringify(body), kind: status >= 400 ? "not_found" : null, sso_orgs: [] });

function commitOf(parent: string, files: Record<string, string>): string {
  const tree = new Map(commits.get(parent));
  for (const [p, t] of Object.entries(files)) tree.set(p, t);
  const id = oid();
  commits.set(id, tree);
  return id;
}

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push({ cmd, args });
    if (cmd === "github_api_get") {
      const path = String(args.path);
      let m = /^\/repos\/acme\/[\w-]+\/branches\/([^/?]+)$/.exec(path);
      if (m) {
        const head = branches.get(decodeURIComponent(m[1]));
        return head ? reply({ commit: { sha: head } }) : reply({ message: "Branch not found" }, 404);
      }
      m = /^\/repos\/acme\/[\w-]+\/git\/trees\/([0-9a-f]{40})\?recursive=1$/.exec(path);
      if (m) {
        const tree = commits.get(m[1]);
        if (!tree) return reply({ message: "Not Found" }, 404);
        return reply({ tree: [...tree].map(([p, t]) => { const sha = blobSha(t); blobs.set(sha, t); return { path: p, type: "blob", sha }; }) });
      }
      m = /^\/repos\/acme\/[\w-]+\/git\/blobs\/(\w+)$/.exec(path);
      if (m) return reply({ content: Buffer.from(blobs.get(m[1]) ?? "").toString("base64") });
      return reply({ message: "Not Found" }, 404);
    }
    if (cmd === "github_repo_access") return access;
    if (cmd === "github_start_proposal") {
      if (startAnswer === "cancel") throw { kind: "cancelled", message: "Not started", sso_url: null };
      const branch = `mf/alice/${String(args.title).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-0001`;
      branches.set(branch, String(args.baseOid));
      return { branch, head_oid: args.baseOid };
    }
    if (cmd === "github_save_proposal") {
      const branch = String(args.branch);
      if (branches.get(branch) !== args.expectedHead) throw { kind: "moved", message: "Expected branch to point to …", sso_url: null };
      const files = Object.fromEntries((args.files as { path: string; base64: string }[]).map((f) => [f.path, Buffer.from(f.base64, "base64").toString("utf8")]));
      const id = commitOf(String(args.expectedHead), files);
      branches.set(branch, id);
      return { oid: id };
    }
    if (cmd === "github_send_for_review") {
      if (reviewAnswer === "cancel") throw { kind: "cancelled", message: "Not sent", sso_url: null };
      return null;
    }
    if (cmd === "github_find_pull") return branches.has(String(args.branch)) ? 7 : null;
    if (cmd === "github_proposal_status") {
      return { ...pull, head_oid: "f".repeat(40), base: "main", ahead_by: 1, url: "https://github.com/acme/docs/pull/7" };
    }
    if (cmd === "github_bring_in_latest") {
      if (bringAnswer === "conflict") return { outcome: "conflict", oid: null };
      const branch = String(args.branch);
      const id = commitOf(branches.get(branch)!, { "notes.md": commits.get(branches.get("main")!)!.get("notes.md")! });
      branches.set(branch, id);
      return { outcome: "merged", oid: id };
    }
    if (cmd === "github_open_pull") {
      if (pullFails) throw { kind: "forbidden", message: "Resource not accessible by integration", sso_url: null };
      return { number: 7, url: "https://github.com/acme/docs/pull/7", draft: true };
    }
    throw new Error(`unexpected ${cmd}`);
  }),
}));

import { proposalChanges, reviewerNames, sendProposal, bringIn, finishedFor, proposalView, stateFrom, catchUp, listedPath, pullBody, preferProposal, proposalFor, saveToGithub, titleFor, forgetAccess } from "../src/github/proposals";
import { fromWriteError, utf8Base64 } from "../src/github/writeApi";
import { decodeRef, encodeRef, formatGithubPath, githubRoot, parseGithubPath } from "../src/workspace/backends";
import { pillLabel, whereLabel } from "../src/github/where";

(window as unknown as { __TAURI_INTERNALS__: object }).__TAURI_INTERNALS__ = {};

// Each test gets its own repository name, so nothing read in one test is remembered in the next.
let repo = "docs";
let mainAt = "";
const onMain = (file: string) => `github://acme/${repo}@main/${file}`;
const made = (cmd: string) => calls.filter((c) => c.cmd === cmd);

beforeEach(() => {
  repo = `docs-${++n}`;
  commits = new Map([["0".repeat(40), new Map()]]);
  mainAt = commitOf("0".repeat(40), { "plan.md": "# Trip\n\nDay one", "notes.md": "notes" });
  branches = new Map([["main", mainAt]]);
  access = { default_branch: "main", route: "branch", reason: null };
  startAnswer = "ok";
  pullFails = false;
  pull = { state: "open", draft: true, behind_by: 0 };
  bringAnswer = "merge";
  reviewAnswer = "ok";
  calls = [];
  localStorage.clear();
  forgetAccess();
});

describe("saving a GitHub file", () => {
  it("starts a proposal at the opened commit, saves to it and opens a draft pull request", async () => {
    const out = await saveToGithub(onMain("plan.md"), "# Trip\n\nDay two", "plan.md");
    expect(out.kind).toBe("saved");
    if (out.kind !== "saved") return;
    expect(made("github_start_proposal")[0].args).toMatchObject({ owner: "acme", repo, baseOid: mainAt, title: "Update Trip" });
    expect(out.path).toBe(`github://acme/${repo}@mf%2Falice%2Fupdate-trip-0001/plan.md`);
    expect(commits.get(branches.get("mf/alice/update-trip-0001")!)!.get("plan.md")).toBe("# Trip\n\nDay two");
    expect(branches.get("main")).toBe(mainAt); // the main version never changes
    expect(out.proposal).toMatchObject({ number: 7, base: "main", files: ["plan.md"] });
    expect(made("github_open_pull")[0].args).toMatchObject({ branch: "mf/alice/update-trip-0001", base: "main", title: "Update Trip" });
    expect(proposalFor("acme", repo)?.headOid).toBe(branches.get("mf/alice/update-trip-0001"));
  });

  it("adds later saves to the same proposal, from its branch or from the main version", async () => {
    const first = await saveToGithub(onMain("plan.md"), "# Trip\n\nv2", "plan.md");
    if (first.kind !== "saved") throw new Error(first.kind);
    const again = await saveToGithub(first.path, "# Trip\n\nv3", "plan.md");
    const other = await saveToGithub(onMain("notes.md"), "more notes", "notes.md");
    expect([again.kind, other.kind]).toEqual(["saved", "saved"]);
    expect(made("github_start_proposal")).toHaveLength(1);
    expect(made("github_open_pull")).toHaveLength(1);
    const head = commits.get(branches.get("mf/alice/update-trip-0001")!)!;
    expect([head.get("plan.md"), head.get("notes.md")]).toEqual(["# Trip\n\nv3", "more notes"]);
    expect(proposalFor("acme", repo)?.files).toEqual(["plan.md", "notes.md"]);
  });

  it("won't undo the proposal's changes from an older copy opened from the main version", async () => {
    await saveToGithub(onMain("plan.md"), "# Trip\n\nmine in the proposal", "plan.md");
    const before = made("github_save_proposal").length;
    const out = await saveToGithub(onMain("plan.md"), "# Trip\n\nfrom main", "plan.md");
    expect(out).toMatchObject({ kind: "differs", theirs: "# Trip\n\nmine in the proposal" });
    expect(made("github_save_proposal")).toHaveLength(before);
  });

  it("saves on top when another computer changed only other files", async () => {
    const first = await saveToGithub(onMain("plan.md"), "# Trip\n\nv2", "plan.md");
    if (first.kind !== "saved") throw new Error(first.kind);
    const branch = "mf/alice/update-trip-0001";
    branches.set(branch, commitOf(branches.get(branch)!, { "notes.md": "from the laptop" }));
    const out = await saveToGithub(first.path, "# Trip\n\nv3", "plan.md");
    expect(out.kind).toBe("saved");
    const head = commits.get(branches.get(branch)!)!;
    expect([head.get("plan.md"), head.get("notes.md")]).toEqual(["# Trip\n\nv3", "from the laptop"]);
  });

  it("asks which version to keep when another computer changed the same file", async () => {
    const first = await saveToGithub(onMain("plan.md"), "# Trip\n\nv2", "plan.md");
    if (first.kind !== "saved") throw new Error(first.kind);
    const branch = "mf/alice/update-trip-0001";
    branches.set(branch, commitOf(branches.get(branch)!, { "plan.md": "# Trip\n\nfrom the laptop" }));
    const out = await saveToGithub(first.path, "# Trip\n\nv3", "plan.md");
    expect(out).toMatchObject({ kind: "differs", theirs: "# Trip\n\nfrom the laptop", path: first.path });
    expect(commits.get(branches.get(branch)!)!.get("plan.md")).toBe("# Trip\n\nfrom the laptop");
    // "Keep mine": the next save from the branch goes on top of theirs.
    const kept = await saveToGithub(first.path, "# Trip\n\nv3", "plan.md");
    expect(kept.kind).toBe("saved");
    expect(commits.get(branches.get(branch)!)!.get("plan.md")).toBe("# Trip\n\nv3");
  });

  it("offers a copy instead when the repository can't be saved to", async () => {
    access = { default_branch: "main", route: "read_only", reason: "app_permissions" };
    const out = await saveToGithub(onMain("plan.md"), "x", "plan.md");
    expect(out.kind).toBe("read_only");
    if (out.kind === "read_only") expect(out.reason).toMatch(/permission to save to acme's repositories/);
    expect(made("github_start_proposal")).toHaveLength(0);
  });

  it("does nothing when the user cancels the confirmation", async () => {
    startAnswer = "cancel";
    expect(await saveToGithub(onMain("plan.md"), "x", "plan.md")).toEqual({ kind: "cancelled" });
    expect(proposalFor("acme", repo)).toBeNull();
  });

  it("keeps a save that worked when the pull request can't be opened, and tries again next time", async () => {
    pullFails = true;
    const first = await saveToGithub(onMain("plan.md"), "# Trip\n\nv2", "plan.md");
    expect(first).toMatchObject({ kind: "saved", note: expect.stringMatching(/pull request couldn't be opened/) });
    pullFails = false;
    if (first.kind !== "saved") return;
    const again = await saveToGithub(first.path, "# Trip\n\nv3", "plan.md");
    expect(again).toMatchObject({ kind: "saved", note: null, proposal: { number: 7 } });
  });

  it("carries on with a proposal branch this computer has no record of", async () => {
    const branch = "mf/alice/older-0042";
    branches.set(branch, commitOf(mainAt, { "plan.md": "# Trip\n\nolder" }));
    const path = `github://acme/${repo}@${encodeRef(branch)}/plan.md`;
    const out = await saveToGithub(path, "# Trip\n\nnewer", "plan.md");
    expect(out.kind).toBe("saved");
    expect(made("github_start_proposal")).toHaveLength(0);
    expect(commits.get(branches.get(branch)!)!.get("plan.md")).toBe("# Trip\n\nnewer");
  });

  it("opens a file the proposal changed from the proposal, so it isn't opened twice", async () => {
    const first = await saveToGithub(onMain("plan.md"), "# Trip\n\nv2", "plan.md");
    if (first.kind !== "saved") throw new Error(first.kind);
    expect(preferProposal(onMain("plan.md"))).toBe(first.path);
    expect(preferProposal(onMain("notes.md"))).toBe(onMain("notes.md")); // not changed in the proposal
    expect(listedPath(first.path)).toBe(onMain("plan.md")); // the file list marks it as open
    expect(preferProposal(`github://acme/${repo}@other/plan.md`)).toBe(`github://acme/${repo}@other/plan.md`); // another branch
    expect(preferProposal("github://acme/elsewhere@main/plan.md")).toBe("github://acme/elsewhere@main/plan.md");
  });

  it("catches up with changes made on GitHub, so the next save builds on them", async () => {
    const first = await saveToGithub(onMain("plan.md"), "# Trip\n\nv2", "plan.md");
    if (first.kind !== "saved") throw new Error(first.kind);
    expect(await catchUp(first.path)).toBe(false); // nothing new yet
    const branch = "mf/alice/update-trip-0001";
    branches.set(branch, commitOf(branches.get(branch)!, { "plan.md": "# Trip\n\nfrom the website" }));
    expect(await catchUp(first.path)).toBe(true);
    expect(proposalFor("acme", repo)?.headOid).toBe(branches.get(branch));
    const { readText } = await import("../src/workspace/fs");
    expect(await readText(first.path)).toBe("# Trip\n\nfrom the website"); // read afresh
    // Edits made on top of the website's version save without asking.
    const out = await saveToGithub(first.path, "# Trip\n\nfrom the website, and more", "plan.md");
    expect(out.kind).toBe("saved");
    expect(await catchUp(onMain("plan.md"))).toBe(false); // main hasn't moved
    branches.set("main", commitOf(branches.get("main")!, { "plan.md": "# Trip\n\nmerged" }));
    expect(await catchUp(onMain("plan.md"))).toBe(true); // it has now: read afresh
    expect(await readText(onMain("plan.md"))).toBe("# Trip\n\nmerged");
  });

  it("passes GitHub's refusals on, with the save not made", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    vi.mocked(invoke).mockImplementationOnce(async () => { throw new Error("Could not reach GitHub (dns error)"); });
    await expect(saveToGithub(onMain("plan.md"), "x", "plan.md")).rejects.toMatchObject({ kind: "offline" });
    expect(branches.get("main")).toBe(mainAt);
  });
});

describe("proposal details", () => {
  it("names a proposal after the note's first heading", () => {
    expect(titleFor("---\ntitle: x\n---\n\n## Packing list ##\n", "p.md")).toBe("Update Packing list");
    expect(titleFor("no heading", "p.md")).toBe("Update p.md");
  });

  it("lists the changed files in the pull request", () => {
    expect(pullBody(["a.md", "b/c.md"])).toContain("- `b/c.md`");
  });

  it("keeps a branch with slashes whole in a path", () => {
    const path = formatGithubPath({ owner: "acme", repo: "docs", ref: encodeRef("mf/alice/trip-7f3a"), path: "a/b.md" });
    const p = parseGithubPath(path)!;
    expect([decodeRef(p.ref), p.path]).toEqual(["mf/alice/trip-7f3a", "a/b.md"]);
    expect(whereLabel(p).state).toBe("Draft");
    expect(whereLabel(parseGithubPath("github://acme/docs@main/a.md")!).state).toBe("Viewing");
  });

  it("opens a repository at a branch with slashes in its name", () => {
    const root = githubRoot("acme", "docs", "mf/alice/trip-7f3a");
    expect(root).toBe("github://acme/docs@mf%2Falice%2Ftrip-7f3a");
    const p = parseGithubPath(root)!;
    expect([decodeRef(p.ref), p.path]).toEqual(["mf/alice/trip-7f3a", ""]);
    expect(githubRoot("acme", "docs", "main")).toBe("github://acme/docs@main");
  });

  it("sends text as UTF-8", () => {
    expect(Buffer.from(utf8Base64("Café ✓"), "base64").toString("utf8")).toBe("Café ✓");
  });

  it("turns write refusals into plain words, keeping sign-on links", () => {
    const secret = fromWriteError({ kind: "secret", message: "GH013: Repository rule violations…", sso_url: null });
    expect(secret.kind).toBe("secret");
    expect(secret.message).toMatch(/password or key/);
    const sso = fromWriteError({ kind: "sso", message: "x", sso_url: "https://github.com/orgs/acme/sso" });
    expect(sso.ssoUrl).toBe("https://github.com/orgs/acme/sso");
    expect(fromWriteError({ kind: "weird", message: "?" }).kind).toBe("other");
  });
});

describe("where a proposal stands", () => {
  const BRANCH = "mf/alice/update-trip-0001";
  const saveFirst = async () => {
    const first = await saveToGithub(onMain("plan.md"), "# Trip\n\nv2", "plan.md");
    if (first.kind !== "saved") throw new Error(first.kind);
    return first.path;
  };

  it("reads the state from GitHub's answer", () => {
    const open = { state: "open" as const, draft: true, behind_by: 0 };
    expect(stateFrom({}, open)).toBe("draft");
    expect(stateFrom({}, { ...open, draft: false })).toBe("in_review"); // marked ready on GitHub
    expect(stateFrom({ openedAsDraft: false }, { ...open, draft: false })).toBe("draft"); // drafts not offered here
    expect(stateFrom({ openedAsDraft: false, sent: true }, { ...open, draft: false })).toBe("in_review");
    expect(stateFrom({}, { ...open, behind_by: 2 })).toBe("main_changed");
    expect(stateFrom({}, { ...open, state: "merged" })).toBe("published");
    expect(stateFrom({}, { ...open, state: "closed", behind_by: 3 })).toBe("closed");
  });

  it("asks GitHub for a proposal's state, and none for the main version", async () => {
    const path = await saveFirst();
    expect(await proposalView(path)).toMatchObject({ state: "draft", number: 7, title: "Update Trip", branch: BRANCH, base: "main" });
    pull = { state: "open", draft: true, behind_by: 3 };
    expect(await proposalView(path)).toMatchObject({ state: "main_changed", behindBy: 3 });
    expect(await proposalView(onMain("plan.md"))).toBeNull();
  });

  it("forgets a published proposal, and the next save starts a new one from the main version", async () => {
    const path = await saveFirst();
    // Merged on GitHub: the main version now has the proposal's change.
    branches.set("main", commitOf(branches.get("main")!, { "plan.md": "# Trip\n\nv2" }));
    pull = { state: "merged", draft: false, behind_by: 0 };
    expect(await proposalView(path)).toMatchObject({ state: "published", number: 7 });
    expect(proposalFor("acme", repo)).toBeNull();
    expect(finishedFor("acme", repo, BRANCH)?.state).toBe("published");
    expect((await proposalView(path))?.state).toBe("published"); // remembered, without asking again
    const { readText } = await import("../src/workspace/fs");
    expect(await readText(onMain("plan.md"))).toBe("# Trip\n\nv2"); // the main version is read afresh after the merge
    const out = await saveToGithub(path, "# Trip\n\nv3", "plan.md");
    expect(out.kind).toBe("saved");
    expect(made("github_start_proposal")).toHaveLength(2);
    expect(made("github_start_proposal")[1].args.baseOid).toBe(branches.get("main"));
  });

  it("asks before saving a closed proposal's file over newer work in the main version", async () => {
    const path = await saveFirst();
    pull = { state: "closed", draft: true, behind_by: 0 };
    await proposalView(path);
    branches.set("main", commitOf(branches.get("main")!, { "plan.md": "# Trip\n\nsomeone else's" }));
    const out = await saveToGithub(path, "# Trip\n\nmine again", "plan.md");
    expect(out).toMatchObject({ kind: "differs", theirs: "# Trip\n\nsomeone else's", path: onMain("plan.md") });
    expect(out.kind === "differs" && out.why).toMatch(/changed in the main version since your proposal was closed/);
    expect(made("github_start_proposal")).toHaveLength(1);
  });

  it("brings the main version's newer changes into the proposal", async () => {
    const path = await saveFirst();
    branches.set("main", commitOf(branches.get("main")!, { "notes.md": "newer notes" }));
    const r = await bringIn("acme", repo);
    expect(r.outcome).toBe("merged");
    expect(proposalFor("acme", repo)?.headOid).toBe(branches.get(BRANCH));
    const { readText } = await import("../src/workspace/fs");
    expect(await readText(path.replace("plan.md", "notes.md"))).toBe("newer notes");
    // The next save builds on the merge, without asking.
    expect((await saveToGithub(path, "# Trip\n\nv3", "plan.md")).kind).toBe("saved");
  });

  it("finds the pull request on GitHub when this computer has no record of it", async () => {
    const path = await saveFirst();
    localStorage.clear(); // another computer, or a cleared store
    pull = { state: "open", draft: false, behind_by: 0 }; // marked ready for review on GitHub
    expect(await proposalView(path)).toMatchObject({ state: "in_review", number: 7, base: "main" });
    expect(proposalFor("acme", repo)).toMatchObject({ branch: BRANCH, number: 7 }); // carried on with
    const unknown = `github://acme/${repo}@${encodeRef("mf/alice/nothing-0009")}/plan.md`;
    expect(await proposalView(unknown)).toMatchObject({ state: "draft", number: null });
  });

  it("changes nothing when bringing in would clash", async () => {
    await saveFirst();
    const before = proposalFor("acme", repo)?.headOid;
    bringAnswer = "conflict";
    expect((await bringIn("acme", repo)).outcome).toBe("conflict");
    expect(proposalFor("acme", repo)?.headOid).toBe(before);
  });

  it("labels each state in the pill", () => {
    const at = parseGithubPath(`github://acme/docs@${encodeRef(BRANCH)}/plan.md`)!;
    const v = (state: "draft" | "in_review" | "main_changed" | "published" | "closed") => ({ branch: BRANCH, state, title: "Update Trip", number: 44 });
    expect(pillLabel(parseGithubPath("github://acme/docs@main/plan.md")!, null)).toEqual({ state: "Viewing", detail: "acme/docs", tone: "viewing" });
    expect(pillLabel(at, null)).toEqual({ state: "Draft", detail: "acme/docs", tone: "draft" });
    expect(pillLabel(at, v("draft"))).toEqual({ state: "Draft", detail: "Update Trip", tone: "draft" });
    expect(pillLabel(at, v("in_review"))).toEqual({ state: "In review", detail: "#44", tone: "review" });
    expect(pillLabel(at, v("main_changed"))).toEqual({ state: "Main changed", detail: "Update Trip", tone: "warn" });
    expect(pillLabel(at, v("published"))).toEqual({ state: "Published", detail: "#44", tone: "done" });
    expect(pillLabel(at, { ...v("closed"), branch: "mf/alice/other-0002" }).state).toBe("Draft"); // another proposal's answer
  });
});

describe("sending a proposal for review", () => {
  const save = async (file: string, text: string) => {
    const out = await saveToGithub(onMain(file), text, file);
    if (out.kind !== "saved") throw new Error(out.kind);
    return out.path;
  };

  it("lists what the proposal changes, file by file", async () => {
    await save("plan.md", "# Trip\n\nDay two");
    await save("notes.md", "more notes");
    expect(await proposalChanges("acme", repo)).toEqual([
      { path: "plan.md", before: "# Trip\n\nDay one", after: "# Trip\n\nDay two" },
      { path: "notes.md", before: "notes", after: "more notes" },
    ]);
  });

  it("compares from the latest brought in, not from where it started", async () => {
    const plan = await save("plan.md", "# Trip\n\nDay two");
    branches.set("main", commitOf(branches.get("main")!, { "notes.md": "newer notes" }));
    await bringIn("acme", repo);
    const out = await saveToGithub(plan.replace("plan.md", "notes.md"), "newer notes, and mine", "notes.md"); // from the proposal, after bringing in
    expect(out.kind).toBe("saved");
    const notes = (await proposalChanges("acme", repo)).find((c) => c.path === "notes.md");
    expect(notes).toEqual({ path: "notes.md", before: "newer notes", after: "newer notes, and mine" });
  });

  it("sends with the user's title, text and reviewers, and remembers it was sent", async () => {
    await save("plan.md", "# Trip\n\nDay two");
    expect(await sendProposal("acme", repo, "  Trip dates  ", "Why: dates moved", ["bob", "carol"])).toBe("sent");
    expect(made("github_send_for_review")[0].args).toEqual({ owner: "acme", repo, number: 7, title: "  Trip dates  ", body: "Why: dates moved", reviewers: ["bob", "carol"] });
    expect(proposalFor("acme", repo)).toMatchObject({ title: "Trip dates", sent: true });
  });

  it("changes nothing when the user cancels the confirmation", async () => {
    await save("plan.md", "# Trip\n\nDay two");
    reviewAnswer = "cancel";
    expect(await sendProposal("acme", repo, "Trip dates", "x", [])).toBe("cancelled");
    expect(proposalFor("acme", repo)?.title).toBe("Update Trip");
    expect(proposalFor("acme", repo)?.sent).toBeUndefined();
  });

  it("reads reviewers' names from what was typed", () => {
    expect(reviewerNames("bob, @carol  dave;eve,, not/valid -x")).toEqual(["bob", "carol", "dave", "eve"]);
  });
});
