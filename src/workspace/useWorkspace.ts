import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WELCOME } from "./welcome";
import {
  baseName, confirmAsk, confirmDiscard, downloadWeb, isTauri, launchFiles, onLaunchFiles, pickFilePath, pickFileWeb,
  pickFolder, pickSavePath, readText, writeText, isSaveConflict, rememberAccess, drafts,
} from "./fs";
import { isRemotePath, parseGithubPath } from "./backends";
import { catchUp, preferProposal, saveToGithub } from "../github/proposals";
import { GithubError } from "../github/api";
import { decideExternal, nextUntitledName } from "./logic";

export interface Doc {
  id: string;
  path: string | null;
  name: string;
  text: string;
  /** Text as last read from, or written to, disk (or "" for a new untitled document). */
  savedText: string;
  /**
   * Set when the file changed on disk while there were unsaved edits here. For a GitHub file,
   * `github` says why, and where the other version is (on the proposal's branch).
   */
  conflict: { diskText: string; github?: { path: string; why: string } } | null;
}

const SESSION_KEY = "mf-session";
const AUTOSAVE_KEY = "mf-autosave";
const RECOVERY_KEY = "mf-recovery";
const AUTOSAVE_DELAY = 1000;

let counter = 0;
const newId = () => `d${Date.now().toString(36)}${counter++}`;

const untitled = (used: string[], text = ""): Doc => ({
  id: newId(), path: null, name: nextUntitledName(used), text, savedText: text, conflict: null,
});

/**
 * One tab of the saved session. Unsaved text is not kept here but in a draft file named by
 * `draftId` (src-tauri/src/drafts.rs). `draft` is the old inline text, read once when
 * upgrading from a version that kept it here.
 */
interface SessionTab { path: string | null; name: string; draftId?: string | null; draft?: string | null }
interface Session { folder: string | null; active: number; tabs: SessionTab[] }

const isDirty = (d: Doc) => d.text !== d.savedText;

/** All open documents, the open folder, autosave, external-change checks and session restore. */
export function useWorkspace() {
  const [docs, setDocs] = useState<Doc[]>(() => [untitled([], WELCOME)]);
  const [activeId, setActiveId] = useState<string>(() => "");
  const [folder, setFolderState] = useState<string | null>(null);
  const [autosave, setAutosaveState] = useState<boolean>(() => {
    try { return localStorage.getItem(AUTOSAVE_KEY) !== "off"; } catch { return true; }
  });
  const [restored, setRestored] = useState(false);
  // Keep crash-recovery copies of unsaved changes (on unless turned off in Settings → Privacy).
  const [recovery, setRecoveryState] = useState<boolean>(() => {
    try { return localStorage.getItem(RECOVERY_KEY) !== "off"; } catch { return true; }
  });
  // Short message for the status bar, e.g. when a file was quietly reloaded from disk.
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef(0);
  const flash = useCallback((msg: string) => {
    setNotice(msg);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 6000);
  }, []);

  // Why the last save to GitHub didn't happen, for the strip above the editor: GitHub's reason
  // in plain words, and where to sign on if single sign-on stopped it.
  const [saveProblem, setSaveProblem] = useState<{ id: string; message: string; signOnUrl: string | null } | null>(null);

  const docsRef = useRef(docs);
  docsRef.current = docs;
  const activeRef = useRef(activeId);
  activeRef.current = activeId;

  // First render: select the initial document.
  useEffect(() => { if (!activeId) setActiveId(docs[0].id); }, [activeId, docs]);

  const active = docs.find((d) => d.id === activeId) ?? docs[0];

  const patch = useCallback((id: string, fn: (d: Doc) => Doc) => {
    setDocs((all) => all.map((d) => (d.id === id ? fn(d) : d)));
  }, []);

  const setText = useCallback((id: string, text: string) => {
    patch(id, (d) => (d.text === text ? d : { ...d, text }));
  }, [patch]);

  /** Adds a document; replaces the pristine welcome page if that is all that is open. */
  const addDoc = useCallback((doc: Doc, replacePristine = true) => {
    setDocs((all) => {
      const pristine = replacePristine && all.length === 1 && all[0].path === null && all[0].text === WELCOME && !isDirty(all[0]);
      return pristine ? [doc] : [...all, doc];
    });
    setActiveId(doc.id);
  }, []);

  // checkExternal is defined further down; opening an already-open GitHub file runs it.
  const checkExternalRef = useRef<() => Promise<void>>(async () => {});

  const openPath = useCallback(async (asked: string) => {
    const path = isRemotePath(asked) ? preferProposal(asked) : asked; // your proposal's version, if it has one
    const existing = docsRef.current.find((d) => d.path === path);
    if (existing) {
      setActiveId(existing.id);
      if (isRemotePath(path)) void checkExternalRef.current(); // it may be out of date: GitHub doesn't say when it changes
      return;
    }
    const text = await readText(path);
    addDoc({ id: newId(), path, name: baseName(path), text, savedText: text, conflict: null });
    void rememberAccess(path);
  }, [addDoc]);

  const open = useCallback(async () => {
    if (isTauri()) {
      const p = await pickFilePath();
      if (p) await openPath(p);
    } else {
      const f = await pickFileWeb();
      if (f) addDoc({ id: newId(), path: null, name: f.name, text: f.text, savedText: f.text, conflict: null });
    }
  }, [openPath, addDoc]);

  const openFolder = useCallback(async () => {
    if (!isTauri()) return;
    const p = await pickFolder();
    if (p) { setFolderState(p); void rememberAccess(p); }
  }, []);

  /** Opens a folder that is not on disk, such as a GitHub repository ("github://owner/repo@main"). */
  const openRemoteFolder = useCallback((path: string) => setFolderState(path), []);

  const newDoc = useCallback(() => {
    addDoc(untitled(docsRef.current.map((d) => d.name)), false); // an explicit new tab never replaces the welcome page
  }, [addDoc]);

  /**
   * Looks at the file just before writing it. If something else has changed it since it was
   * read, shows the "changed on disk" banner instead of letting the save overwrite that work.
   */
  const changedOnDisk = useCallback(async (d: Doc) => {
    let disk: string;
    try { disk = await readText(d.path!); } catch { return false; } // gone or unreadable: let the write decide
    if (disk === d.savedText || disk === d.text) return false;
    patch(d.id, (cur) => ({ ...cur, conflict: { diskText: disk } }));
    return true;
  }, [patch]);

  const saveAs = useCallback(async (id: string) => {
    const d = docsRef.current.find((x) => x.id === id);
    if (!d) return false;
    if (!isTauri()) {
      downloadWeb(d.name, d.text);
      patch(id, (cur) => ({ ...cur, savedText: d.text }));
      return true;
    }
    const path = await pickSavePath(d.path && !isRemotePath(d.path) ? d.path : d.name);
    if (!path) return false;
    await writeText(path, d.text);
    patch(id, (cur) => ({ ...cur, path, name: baseName(path), savedText: d.text, conflict: null }));
    void rememberAccess(path);
    return true;
  }, [patch]);

  const save = useCallback(async (id: string) => {
    const d = docsRef.current.find((x) => x.id === id);
    if (!d) return false;
    if (isTauri() && d.path && isRemotePath(d.path)) {
      // A GitHub file is saved as part of a proposal, never over the main version. The edits
      // stay in the tab, and in the crash-recovery copy, until GitHub has the commit.
      const text = d.text;
      let out;
      try {
        out = await saveToGithub(d.path, text, d.name);
      } catch (e) {
        setSaveProblem({ id, message: e instanceof Error ? e.message : String(e), signOnUrl: e instanceof GithubError ? e.ssoUrl : null });
        return false;
      }
      switch (out.kind) {
        case "cancelled":
          return false;
        case "read_only": {
          const ok = await confirmAsk(`${out.reason}\n\nSave a copy on this computer instead?`, "Can't save to GitHub", "Save a copy");
          return ok ? saveAs(id) : false;
        }
        case "differs": {
          const github = { path: out.path, why: out.why };
          patch(id, (cur) => ({ ...cur, conflict: { diskText: out.theirs, github } }));
          flash(out.why);
          return false;
        }
        case "saved": {
          const path = out.path;
          patch(id, (cur) => ({ ...cur, path, savedText: text, conflict: null }));
          setSaveProblem((p) => (p?.id === id ? null : p));
          flash(out.note ?? `Saved to your proposal “${out.proposal.title}”.`);
          return true;
        }
      }
    }
    if (isTauri() && d.path) {
      if (await changedOnDisk(d)) {
        flash(`${d.name} was changed outside the app. Choose which version to keep.`);
        return false;
      }
      try {
        // The save command checks again, at the moment of writing, that nothing changed the file.
        await writeText(d.path, d.text, d.savedText);
      } catch (e) {
        if (isSaveConflict(e) && (await changedOnDisk(d))) {
          flash(`${d.name} was changed outside the app. Choose which version to keep.`);
          return false;
        }
        flash(e instanceof Error ? e.message : String(e)); // e.g. a read-only file, or one the app may not write
        return false;
      }
      patch(id, (cur) => ({ ...cur, savedText: d.text, conflict: null }));
      return true;
    }
    return saveAs(id);
  }, [patch, saveAs, flash, changedOnDisk]);

  /**
   * Moves a tab onto another version of its file, such as from a finished proposal's branch to
   * the main version. Unsaved edits are only dropped if the user agrees. If that version is
   * already open in another tab, that tab comes to the front and this one closes.
   */
  const switchVersion = useCallback(async (id: string, path: string) => {
    const d = docsRef.current.find((x) => x.id === id);
    if (!d) return false;
    if (isDirty(d) && !(await confirmAsk(
      `${d.name} has unsaved changes. Switch to the other version and discard them?\n\nTo keep them, choose Cancel, then Save: they go into a new proposal.`,
      "Unsaved changes", "Discard and switch",
    ))) return false;
    const other = docsRef.current.find((x) => x.path === path && x.id !== id);
    if (other) {
      setActiveId(other.id);
      setDocs((all) => all.filter((x) => x.id !== id));
      void checkExternalRef.current(); // it may be out of date
      return true;
    }
    if (isRemotePath(path)) await catchUp(path).catch(() => false); // read it as it is now
    let text: string;
    try { text = await readText(path); } catch (e) {
      flash(`Couldn't open the other version: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    patch(id, (cur) => ({ ...cur, path, name: baseName(path), text, savedText: text, conflict: null }));
    return true;
  }, [patch, flash]);

  const closeDoc = useCallback(async (id: string) => {
    const d = docsRef.current.find((x) => x.id === id);
    if (!d) return;
    if (isDirty(d)) {
      // A saved file is safe to close after saving; anything else needs a decision.
      if (autosave && d.path && !isRemotePath(d.path) && isTauri() && !d.conflict) {
        if (!(await save(id))) return; // not saved: keep the tab, with its edits
      }
      else if (!(await confirmDiscard(`Discard unsaved changes to ${d.name}?`))) return;
    }
    setDocs((all) => {
      const left = all.filter((x) => x.id !== id);
      if (left.length === 0) {
        const fresh = untitled([]);
        setActiveId(fresh.id);
        return [fresh];
      }
      if (activeRef.current === id) {
        const idx = all.findIndex((x) => x.id === id);
        setActiveId(left[Math.min(idx, left.length - 1)].id);
      }
      return left;
    });
  }, [autosave, save]);

  const cycle = useCallback((dir: 1 | -1) => {
    const all = docsRef.current;
    const i = all.findIndex((d) => d.id === activeRef.current);
    setActiveId(all[(i + dir + all.length) % all.length].id);
  }, []);

  const setAutosave = useCallback((on: boolean) => {
    setAutosaveState(on);
    try { localStorage.setItem(AUTOSAVE_KEY, on ? "on" : "off"); } catch { /* ignore */ }
  }, []);

  const resolveConflict = useCallback((id: string, choice: "reload" | "keep") => {
    patch(id, (d) => {
      if (!d.conflict) return d;
      const disk = d.conflict.diskText;
      // On GitHub, either choice carries on in the proposal: "Keep mine" saves over theirs there.
      if (d.conflict.github) d = { ...d, path: d.conflict.github.path };
      return choice === "reload"
        ? { ...d, text: disk, savedText: disk, conflict: null }
        : { ...d, savedText: disk, conflict: null }; // keep mine: now differs from disk, so it saves over it
    });
  }, [patch]);

  // Autosave: shortly after the last keystroke, write every changed file that has a path.
  useEffect(() => {
    if (!autosave || !isTauri()) return;
    const t = window.setTimeout(async () => {
      for (const d of docsRef.current) {
        if (!d.path || isRemotePath(d.path) || d.conflict || !isDirty(d)) continue; // GitHub files save by commit, never automatically
        const text = d.text;
        try {
          if (await changedOnDisk(d)) continue;
          await writeText(d.path, text, d.savedText);
          // If more was typed while writing, the doc stays dirty and saves again next round.
          patch(d.id, (cur) => ({ ...cur, savedText: text }));
        } catch (e) {
          // Changed on disk between the check and the write: show the conflict banner.
          if (isSaveConflict(e)) await changedOnDisk(d);
          /* otherwise leave dirty; will retry on the next change */
        }
      }
    }, AUTOSAVE_DELAY);
    return () => window.clearTimeout(t);
  }, [docs, autosave, patch, changedOnDisk]);

  // External changes: when the window regains focus, compare every open file with its disk copy.
  const checkExternal = useCallback(async () => {
    if (!isTauri()) return;
    // GitHub files are read from a copy of their branch: first see whether any open file's
    // branch (the main version or a proposal's) has moved on GitHub, once per branch.
    const branches = new Map<string, string>();
    for (const d of docsRef.current) {
      const p = d.path && isRemotePath(d.path) ? parseGithubPath(d.path) : null;
      if (p) branches.set(`${p.owner}/${p.repo}@${p.ref}`.toLowerCase(), d.path!);
    }
    await Promise.all([...branches.values()].map((path) => catchUp(path).catch(() => false))); // offline: check again next time
    for (const d of docsRef.current) {
      if (!d.path) continue;
      const onGithub = isRemotePath(d.path);
      let disk: string;
      try { disk = await readText(d.path); } catch { continue; }
      const cur = docsRef.current.find((x) => x.id === d.id);
      if (!cur) continue;
      const action = decideExternal(cur, disk);
      if (action === "reload") {
        patch(d.id, (x) => ({ ...x, text: disk, savedText: disk }));
        flash(onGithub ? `${d.name} was changed on GitHub and has been reloaded` : `${d.name} was changed outside the app and has been reloaded`);
      }
      else if (action === "conflict") {
        const github = onGithub ? { path: d.path, why: `${d.name} was changed on GitHub (on the website, another computer or by a co-author) while you had unsaved edits.` } : undefined;
        patch(d.id, (x) => ({ ...x, conflict: { diskText: disk, github } }));
      }
    }
  }, [patch, flash]);

  checkExternalRef.current = checkExternal;

  useEffect(() => {
    const onFocus = () => { void checkExternal(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [checkExternal]);

  // Restore last session (folder, tabs, unsaved drafts), then open files passed on launch.
  const restoring = useRef(false);
  useEffect(() => {
    if (restoring.current) return;
    restoring.current = true;
    (async () => {
      if (!isTauri()) { setRestored(true); return; }
      try {
        const raw = localStorage.getItem(SESSION_KEY);
        const s: Session | null = raw ? JSON.parse(raw) : null;
        if (s) {
          if (s.folder) { setFolderState(s.folder); void rememberAccess(s.folder); }
          const loaded: Doc[] = [];
          for (const t of s.tabs) {
            const draft = typeof t.draft === "string" ? t.draft
              : t.draftId ? await drafts.load(t.draftId).catch(() => null) : null;
            // The draft keeps its id, so its file is reused rather than copied.
            const id = t.draftId ?? newId();
            if (t.path) {
              try {
                const disk = await readText(t.path);
                loaded.push({ id, path: t.path, name: baseName(t.path), text: draft ?? disk, savedText: disk, conflict: null });
                void rememberAccess(t.path);
              } catch { /* file gone or no longer accessible: skip */ }
            } else if (draft !== null) {
              loaded.push({ id, path: null, name: t.name, text: draft, savedText: "", conflict: null });
            }
          }
          if (loaded.length) {
            setDocs(loaded);
            setActiveId(loaded[Math.min(Math.max(s.active, 0), loaded.length - 1)].id);
          }
        }
      } catch { /* corrupt session: start fresh */ }
      await new Promise((r) => setTimeout(r, 0)); // let restored tabs land in docsRef first
      try {
        for (const p of await launchFiles()) await openPath(p);
      } catch { /* no launch args */ }
      setRestored(true);
    })();
  }, [openPath]);

  // Notes double-clicked while the app is already running come here, not to a second window.
  useEffect(() => {
    if (!restored || !isTauri()) return;
    let stop: (() => void) | null = null;
    let gone = false;
    const take = async () => {
      try {
        for (const p of await launchFiles()) {
          try { await openPath(p); } catch { /* unreadable: skip it */ }
        }
      } catch { /* the app is closing */ }
    };
    void onLaunchFiles(() => void take()).then((un) => {
      if (gone) { un(); return; }
      stop = un;
      void take(); // any sent before this listener was ready
    });
    return () => { gone = true; stop?.(); };
  }, [restored, openPath]);

  // Persist the session shortly after any change. Unsaved text goes to draft files (crash
  // recovery), never into localStorage; drafts of tabs that were saved or closed are deleted.
  const written = useRef(new Map<string, string>()); // draft id → text last written
  const kept = useRef<string | null>(null); // the draft ids last passed to drafts.keep
  useEffect(() => {
    if (!restored || !isTauri()) return;
    const t = window.setTimeout(async () => {
      const withDraft = recovery ? docs.filter(isDirty) : [];
      for (const d of withDraft) {
        if (written.current.get(d.id) === d.text) continue;
        try {
          await drafts.save(d.id, d.text);
          written.current.set(d.id, d.text);
        } catch { /* too large, or the disk failed: no recovery copy this round */ }
      }
      const ids = withDraft.map((d) => d.id);
      if (ids.join() !== kept.current) {
        try { await drafts.keep(ids); kept.current = ids.join(); } catch { /* try again next time */ }
        for (const id of [...written.current.keys()]) if (!ids.includes(id)) written.current.delete(id);
      }
      const session: Session = {
        folder,
        active: Math.max(0, docs.findIndex((d) => d.id === activeId)),
        tabs: docs
          .filter((d) => d.path || (recovery && isDirty(d)))
          .map((d) => ({ path: d.path, name: d.name, draftId: recovery && isDirty(d) ? d.id : null })),
      };
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* not kept */ }
    }, 400);
    return () => window.clearTimeout(t);
  }, [docs, activeId, folder, restored, recovery]);

  /** Turns crash-recovery copies on or off. Off deletes the ones kept so far. */
  const setRecovery = useCallback((on: boolean) => {
    setRecoveryState(on);
    try { localStorage.setItem(RECOVERY_KEY, on ? "on" : "off"); } catch { /* ignore */ }
    if (!on && isTauri()) {
      written.current.clear();
      kept.current = "";
      void drafts.clear().catch(() => {});
    }
  }, []);

  /** Deletes every recovery copy now. Open unsaved tabs get a fresh one while recovery is on. */
  const clearRecovery = useCallback(async () => {
    written.current.clear();
    kept.current = null;
    await drafts.clear();
  }, []);

  const dirtyCount = useMemo(() => docs.filter(isDirty).length, [docs]);

  return {
    docs, active, activeId, folder, autosave, dirtyCount, notice, recovery,
    setActiveId, setText, open, openPath, openFolder, openRemoteFolder, newDoc, save, saveAs, closeDoc, cycle,
    setAutosave, setRecovery, clearRecovery, resolveConflict, isDirty,
    /** Compares every open file with its saved copy now, as when the window regains focus. */
    recheck: checkExternal,
    switchVersion,
    saveProblem,
    dismissSaveProblem: () => setSaveProblem(null),
  };
}
