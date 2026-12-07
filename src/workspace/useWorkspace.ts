import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WELCOME } from "./welcome";
import {
  baseName, confirmAsk, confirmDiscard, downloadWeb, isTauri, launchFiles, pickFilePath, pickFileWeb,
  pickFolder, pickSavePath, readText, writeText,
} from "./fs";
import { isRemotePath } from "./backends";
import { decideExternal, nextUntitledName } from "./logic";

export interface Doc {
  id: string;
  path: string | null;
  name: string;
  text: string;
  /** Text as last read from, or written to, disk (or "" for a new untitled document). */
  savedText: string;
  /** Set when the file changed on disk while there were unsaved edits here. */
  conflict: { diskText: string } | null;
}

const SESSION_KEY = "mf-session";
const AUTOSAVE_KEY = "mf-autosave";
const AUTOSAVE_DELAY = 1000;

let counter = 0;
const newId = () => `d${Date.now().toString(36)}${counter++}`;

const untitled = (used: string[], text = ""): Doc => ({
  id: newId(), path: null, name: nextUntitledName(used), text, savedText: text, conflict: null,
});

interface SessionTab { path: string | null; name: string; draft: string | null }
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
  // Short message for the status bar, e.g. when a file was quietly reloaded from disk.
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef(0);
  const flash = useCallback((msg: string) => {
    setNotice(msg);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 6000);
  }, []);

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

  const openPath = useCallback(async (path: string) => {
    const existing = docsRef.current.find((d) => d.path === path);
    if (existing) { setActiveId(existing.id); return; }
    const text = await readText(path);
    addDoc({ id: newId(), path, name: baseName(path), text, savedText: text, conflict: null });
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
    if (p) setFolderState(p);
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
    return true;
  }, [patch]);

  const save = useCallback(async (id: string) => {
    const d = docsRef.current.find((x) => x.id === id);
    if (!d) return false;
    if (isTauri() && d.path && isRemotePath(d.path)) {
      // GitHub files cannot be saved back yet: offer a copy on this computer instead.
      const ok = await confirmAsk(
        `${d.name} is on GitHub, and this version of markdown-flow can't save changes back to it yet.

Save a copy on this computer instead?`,
        "Can't save to GitHub",
        "Save a copy",
      );
      return ok ? saveAs(id) : false;
    }
    if (isTauri() && d.path) {
      if (await changedOnDisk(d)) {
        flash(`${d.name} was changed outside the app. Choose which version to keep.`);
        return false;
      }
      try {
        await writeText(d.path, d.text);
      } catch (e) {
        flash(e instanceof Error ? e.message : String(e)); // e.g. a read-only GitHub file
        return false;
      }
      patch(id, (cur) => ({ ...cur, savedText: d.text, conflict: null }));
      return true;
    }
    return saveAs(id);
  }, [patch, saveAs, flash, changedOnDisk]);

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
          await writeText(d.path, text);
          // If more was typed while writing, the doc stays dirty and saves again next round.
          patch(d.id, (cur) => ({ ...cur, savedText: text }));
        } catch { /* leave dirty; will retry on the next change */ }
      }
    }, AUTOSAVE_DELAY);
    return () => window.clearTimeout(t);
  }, [docs, autosave, patch, changedOnDisk]);

  // External changes: when the window regains focus, compare every open file with its disk copy.
  const checkExternal = useCallback(async () => {
    if (!isTauri()) return;
    for (const d of docsRef.current) {
      if (!d.path) continue;
      let disk: string;
      try { disk = await readText(d.path); } catch { continue; }
      const cur = docsRef.current.find((x) => x.id === d.id);
      if (!cur) continue;
      const action = decideExternal(cur, disk);
      if (action === "reload") {
        patch(d.id, (x) => ({ ...x, text: disk, savedText: disk }));
        flash(`${d.name} was changed outside the app and has been reloaded`);
      }
      else if (action === "conflict") patch(d.id, (x) => ({ ...x, conflict: { diskText: disk } }));
    }
  }, [patch, flash]);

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
          if (s.folder) setFolderState(s.folder);
          const loaded: Doc[] = [];
          for (const t of s.tabs) {
            if (t.path) {
              try {
                const disk = await readText(t.path);
                const text = t.draft ?? disk;
                loaded.push({ id: newId(), path: t.path, name: baseName(t.path), text, savedText: disk, conflict: null });
              } catch { /* file gone or no longer accessible: skip */ }
            } else if (t.draft !== null) {
              loaded.push({ id: newId(), path: null, name: t.name, text: t.draft, savedText: "", conflict: null });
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

  // Persist the session (and unsaved text, as crash recovery) shortly after any change.
  useEffect(() => {
    if (!restored || !isTauri()) return;
    const t = window.setTimeout(() => {
      const session: Session = {
        folder,
        active: Math.max(0, docs.findIndex((d) => d.id === activeId)),
        tabs: docs
          .filter((d) => d.path || isDirty(d))
          .map((d) => ({ path: d.path, name: d.name, draft: isDirty(d) || !d.path ? d.text : null })),
      };
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* quota */ }
    }, 400);
    return () => window.clearTimeout(t);
  }, [docs, activeId, folder, restored]);

  const dirtyCount = useMemo(() => docs.filter(isDirty).length, [docs]);

  return {
    docs, active, activeId, folder, autosave, dirtyCount, notice,
    setActiveId, setText, open, openPath, openFolder, openRemoteFolder, newDoc, save, saveAs, closeDoc, cycle,
    setAutosave, resolveConflict, isDirty,
  };
}
