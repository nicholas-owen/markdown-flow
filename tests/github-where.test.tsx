import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { folderName, githubWebUrl, whereLabel, windowTitle } from "../src/github/where";
import WherePill from "../src/github/WherePill";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("folder names", () => {
  it("shows a repository's branch with its slashes", () => {
    expect(folderName("github://acme/docs@mf%2Falice%2Ftrip-7f3a")).toBe("docs@mf/alice/trip-7f3a");
    expect(folderName("github://acme/docs@main")).toBe("docs@main");
    expect(folderName("github://acme/docs@mf%2Falice%2Ftrip-7f3a/guides")).toBe("guides");
    expect(folderName("C:\\notes\\trips")).toBe("trips");
    expect(folderName("/home/me/notes")).toBe("notes");
  });
});

describe("where a GitHub file lives", () => {
  it("links to the file's page on GitHub", () => {
    expect(githubWebUrl({ owner: "acme", repo: "docs", ref: "main", path: "guides/trip plan.md" }))
      .toBe("https://github.com/acme/docs/blob/main/guides/trip%20plan.md");
  });

  it("links to the repository at that branch when there is no file", () => {
    expect(githubWebUrl({ owner: "acme", repo: "docs", ref: "main", path: "" })).toBe("https://github.com/acme/docs/tree/main");
  });

  it("writes branch names with slashes the way GitHub does, encoded or not", () => {
    const url = "https://github.com/acme/docs/blob/mf/alice/trip-7f3a/plan.md";
    expect(githubWebUrl({ owner: "acme", repo: "docs", ref: "mf%2Falice%2Ftrip-7f3a", path: "plan.md" })).toBe(url);
    expect(githubWebUrl({ owner: "acme", repo: "docs", ref: "mf/alice/trip-7f3a", path: "plan.md" })).toBe(url);
  });

  it("keeps a branch name with a stray percent sign as it is", () => {
    expect(whereLabel({ owner: "a", repo: "b", ref: "50%-off", path: "" }).ref).toBe("50%-off");
  });

  it("names the window after the file, and its repository for GitHub files", () => {
    expect(windowTitle("plan.md", "github://acme/docs@main/plan.md")).toBe("plan.md — acme/docs (main) — markdown-flow");
    expect(windowTitle("plan.md", "C:\\notes\\plan.md")).toBe("plan.md — markdown-flow");
    expect(windowTitle("Untitled", null)).toBe("Untitled — markdown-flow");
  });
});

describe("the toolbar pill", () => {
  let root: Root | null = null;
  let host: HTMLDivElement;

  async function show(path: string | null, handlers: Partial<Parameters<typeof WherePill>[0]> = {}) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const props = { path, onSaveCopy: vi.fn(), onOpenLink: vi.fn(), onCopied: vi.fn(), onOtherRepo: vi.fn(), ...handlers };
    await act(async () => { root!.render(createElement(WherePill, props)); });
    return props;
  }
  const pill = () => host.querySelector<HTMLButtonElement>(".where-pill");
  const item = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>(".menu-item")).find((b) => b.textContent === text)!;

  afterEach(async () => {
    await act(async () => { root?.unmount(); });
    root = null;
    host.remove();
  });

  it("is not there for local or untitled files", async () => {
    await show("C:\\notes\\plan.md");
    expect(pill()).toBeNull();
    await act(async () => { root!.unmount(); });
    await show(null);
    expect(pill()).toBeNull();
  });

  it("says viewing and which repository, with the full place on hover", async () => {
    await show("github://acme/docs@main/guides/plan.md");
    expect(pill()!.textContent).toBe("Viewing · acme/docs");
    expect(pill()!.title).toBe("Viewing · acme/docs (main) · guides/plan.md");
  });

  it("shows a proposal's state, with that state's actions", async () => {
    const view = { branch: "mf/alice/trip-0001", base: "main", state: "main_changed" as const, title: "Update Trip", number: 44, url: "https://github.com/acme/docs/pull/44", behindBy: 2 };
    const p = await show("github://acme/docs@mf%2Falice%2Ftrip-0001/plan.md", { view, onBringIn: vi.fn(), onSwitchTo: vi.fn() });
    expect(pill()!.textContent).toBe("Main changed · Update Trip");
    expect(pill()!.dataset.tone).toBe("warn");
    await act(async () => { pill()!.click(); });
    expect(host.querySelector(".where-head")!.textContent).toContain("2 newer changes");
    expect(Array.from(host.querySelectorAll(".menu-item")).map((b) => b.textContent).slice(0, 2)).toEqual(["Bring in latest", "Open pull request #44"]);
    await act(async () => { item("Bring in latest").click(); });
    expect(p.onBringIn).toHaveBeenCalled();
    await act(async () => { root!.unmount(); });
    for (const state of ["published", "closed"] as const) {
      const q = await show("github://acme/docs@mf%2Falice%2Ftrip-0001/plan.md", { view: { ...view, state, behindBy: 0 }, onSwitchTo: vi.fn() });
      expect(pill()!.textContent).toBe(`${state === "published" ? "Published" : "Closed"} · #44`);
      await act(async () => { pill()!.click(); });
      expect(Array.from(host.querySelectorAll(".menu-item")).map((b) => b.textContent)[0]).toBe("Switch to the main version");
      await act(async () => { item("Switch to the main version").click(); });
      expect(q.onSwitchTo).toHaveBeenCalledWith("github://acme/docs@main/plan.md");
      if (state === "published") { await act(async () => { root!.unmount(); }); host.remove(); }
    }
  });

  it("offers Send for review and Changes for a draft", async () => {
    const view = { branch: "mf/alice/trip-0001", base: "main", state: "draft" as const, title: "Update Trip", number: 44, url: "https://github.com/acme/docs/pull/44", behindBy: 0 };
    const p = await show("github://acme/docs@mf%2Falice%2Ftrip-0001/plan.md", { view, onSendForReview: vi.fn(), onShowChanges: vi.fn() });
    await act(async () => { pill()!.click(); });
    expect(Array.from(host.querySelectorAll(".menu-item")).map((b) => b.textContent).slice(0, 3)).toEqual(["Send for review…", "Changes", "Open pull request #44"]);
    await act(async () => { item("Send for review…").click(); });
    expect(p.onSendForReview).toHaveBeenCalled();
  });

  it("opens a menu with the file's actions", async () => {
    const p = await show("github://acme/docs@main/plan.md");
    await act(async () => { pill()!.click(); });
    expect(pill()!.getAttribute("aria-expanded")).toBe("true");
    expect(Array.from(host.querySelectorAll(".menu-item")).map((b) => b.textContent))
      .toEqual(["Save a copy…", "Open on GitHub", "Copy GitHub link", "Open another repository…"]);
    await act(async () => { item("Open on GitHub").click(); });
    expect(p.onOpenLink).toHaveBeenCalledWith("https://github.com/acme/docs/blob/main/plan.md");
    expect(host.querySelector(".where-menu")).toBeNull();
  });

  it("copies the link and says so", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const p = await show("github://acme/docs@main/plan.md");
    await act(async () => { pill()!.click(); });
    await act(async () => { item("Copy GitHub link").click(); });
    expect(writeText).toHaveBeenCalledWith("https://github.com/acme/docs/blob/main/plan.md");
    expect(p.onCopied).toHaveBeenCalledWith(true);
  });

  it("closes with Escape and gives focus back to the pill", async () => {
    await show("github://acme/docs@main/plan.md");
    await act(async () => { pill()!.click(); });
    await act(async () => {
      host.querySelector(".menu-item")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(host.querySelector(".where-menu")).toBeNull();
    expect(document.activeElement).toBe(pill());
  });
});
