import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Tests run from the project folder.
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
const security = conf.app.security;

describe("the desktop app's security settings", () => {
  it("has a content security policy", () => {
    expect(security.csp).toBeTruthy();
    expect(typeof security.csp).toBe("object");
  });

  it("runs only its own scripts", () => {
    expect(security.csp["script-src"]).toBe("'self'");
    expect(security.csp["default-src"]).toBe("'self'");
    for (const v of Object.values(security.csp) as string[]) expect(v).not.toMatch(/unsafe-eval|\*|https?:(?!\/\/ipc\.localhost)/);
  });

  it("talks only to its own back end, and blocks plugins and forms", () => {
    expect(security.csp["connect-src"]).toBe("ipc: http://ipc.localhost");
    expect(security.csp["object-src"]).toBe("'none'");
    expect(security.csp["form-action"]).toBe("'none'");
    expect(security.csp["base-uri"]).toBe("'none'");
  });

  it("leaves the object prototype unfrozen, which the visual editor needs", () => {
    // Milkdown assigns its own toString to an object; with Object.prototype frozen that throws
    // and the visual editor never starts.
    expect(security.freezePrototype ?? false).toBe(false);
  });

  it("lets Tauri add hashes for scripts but not styles, which Mermaid writes inline", () => {
    expect(security.dangerousDisableAssetCspModification).toEqual(["style-src"]);
  });

  it("creates the main window in code, where navigation is locked down", () => {
    const main = conf.app.windows.find((w: { label: string }) => w.label === "main");
    expect(main.create).toBe(false);
    const lib = read("src-tauri/src/lib.rs");
    expect(lib).toContain(".on_navigation(allowed_navigation)");
    expect(lib).toContain("NewWindowResponse::Deny");
  });
});

describe("what the page may ask the back end to do", () => {
  const caps = JSON.parse(read("src-tauri/capabilities/default.json")) as { permissions: (string | { identifier: string })[] };
  const ids = caps.permissions.map((p) => (typeof p === "string" ? p : p.identifier));
  const lib = read("src-tauri/src/lib.rs");

  it("cannot write files itself: saving goes through save_document", () => {
    expect(ids.filter((p) => /^fs:.*(write|remove|rename|mkdir|create|copy|truncate)|^fs:default$|^fs:.*-all$/.test(p))).toEqual([]);
    expect(lib).toContain("files::save_document");
  });

  it("cannot open links itself: open_link asks the user first", () => {
    expect(ids.filter((p) => p.startsWith("opener:") || p.startsWith("shell:"))).toEqual([]);
    expect(lib).toContain("links::open_link");
  });

  it("has only the permissions it needs", () => {
    expect([...ids].sort()).toEqual([
      "core:default",
      // Opens the print dialog on macOS, for Export as PDF.
      "core:webview:allow-print",
      // Names the window after the file in front.
      "core:window:allow-set-title",
      "dialog:allow-ask",
      "dialog:allow-open",
      "dialog:allow-save",
      "fs:allow-read-dir",
      "process:allow-restart",
      "updater:default",
    ]);
  });

  it("reads files only through the app's own checked command", () => {
    expect(ids.filter((p) => p.startsWith("fs:"))).toEqual(["fs:allow-read-dir"]);
    expect(lib).toContain("files::read_document");
    expect(lib).toContain("images::read_image");
    const fs = read("src/workspace/fs.ts");
    expect(fs).not.toMatch(/readTextFile|readFile\(/);
    expect(fs).toContain('call<string>("read_document"');
  });

  it("remembers folder access itself, not through the persisted-scope plugin", () => {
    expect(lib).not.toContain("persisted_scope");
    expect(read("src-tauri/Cargo.toml")).not.toContain("persisted-scope");
    expect(lib).toContain("access::restore");
    expect(lib).toContain("access::forget_access");
  });

  it("keeps recovery copies in files, not in the page's storage", () => {
    const ws = read("src/workspace/useWorkspace.ts");
    expect(ws).toContain("drafts.save(");
    expect(ws).not.toMatch(/draft: isDirty/);
    expect(lib).toContain("drafts::expire_old");
  });

  it("checks spelling with dictionaries inside the app, never over the network", () => {
    const spelling = read("src-tauri/src/spelling.rs");
    expect(spelling).toContain('include_str!("../dictionaries/en-GB.dic")');
    expect(spelling).not.toMatch(/reqwest|https?:/);
    for (const c of ["check", "suggest", "words", "add_word", "remove_word"]) expect(lib).toContain(`spelling::spell_${c},`);
  });

  it("checks every GitHub request against the list of the ones the app makes", () => {
    const gh = read("src-tauri/src/github/mod.rs");
    expect(gh).toMatch(/if !allowed_api_path\(path\)/);
    expect(gh).toContain(".https_only(true)");
    expect(gh).toMatch(/\.timeout\(/);
  });
});

describe("what the page may ask of GitHub", () => {
  const lib = read("src-tauri/src/lib.rs");
  const write = read("src-tauri/src/github/write.rs");

  it("has named commands only, and no general request door", () => {
    const registered = [...lib.matchAll(/github::(?:write::)?(github_\w+)/g)].map((m) => m[1]).sort();
    expect(registered).toEqual([
      "github_api_get",
      "github_bring_in_latest",
      "github_device_poll",
      "github_device_start",
      "github_find_pull",
      "github_open_pull",
      "github_proposal_status",
      "github_repo_access",
      "github_save_proposal",
      "github_send_for_review",
      "github_sign_out",
      "github_start_proposal",
      "github_status",
    ]);
  });

  it("checks the branch is the user's own before every write to one", () => {
    for (const cmd of ["github_save_proposal", "github_open_pull", "github_bring_in_latest"]) {
      const body = write.slice(write.indexOf(`pub async fn ${cmd}`));
      const end = body.indexOf("\n}\n");
      expect(body.slice(0, end), cmd).toMatch(/own\(&branch, &login\(\)\.await\?\)\?/);
    }
  });

  it("asks the user, in a native dialog, before starting a proposal or sending it for review", () => {
    for (const cmd of ["github_start_proposal", "github_send_for_review"]) {
      const body = write.slice(write.indexOf(`pub async fn ${cmd}`));
      expect(body.slice(0, body.indexOf("\n}\n")), cmd).toContain("confirm(&app,");
    }
  });

  it("sends only GraphQL written in the app", () => {
    expect([...write.matchAll(/graphql\(([A-Z_]+),/g)].map((m) => m[1]).sort()).toEqual(["CREATE_COMMIT", "READY_FOR_REVIEW"]);
  });
});
