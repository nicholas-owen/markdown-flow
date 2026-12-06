import { describe, expect, it } from "vitest";
import { filterRepos, sortRepos, RepoInfo } from "../src/github/repos";

const r = (full_name: string, pushed_at: string | null): RepoInfo => ({ full_name, private: false, default_branch: "main", pushed_at, description: null });
const all = [r("me/old", "2025-01-01T00:00:00Z"), r("me/new", "2026-12-01T00:00:00Z"), r("me/never", null), r("org/notes", "2026-06-01T00:00:00Z")];

describe("repository list", () => {
  it("puts the most recently pushed first", () => {
    expect(sortRepos(all).map((x) => x.full_name)).toEqual(["me/new", "org/notes", "me/old", "me/never"]);
  });
  it("filters by every word, ignoring case", () => {
    expect(filterRepos(all, "ME NEW").map((x) => x.full_name)).toEqual(["me/new"]);
    expect(filterRepos(all, "").length).toBe(4);
    expect(filterRepos(all, "zzz")).toEqual([]);
  });
});

import { orderBranches } from "../src/github/repos";
describe("branch list", () => {
  it("puts the default first and sorts the rest", () => {
    expect(orderBranches(["feature", "main", "dev"], "main")).toEqual(["main", "dev", "feature"]);
  });
});
