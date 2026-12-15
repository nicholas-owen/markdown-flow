import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Every call to the Rust side goes through invoke: answer it from a table per test.
type Reply = { status: number; body: string; kind?: string | null; sso_url?: string | null; sso_orgs?: string[] } | Error;
let replies: Record<string, Reply> = {};
const calls: string[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: { path?: string }) => {
    if (cmd === "github_status") return { configured: true, signed_in: true, login: "alice" };
    if (cmd === "github_sign_out") return undefined;
    if (cmd === "github_device_start") return { device_code: "d", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 };
    if (cmd === "open_link") return true;
    const path = args?.path ?? "";
    calls.push(path);
    const r = replies[path] ?? { status: 200, body: "[]" };
    if (r instanceof Error) throw r;
    return r;
  }),
}));

import { GithubError, explain, fromInvokeError, githubFetch, isGithubPage } from "../src/github/api";
import { listAccess } from "../src/github/repos";
import GithubDialog from "../src/components/GithubDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(window as unknown as { __TAURI_INTERNALS__: object }).__TAURI_INTERNALS__ = {};

const ok = (body: unknown, extra: Partial<Exclude<Reply, Error>> = {}): Reply => ({ status: 200, body: JSON.stringify(body), kind: null, sso_orgs: [], ...extra });
const repo = (full_name: string) => ({ full_name, private: false, default_branch: "main", pushed_at: null, description: null });
const INSTALLS = "/user/installations?per_page=100";
const reposOf = (id: number) => `/user/installations/${id}/repositories?per_page=100&page=1`;

beforeEach(() => { replies = {}; calls.length = 0; });

describe("GitHub's refusals", () => {
  it("keeps only github.com pages as sign-on links", () => {
    expect(isGithubPage("https://github.com/orgs/acme/sso")).toBe(true);
    expect(isGithubPage("https://github.com.evil.example/orgs/acme/sso")).toBe(false);
    expect(isGithubPage("https://evil.example/?https://github.com/")).toBe(false);
    expect(isGithubPage("http://github.com/orgs/acme/sso")).toBe(false);
    expect(isGithubPage("https://x:y@github.com/")).toBe(false);
    expect(isGithubPage("not a url")).toBe(false);
  });

  it("tells being offline and being signed out apart from other failures", () => {
    expect(fromInvokeError("Could not reach GitHub (dns error)").kind).toBe("offline");
    expect(fromInvokeError("Signed out").kind).toBe("signed_out");
    expect(fromInvokeError(new Error("Not a GitHub request markdown-flow makes")).kind).toBe("other");
  });

  it("explains each kind in plain words", () => {
    expect(explain("sso", null)).toMatch(/single sign-on/);
    expect(explain("ip_blocked", null)).toMatch(/VPN/);
    expect(explain("forbidden", "Resource not accessible by integration")).toBe("GitHub refused: Resource not accessible by integration");
  });

  it("throws a GithubError carrying the kind and a safe sign-on link", async () => {
    replies["/repos/acme/docs"] = { status: 403, body: '{"message":"SAML"}', kind: "sso", sso_url: "https://github.com/orgs/acme/sso?x=1" };
    const err = await githubFetch("/repos/acme/docs").catch((e) => e);
    expect(err).toBeInstanceOf(GithubError);
    expect(err.kind).toBe("sso");
    expect(err.ssoUrl).toBe("https://github.com/orgs/acme/sso?x=1");

    replies["/repos/acme/docs"] = { status: 403, body: "{}", kind: "sso", sso_url: "https://evil.example/sso" };
    expect((await githubFetch("/repos/acme/docs").catch((e) => e)).ssoUrl).toBeNull();
  });

  it("treats an unknown kind from the back end as 'other'", async () => {
    replies["/repos/a/b"] = { status: 418, body: "{}", kind: "teapot" };
    expect((await githubFetch("/repos/a/b").catch((e) => e)).kind).toBe("other");
  });
});

describe("listing repositories across organisations", () => {
  it("lists what it can and names the organisations that need sign-on", async () => {
    replies[INSTALLS] = ok({ installations: [
      { id: 1, app_slug: "markdown-flow", account: { login: "alice", id: 10, type: "User" } },
      { id: 2, account: { login: "acme", id: 20, type: "Organization" } },
      { id: 3, account: { login: "uni", id: 30, type: "Organization" } },
      { id: 4, account: { login: "corp", id: 40, type: "Organization" } },
    ] }, { sso_orgs: ["20", "99"] });
    replies[reposOf(1)] = ok({ repositories: [repo("alice/notes")] });
    replies[reposOf(2)] = { status: 403, body: '{"message":"Resource protected by organization SAML enforcement."}', kind: "sso", sso_url: null };
    replies[reposOf(3)] = ok({ repositories: [repo("uni/handbook")] }, { sso_orgs: ["30"] });
    replies[reposOf(4)] = { status: 403, body: "{}", kind: "ip_blocked" };

    const a = await listAccess();
    expect(a.repos.map((r) => r.full_name)).toEqual(["alice/notes", "uni/handbook"]);
    expect(a.installations).toBe(4);
    expect(a.appSlug).toBe("markdown-flow");
    expect(a.problems).toEqual([
      expect.objectContaining({ login: "acme", kind: "sso", signOnUrl: "https://github.com/orgs/acme/sso" }),
      expect.objectContaining({ login: "uni", kind: "sso", signOnUrl: "https://github.com/orgs/uni/sso" }),
      expect.objectContaining({ login: "corp", kind: "ip_blocked", signOnUrl: null }),
      // 99 was left out of the list entirely, so only its number is known.
      expect.objectContaining({ login: null, kind: "sso", signOnUrl: null }),
    ]);
  });

  it("fails as a whole when offline, rather than blaming each organisation", async () => {
    replies[INSTALLS] = ok({ installations: [{ id: 1, account: { login: "alice", id: 10, type: "User" } }] });
    replies[reposOf(1)] = new Error("Could not reach GitHub (timed out)");
    await expect(listAccess()).rejects.toMatchObject({ kind: "offline" });
  });

  it("refuses an app name that is not a plain slug", async () => {
    replies[INSTALLS] = ok({ installations: [{ id: 1, app_slug: "../evil", account: { login: "alice", id: 10, type: "User" } }] });
    replies[reposOf(1)] = ok({ repositories: [] });
    expect((await listAccess()).appSlug).toBeNull();
  });
});

describe("the GitHub dialog", () => {
  let root: Root;
  let host: HTMLDivElement;
  const buttons = () => Array.from(host.querySelectorAll("button")).map((b) => b.textContent);
  const click = async (text: string) => {
    const b = Array.from(host.querySelectorAll("button")).find((x) => x.textContent === text);
    if (!b) throw new Error(`No button "${text}" in: ${buttons().join(" | ")}`);
    await act(async () => { b.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  };

  beforeEach(async () => {
    replies[INSTALLS] = ok({ installations: [{ id: 2, account: { login: "acme", id: 20, type: "Organization" } }] });
    replies[reposOf(2)] = { status: 403, body: "{}", kind: "sso", sso_url: "https://github.com/orgs/acme/sso?authorization_request=abc" };
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(createElement(GithubDialog, { onClose: () => {}, onOpen: () => {} })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  });
  afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); });

  it("shows an organisation that needs sign-on, with a way to sign on and try again", async () => {
    expect(host.textContent).toContain("Needs sign-on");
    expect(host.textContent).toContain("acme needs you to sign on");
    expect(buttons()).toContain("Sign on to acme");
    expect(buttons()).not.toContain("Sign in to GitHub again");

    const { invoke } = await import("@tauri-apps/api/core");
    await click("Sign on to acme");
    expect(invoke).toHaveBeenCalledWith("open_link", { url: "https://github.com/orgs/acme/sso?authorization_request=abc" });

    const before = calls.filter((c) => c === reposOf(2)).length;
    await click("Try again");
    expect(calls.filter((c) => c === reposOf(2)).length).toBe(before + 1);
    // Still refused after a try: the sign-in may predate the sign-on, so offer a fresh one.
    expect(buttons()).toContain("Sign in to GitHub again");
  });

  it("lists the organisation's repositories once sign-on has happened", async () => {
    replies[reposOf(2)] = ok({ repositories: [repo("acme/docs")] });
    await click("Try again");
    expect(host.textContent).not.toContain("Needs sign-on");
    expect(host.textContent).toContain("acme/docs"); // chosen in the repository picker
  });
});
