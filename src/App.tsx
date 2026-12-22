import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "./theme/useTheme";
import { useWorkspace } from "./workspace/useWorkspace";
import { useFileIndex } from "./workspace/useFileIndex";
import { extractHeadings } from "./workspace/outline";
import SourceEditor from "./editor/SourceEditor";
import VisualEditor from "./editor/VisualEditor";
import { useScrollSync } from "./editor/scrollSync";
import Explorer from "./components/Explorer";
import Outline from "./components/Outline";
import NotesPanel from "./components/NotesPanel";
import Properties from "./properties/Properties";
import Backlinks from "./links/Backlinks";
import { useUpdater } from "./updates/useUpdater";
import { buildNoteIndex, resolveLink } from "./links/wikiLinks";
import { splitFrontMatter } from "./properties/frontMatter";
import SearchPanel from "./components/SearchPanel";
import Palette from "./components/Palette";
import SettingsMenu from "./components/SettingsMenu";
import { githubRoot, isRemotePath, schemeOf } from "./workspace/backends";
import { forgetRepo } from "./github/backend";
import { useRepos } from "./github/useRepos";
import { useGithubStatus } from "./github/useGithubStatus";
import { decodeRef, parseGithubPath } from "./workspace/backends";
import GithubIcon from "./components/GithubIcon";
import WherePill, { LockIcon, PencilIcon } from "./github/WherePill";
import { isProposalRef, pillLabel, whereLabel, windowTitle } from "./github/where";
import { bringIn, listedPath } from "./github/proposals";
import { useProposalView } from "./github/useProposalView";
import { openExternal, setWindowTitle } from "./workspace/fs";
import ConfirmHost from "./components/ConfirmHost";
import { openSpellingMenu, spellingOn } from "./spelling/spelling";
import GithubDialog from "./components/GithubDialog";
import SendForReview from "./components/SendForReview";
import ChangesDialog from "./components/ChangesDialog";
import SettingsDialog, { SettingsSection } from "./components/SettingsDialog";
import AboutPanel from "./components/AboutPanel";
import FocusMode from "./focus/FocusMode";
import { countWords } from "./focus/helpers";
import ParticleField from "./fx/ParticleField";
import SumiField from "./fx/SumiField";
import BlasterField from "./fx/BlasterField";
import { usePlay, type PlayKeys } from "./fx/usePlay";
import { FX_MODES, useFx } from "./fx/useFx";
import { DIAGRAM_LAYOUTS, useDiagramLayout } from "./editor/diagramLayout";
import { ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN, useTextZoom, wheelStepper, zoomKey } from "./editor/textZoom";
import { Command } from "./commands/registry";
import { formatKeys, isMac, matches } from "./commands/keys";
import FindBar from "./find/FindBar";
import { findTarget, type FindTarget } from "./find/find";
import { keyContext, pendingDiagramText, shortcutAllowed } from "./commands/keyContext";
import { exportHtml, exportPdf } from "./export/exportDoc";

type ViewMode = "visual" | "split" | "source";
type SideView = "files" | "search";

// In the order the panes sit on screen: source on the left, visual on the right.
const VIEWS: { id: ViewMode; label: string; keys: string }[] = [
  { id: "source", label: "Source", keys: "Mod+1" },
  { id: "split", label: "Split", keys: "Mod+2" },
  { id: "visual", label: "Visual", keys: "Mod+3" },
];

export default function App() {
  const { mode, setMode } = useTheme();
  const fx = useFx();
  const diagrams = useDiagramLayout();
  const { zoom, setZoom, zoomBy } = useTextZoom();
  const ws = useWorkspace();
  const { active, docs } = ws;
  const remoteActive = !!active.path && isRemotePath(active.path);
  const index = useFileIndex(ws.folder);
  const [view, setView] = useState<ViewMode>("split");
  const [sidebar, setSidebar] = useState(true);
  const [sideView, setSideView] = useState<SideView>("files");
  const [filesOpen, setFilesOpen] = useState(true);
  const [outline, setOutline] = useState(true);
  // Off until asked for: plenty of notes have no front matter. The choice is remembered.
  const [backOpen, setBackOpen] = useState(() => { try { return localStorage.getItem("mf-backlinks") === "on"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("mf-backlinks", backOpen ? "on" : "off"); } catch { /* ignore */ } }, [backOpen]);
  const [propsOpen, setPropsOpen] = useState(() => { try { return localStorage.getItem("mf-properties") === "on"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("mf-properties", propsOpen ? "on" : "off"); } catch { /* ignore */ } }, [propsOpen]);
  const [notesOpen, setNotesOpen] = useState(() => { try { return localStorage.getItem("mf-notes") === "on"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("mf-notes", notesOpen ? "on" : "off"); } catch { /* ignore */ } }, [notesOpen]);
  const [about, setAbout] = useState(false);
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  const [github, setGithub] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  // Branches whose "closed" or "published" strip was dismissed, this session.
  const [stripDismissed, setStripDismissed] = useState<string[]>([]);
  const [focus, setFocus] = useState(false);
  const [palette, setPalette] = useState<string | null>(null); // initial prefix when open
  const repos = useRepos(palette !== null);
  const gh = useGithubStatus();
  const ghRefresh = gh.refresh;
  useEffect(() => { if (!github) void ghRefresh(); }, [github, ghRefresh]);
  const [searchFocus, setSearchFocus] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef(0);
  const sync = useScrollSync();

  // Where the proposal of the file in front stands (for the pill), asked again after each save.
  const proposal = useProposalView(active.path, active.savedText);

  /** "Bring in latest": the main version's newer changes join the proposal, as a merge GitHub makes. */
  const bringInLatest = async () => {
    const v = proposal.view;
    if (!v) return;
    const inProposal = (path: string | null) => {
      const p = path ? parseGithubPath(path) : null;
      return !!p && p.owner === v.owner && p.repo === v.repo && decodeRef(p.ref) === v.branch;
    };
    if (ws.docs.some((d) => inProposal(d.path) && ws.isDirty(d))) { say("Save your changes first, then bring in the latest."); return; }
    try {
      const r = await bringIn(v.owner, v.repo);
      if (r.outcome === "conflict") {
        say("Your proposal and the main version changed the same lines, so nothing was brought in. Open the pull request on GitHub to bring them together.");
      } else {
        say(r.outcome === "merged" ? "Brought in the latest from the main version." : "Your proposal already has the latest.");
        await ws.recheck(); // open tabs show the merged files
      }
    } catch (e) {
      say(`Couldn't bring in the latest: ${e instanceof Error ? e.message : String(e)}`);
    }
    proposal.refresh();
  };

  const say = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 6000);
  }, []);

  const updater = useUpdater(say);

  const showSearch = useCallback(() => {
    setSideView("search");
    setSidebar(true);
    setSearchFocus((n) => n + 1);
  }, []);
  const showFiles = useCallback(() => {
    setSideView("files");
    setFilesOpen(true);
    setSidebar(true);
  }, []);

  /** Open a file and put the cursor on a line (from a search result). */
  const openAt = useCallback(async (path: string, line: number) => {
    await ws.openPath(path);
    window.setTimeout(() => sync.reveal({ line, index: -1 }), 220);
  }, [ws, sync]);

  const headings = useMemo(() => extractHeadings(active.text), [active.text]);

  const [find, setFind] = useState<{ target: FindTarget; replacing: boolean; nonce: number } | null>(null);
  const openFind = (replacing: boolean) => {
    const target = findTarget();
    if (target) setFind((f) => ({ target, replacing, nonce: (f?.nonce ?? 0) + 1 }));
  };

  const pv = proposal.view && active.path && parseGithubPath(active.path) && decodeRef(parseGithubPath(active.path)!.ref) === proposal.view.branch ? proposal.view : null;
  // The main version of the file in front, for a proposal that is published or closed.
  const mainOfFinished = (() => {
    const here = active.path ? parseGithubPath(active.path) : null;
    if (!pv || !here?.path || !pv.base || (pv.state !== "published" && pv.state !== "closed")) return null;
    return githubRoot(here.owner, here.repo, pv.base) + "/" + here.path;
  })();

  const commands: Command[] = [
    { id: "file.new", title: "New document", group: "File", keys: "Mod+T", alsoKeys: "Mod+N", run: () => ws.newDoc() },
    { id: "file.open", title: "Open file…", group: "File", keys: "Mod+O", run: () => ws.open() },
    { id: "file.openGithub", title: "Open GitHub repo…", group: "File", run: () => setGithub(true) },
    { id: "file.openFolder", title: "Open folder…", group: "File", keys: "Mod+Shift+O", run: () => ws.openFolder() },
    { id: "file.save", title: "Save", group: "File", keys: "Mod+S", run: () => void ws.save(ws.activeId) },
    { id: "file.saveAs", title: "Save as…", group: "File", keys: "Mod+Shift+S", run: () => void ws.saveAs(ws.activeId) },
    { id: "file.close", title: "Close tab", group: "File", keys: "Mod+W", run: () => ws.closeDoc(ws.activeId) },
    { id: "edit.find", title: "Find in document", group: "Edit", keys: "Mod+F", run: () => openFind(false) },
    // Cmd+H hides the app on macOS, so replace is Cmd+Option+F there.
    { id: "edit.replace", title: "Find and replace", group: "Edit", keys: isMac() ? "Mod+Alt+F" : "Mod+H", run: () => openFind(true) },
    { id: "edit.note", title: "Add note", group: "Edit", keys: "Mod+Alt+M", run: () => findTarget()?.addNote() },
    {
      id: "edit.spelling", title: "Correct spelling at the cursor", group: "Edit", keys: "Mod+.",
      run: () => {
        if (!spellingOn()) say("The app's spelling checker is off. Choose a language in Settings → Editor.");
        else openSpellingMenu(findTarget()?.host(), () => say("No spelling mistake at the cursor."));
      },
    },
    {
      id: "export.pdf", title: "Export as PDF", group: "Export", keys: "Mod+Shift+E",
      run: async () => { await exportPdf(active); say(isMac() ? "Choose PDF, then “Save as PDF”, in the print dialog." : "Choose “Save as PDF” in the print dialog."); },
    },
    {
      id: "export.html", title: "Export as HTML", group: "Export",
      run: async () => { const p = await exportHtml(active); if (p) say(`Exported ${p}`); },
    },
    ...VIEWS.map((v): Command => ({ id: `view.${v.id}`, title: `View: ${v.label}`, group: "View", keys: v.keys, run: () => setView(v.id) })),
    { id: "view.focus", title: "View: Focus mode", group: "View", keys: "Mod+Shift+Enter", run: () => setFocus((f) => !f) },
    { id: "view.sidebar", title: "Toggle sidebar", group: "View", keys: "Mod+\\", run: () => setSidebar((s) => !s) },
    { id: "view.properties", title: "Toggle properties", group: "View", run: () => { setPropsOpen((o) => !o); setSidebar(true); } },
    { id: "view.backlinks", title: "Toggle backlinks", group: "View", run: () => { setBackOpen((o) => !o); setSidebar(true); } },
    { id: "view.notes", title: "Toggle notes list", group: "View", run: () => { setNotesOpen((o) => !o); setSidebar(true); } },
    { id: "view.outline", title: "Toggle outline", group: "View", run: () => { setOutline((o) => !o); setSidebar(true); } },
    // The editors' text only; the interface stays the same size. See textZoom.ts.
    { id: "view.zoomIn", title: "Zoom in", group: "View", keys: "Mod+=", match: (e) => zoomKey(e) === "in", run: () => zoomBy(1) },
    { id: "view.zoomOut", title: "Zoom out", group: "View", keys: "Mod+-", match: (e) => zoomKey(e) === "out", run: () => zoomBy(-1) },
    { id: "view.zoomReset", title: "Reset zoom", group: "View", keys: "Mod+0", match: (e) => zoomKey(e) === "reset", run: () => setZoom(ZOOM_DEFAULT) },
    { id: "nav.quickOpen", title: "Go to file…", group: "Navigate", keys: "Mod+P", run: () => setPalette("") },
    { id: "nav.heading", title: "Go to heading…", group: "Navigate", run: () => setPalette("#") },
    { id: "nav.search", title: "Search in folder", group: "Navigate", keys: "Mod+Shift+F", run: showSearch },
    { id: "nav.files", title: "Show files", group: "Navigate", run: showFiles },
    { id: "nav.next", title: "Next tab", group: "Navigate", keys: "Ctrl+Tab", run: () => ws.cycle(1) },
    { id: "nav.prev", title: "Previous tab", group: "Navigate", keys: "Ctrl+Shift+Tab", run: () => ws.cycle(-1) },
    { id: "ui.commands", title: "Show all commands", group: "Navigate", keys: "Mod+Shift+P", run: () => setPalette(">") },
    { id: "theme.light", title: "Theme: Light", group: "Appearance", run: () => setMode("light") },
    { id: "theme.dark", title: "Theme: Dark", group: "Appearance", run: () => setMode("dark") },
    { id: "theme.system", title: "Theme: System", group: "Appearance", run: () => setMode("system") },
    ...DIAGRAM_LAYOUTS.map((l): Command => ({ id: `diagram.${l.id}`, title: `Diagrams: Layout ${l.label}`, group: "Appearance", run: () => diagrams.setLayout(l.id) })),
    ...FX_MODES.map((m): Command => ({ id: `bg.${m.id}`, title: `Background: ${m.label}`, group: "Appearance", run: () => fx.setMode(m.id) })),
    { id: "settings.open", title: "Settings…", group: "Help", keys: "Mod+,", run: () => setSettings((s) => s ?? "editor") },
    { id: "help.keys", title: "Keyboard shortcuts", group: "Help", run: () => setSettings("shortcuts") },
    { id: "help.update", title: "Check for updates", group: "Help", run: () => void updater.check(true) },
    { id: "help.autoUpdate", title: `Updates: automatic check is ${updater.auto ? "on" : "off"} (toggle)`, group: "Help", run: () => { updater.setAuto(!updater.auto); say(`Automatic update checks turned ${updater.auto ? "off" : "on"}.`); } },
    { id: "help.about", title: "About markdown-flow", group: "Help", run: () => setAbout(true) },
    // The proposal of the file in front, when there is one.
    { id: "github.review", title: "Send for review…", group: "GitHub", enabled: pv?.state === "draft" && !!pv.number, run: () => setReviewing(true) },
    { id: "github.changes", title: "Show proposal changes", group: "GitHub", enabled: !!pv && ["draft", "in_review", "main_changed"].includes(pv.state), run: () => setShowChanges(true) },
    { id: "github.bringIn", title: "Bring in latest from the main version", group: "GitHub", enabled: pv?.state === "main_changed", run: () => void bringInLatest() },
    { id: "github.openPull", title: `Open pull request${pv?.number ? ` #${pv.number}` : ""} on GitHub`, group: "GitHub", enabled: !!pv?.url, run: () => { if (pv?.url) void openExternal(pv.url).catch(() => say("Could not open the browser.")); } },
    { id: "github.switchMain", title: "Switch to the main version", group: "GitHub", enabled: !!mainOfFinished, run: () => { if (mainOfFinished) void ws.switchVersion(ws.activeId, mainOfFinished); } },
  ];

  // One keyboard handler for every shortcut, driven by the same list the palette shows.
  const commandsRef = useRef(commands);
  commandsRef.current = commands;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      for (const c of commandsRef.current) {
        if (c.keys && c.enabled !== false && (c.match ? c.match(e) : matches(e, c.keys) || (c.alsoKeys && matches(e, c.alsoKeys)))) {
          e.preventDefault(); // even when ignored, so the web view's own action does not run
          if (!shortcutAllowed(c.id, keyContext(e.target))) return;
          const box = pendingDiagramText(e.target);
          if (box && (c.id === "file.save" || c.id === "file.saveAs")) {
            // Apply the half-typed diagram text, give the editor a moment to pass it on, then save.
            box.blur();
            window.setTimeout(() => void commandsRef.current.find((x) => x.id === c.id)?.run(), 450);
            return;
          }
          void c.run();
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Ctrl and the mouse wheel, or a touchpad pinch, over the document zooms its text. The web
  // view must never zoom the page itself, so the wheel is held back everywhere else too.
  useEffect(() => {
    const step = wheelStepper();
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const t = e.target instanceof Element ? e.target : null;
      if (!t?.closest("[data-pane], .focus-shell") || t.closest(".scrim")) return;
      const dir = step(e.deltaY, e.deltaMode);
      if (dir) zoomBy(dir);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  // The level shows for a moment when it changes, and stays in the status bar until reset.
  const [zoomShown, setZoomShown] = useState(false);
  const zoomBefore = useRef(zoom);
  useEffect(() => {
    if (zoomBefore.current === zoom) return;
    zoomBefore.current = zoom;
    setZoomShown(true);
    const t = window.setTimeout(() => setZoomShown(false), 1500);
    return () => window.clearTimeout(t);
  }, [zoom]);
  const zoomEdge = zoom === ZOOM_MAX ? " (largest)" : zoom === ZOOM_MIN ? " (smallest)" : "";

  // The bar belongs to the editor it opened on: another document or view closes it.
  useEffect(() => { setFind(null); }, [active.id, view, focus]);

  // A drag that starts in one editor may not select text in the other: mark which pane owns it.
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const pane = (e.target as Element | null)?.closest?.("[data-pane]")?.getAttribute("data-pane");
      if (pane) document.documentElement.dataset.selecting = pane;
    };
    const up = () => { delete document.documentElement.dataset.selecting; };
    window.addEventListener("mousedown", down, true);
    window.addEventListener("mouseup", up, true);
    window.addEventListener("blur", up);
    return () => {
      window.removeEventListener("mousedown", down, true);
      window.removeEventListener("mouseup", up, true);
      window.removeEventListener("blur", up);
    };
  }, []);

  // Focus mode restyles the whole window (paper colours, serif text) through this attribute.
  const playKeys = useRef<PlayKeys | null>(null);
  const play = usePlay(!focus, playKeys);
  useEffect(() => {
    if (focus) document.documentElement.dataset.focus = "on";
    else delete document.documentElement.dataset.focus;
    return () => { delete document.documentElement.dataset.focus; };
  }, [focus]);
  useEffect(() => {
    if (!focus) return;
    const onEsc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) setFocus(false); };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [focus]);

  // The window's own title, as seen in the taskbar and when switching windows.
  useEffect(() => { void setWindowTitle(windowTitle(active.name, active.path)); }, [active.name, active.path]);

  const dirty = ws.isDirty(active);
  // The visual editor shows the body only; the properties panel owns the front matter block.
  const fm = useMemo(() => splitFrontMatter(active.text), [active.text]);
  const fmRaw = useRef("");
  fmRaw.current = fm.raw;
  const setBody = useCallback((body: string) => ws.setText(active.id, fmRaw.current + body), [ws, active.id]);
  const words = countWords(fm.body);
  const showSource = view !== "visual";
  const showVisual = view !== "source";
  // Autosave writes local files only: a GitHub file waits for Save, which adds to a proposal.
  const status = dirty ? (ws.autosave && active.path && !isRemotePath(active.path) && !active.conflict ? "Saving…" : "Unsaved") : "Saved";
  const message = toast ?? ws.notice;
  // The folder's notes, plus open ones the file list has not picked up yet (e.g. just saved).
  const notes = useMemo(() => {
    const root = ws.folder?.replace(/[\\/]+$/, "");
    const have = new Set(index.files.map((f) => f.path));
    const extra = docs
      .filter((d) => d.path && root && d.path.startsWith(root) && !have.has(d.path))
      .map((d) => ({ name: d.name, path: d.path as string, isDir: false }));
    return extra.length ? [...index.files, ...extra] : index.files;
  }, [index.files, docs, ws.folder]);
  // A note saved into the folder changes the file list: pick it up now, not at the next window focus.
  const unseen = notes.length - index.files.length;
  useEffect(() => { if (unseen > 0) index.refresh(); }, [unseen]); // eslint-disable-line react-hooks/exhaustive-deps
  const noteIndex = useMemo(() => buildNoteIndex(notes, ws.folder), [notes, ws.folder]);
  // [[Wiki links]]: resolved against the open folder's notes.
  const links = useMemo(() => ({
    exists: (target: string) => resolveLink(target, active.path, noteIndex) !== null,
    open: (target: string) => {
      const hit = resolveLink(target, active.path, noteIndex);
      if (hit) void ws.openPath(hit.path);
      else say(ws.folder ? `No note called “${target}” in this folder.` : "Open a folder to follow links between notes.");
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [noteIndex, active.path, ws.folder]);
  const overrides = useMemo(() => new Map(docs.filter((d) => d.path).map((d) => [d.path as string, d.text])), [docs]);

  return (
    <>
    <ParticleField mode={play || fx.mode === "sumi" || fx.mode === "blaster" ? "off" : fx.mode} />
    <SumiField enabled={fx.mode === "sumi" && !play} />
    <BlasterField enabled={(play || fx.mode === "blaster") && !focus} game={play} keys={playKeys} />
    {focus && zoomShown && <div className="zoom-float" role="status">Zoom {zoom}%{zoomEdge}</div>}
    {find && <FindBar target={find.target} replacing={find.replacing} nonce={find.nonce} onClose={() => setFind(null)} />}
    {focus ? (
      <FocusMode text={fm.body} onExit={() => setFocus(false)}>
        <VisualEditor key={active.id} value={fm.body} onChange={setBody} registerApi={sync.registerVisual} links={links} docPath={active.path} />
      </FocusMode>
    ) : (
    <div className="shell">
      <header className="titlebar">
        <SettingsMenu theme={mode} onTheme={setMode} fx={fx.mode} onFx={fx.setMode} onGithub={() => setGithub(true)} onSettings={() => setSettings("editor")} onAbout={() => setAbout(true)} />
        <div className="tabs" role="tablist" aria-label="Open documents">
          {docs.map((d) => (
            <div key={d.id} className={"tab" + (d.id === ws.activeId ? " active" : "")} role="presentation">
              <button
                type="button"
                role="tab"
                aria-selected={d.id === ws.activeId}
                className="tab-main"
                onClick={() => ws.setActiveId(d.id)}
                title={d.path ?? d.name}
              >
                {d.path && schemeOf(d.path) === "github" && (isProposalRef(parseGithubPath(d.path)?.ref ?? "")
                  ? <span className="tab-remote" title="On GitHub, in your proposal"><GithubIcon size={14} /><PencilIcon size={14} /></span>
                  : <span className="tab-remote" title="On GitHub. Saving starts a proposal."><GithubIcon size={14} /><LockIcon size={14} /></span>)}
                <span className="ellipsis">{d.name}</span>
                {ws.isDirty(d) && <span className="dirty" aria-label="Unsaved changes" />}
              </button>
              <button type="button" className="tab-close" aria-label={`Close ${d.name}`} onClick={() => void ws.closeDoc(d.id)}>×</button>
            </div>
          ))}
          <button type="button" className="tab-new" aria-label="New document" title={`New (${formatKeys("Mod+T")})`} onClick={ws.newDoc}>+</button>
        </div>
      </header>

      <div className="toolbar">
        <button type="button" className="btn" onClick={() => void ws.open()}>Open</button>
        <button type="button" className="btn" onClick={() => void ws.openFolder()}>Open folder</button>
        {/* Only while browsing a GitHub repository: switch to another repository, branch or file there. */}
        {ws.folder && isRemotePath(ws.folder) && (
          <button type="button" className="btn" onClick={() => setGithub(true)}><GithubIcon size={14} /> Open Repo</button>
        )}
        <button type="button" className="btn primary" onClick={() => void ws.save(ws.activeId)}>Save</button>
        <button type="button" className="btn" onClick={() => setPalette("> Export")} title="Export as PDF or HTML">Export</button>
        {/* GitHub files are saved by committing, so autosave is off for them until commits are built. */}
        <label className={"autosave-toggle" + (remoteActive ? " disabled" : "")} title={remoteActive ? "Autosave is not available for GitHub files" : "Save changes automatically after a short pause"}>
          <button
            type="button"
            role="switch"
            aria-checked={ws.autosave && !remoteActive}
            aria-disabled={remoteActive}
            aria-label="Autosave"
            className="toggle"
            disabled={remoteActive}
            onClick={() => ws.setAutosave(!ws.autosave)}
          >
            <span className="toggle-knob" />
          </button>
          <span className="autosave-label">Autosave</span>
        </label>
        <WherePill
          path={active.path}
          view={proposal.view}
          onBringIn={() => void bringInLatest()}
          onSwitchTo={(p) => void ws.switchVersion(ws.activeId, p)}
          onSendForReview={() => setReviewing(true)}
          onShowChanges={() => setShowChanges(true)}
          onSaveCopy={() => void ws.saveAs(ws.activeId)}
          onOpenLink={(url) => void openExternal(url).catch(() => say("Could not open the browser."))}
          onCopied={(ok) => say(ok ? "GitHub link copied." : "Could not copy the link.")}
          onOtherRepo={() => setGithub(true)}
        />
        <div className="search-wrap">
          <button type="button" className="search-pill" onClick={() => setPalette("")} aria-label="Search or run a command" title="Search or run a command">
            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="M13 13l4 4" /></svg>
            <span className="ellipsis">Search or run a command</span>
            <kbd>{formatKeys("Mod+P")}</kbd>
          </button>
        </div>
        <button type="button" className="btn" onClick={() => setFocus(true)} title={`Focus mode (${formatKeys("Mod+Shift+Enter")})`}>Focus</button>
        <div className="seg" role="group" aria-label="View mode">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)} title={formatKeys(v.keys)}>
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {(updater.state.phase === "available" || updater.state.phase === "downloading" || updater.state.phase === "checking" || updater.state.phase === "error") && (
        <div className="banner" role="status">
          {updater.state.phase === "checking" && <span>Checking for updates…</span>}
          {updater.state.phase === "available" && (
            <>
              <span><strong>markdown-flow {updater.state.version}</strong> is available.</span>
              <span className="grow" />
              <button type="button" className="btn" onClick={updater.dismiss}>Later</button>
              <button type="button" className="btn primary" onClick={() => void updater.install()}>Update and restart</button>
            </>
          )}
          {updater.state.phase === "downloading" && <span>Downloading the update{updater.state.percent !== null ? ` · ${updater.state.percent}%` : "…"} The app restarts when it is done.</span>}
          {updater.state.phase === "error" && (
            <>
              <span>Could not update: {updater.state.message}</span>
              <span className="grow" />
              <button type="button" className="btn" onClick={updater.dismiss}>Dismiss</button>
            </>
          )}
        </div>
      )}

      {!active.conflict && ws.saveProblem?.id === active.id && (
        <div className="banner" role="alert">
          <span>Not saved to GitHub: {ws.saveProblem.message} Your changes are still here.</span>
          <span className="grow" />
          {ws.saveProblem.signOnUrl && <button type="button" className="btn" onClick={() => void openExternal(ws.saveProblem!.signOnUrl!).catch(() => say("Could not open the browser."))}>Sign on</button>}
          <button type="button" className="btn primary" onClick={() => void ws.save(active.id)}>Try again</button>
          <button type="button" className="btn" onClick={ws.dismissSaveProblem}>Dismiss</button>
        </div>
      )}
      {!active.conflict && ws.saveProblem?.id !== active.id && pv && mainOfFinished && !stripDismissed.includes(pv.branch) && (
        <div className="banner" role="status">
          <span>{pv.state === "closed"
            ? <>“{pv.title}” was closed without merging. Switch to the main version, or keep working: saving starts a new proposal.</>
            : <>“{pv.title}” was merged into the main version.</>}</span>
          <span className="grow" />
          <button type="button" className="btn primary" onClick={() => void ws.switchVersion(active.id, mainOfFinished)}>Switch to the main version</button>
          <button type="button" className="btn" onClick={() => setStripDismissed((d) => [...d, pv.branch])}>{pv.state === "closed" ? "Keep working on it" : "Dismiss"}</button>
        </div>
      )}
      {active.conflict && (
        <div className="banner" role="alert">
          <span>{active.conflict.github
            ? <>{active.conflict.github.why} Which version do you want? Both stay in the proposal's history.</>
            : <><strong>{active.name}</strong> changed on disk while you had unsaved edits.</>}</span>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => ws.resolveConflict(active.id, "reload")}>{active.conflict.github ? "Load theirs" : "Load disk version"}</button>
          <button type="button" className="btn primary" onClick={() => ws.resolveConflict(active.id, "keep")}>Keep mine</button>
        </div>
      )}

      <main className="panels">
        <div className="rail-col">
        <nav className="card rail" aria-label="Search">
          <button type="button" className={"rail-btn" + (sidebar && sideView === "search" ? " on" : "")} aria-label="Search" aria-pressed={sidebar && sideView === "search"} title={`Search (${formatKeys("Mod+Shift+F")})`}
            onClick={() => (sidebar && sideView === "search" ? setSideView("files") : showSearch())}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="M13 13l4 4" /></svg>
          </button>
        </nav>
        <nav className="card rail" aria-label="Panels">
          <button type="button" className={"rail-btn" + (sidebar && filesOpen && sideView === "files" ? " on" : "")} aria-label="Files" aria-pressed={sidebar && filesOpen && sideView === "files"} title="Files"
            onClick={() => (sidebar && sideView === "search" ? showFiles() : (setFilesOpen((o) => !o), setSidebar(true)))}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h6l4 4v11H5z" /><path d="M11 2.5v4h4" /></svg>
          </button>
          <button type="button" className={"rail-btn" + (outline ? " on" : "")} aria-label="Outline" aria-pressed={outline} title="Outline" onClick={() => { setOutline((o) => !o); setSidebar(true); }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h10M3 15h12" /></svg>
          </button>
          <button type="button" className={"rail-btn" + (notesOpen ? " on" : "")} aria-label="Notes" aria-pressed={notesOpen} title="Notes" onClick={() => { setNotesOpen((o) => !o); setSidebar(true); }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14v10H9l-4 3v-3H3z" /></svg>
          </button>
          <button type="button" className={"rail-btn" + (propsOpen ? " on" : "")} aria-label="Properties" aria-pressed={propsOpen} title="Properties (front matter)" onClick={() => { setPropsOpen((o) => !o); setSidebar(true); }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5.5h2M8 5.5h9M3 10h2M8 10h9M3 14.5h2M8 14.5h9" /></svg>
          </button>
          <button type="button" className={"rail-btn" + (backOpen ? " on" : "")} aria-label="Backlinks" aria-pressed={backOpen} title="Backlinks" onClick={() => { setBackOpen((o) => !o); setSidebar(true); }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5.5H6a3.5 3.5 0 000 7h2M12 5.5h2a3.5 3.5 0 010 7h-2M7 9h6" /></svg>
          </button>
        </nav>
        </div>

        {sidebar && (sideView === "search" || filesOpen || outline || propsOpen || backOpen || notesOpen) && (
          <aside className="card side">
            {sideView === "files" ? (!filesOpen ? null : (
              <Explorer
                folder={ws.folder}
                activePath={active.path && isRemotePath(active.path) ? listedPath(active.path) : active.path}
                onOpenFile={(p) => void ws.openPath(p)}
                onOpenFolder={() => void ws.openFolder()}
              />
            )) : (
              <SearchPanel folder={ws.folder} files={index.files} overrides={overrides} onOpen={(p, l) => void openAt(p, l)} focusToken={searchFocus} />
            )}
            {propsOpen && <Properties text={active.text} onChange={(t) => ws.setText(active.id, t)} />}
            {backOpen && <Backlinks folder={ws.folder} files={notes} idx={noteIndex} activePath={active.path} overrides={overrides} onOpen={(p, l) => void openAt(p, l)} />}
            {outline && <Outline text={active.text} onSelect={(h) => sync.reveal(h)} />}
            {notesOpen && <NotesPanel text={active.text} onSelect={(n) => sync.reveal({ line: n.line, index: -1, note: n })} />}
          </aside>
        )}

        {showSource && (
          <section className="card pane" data-pane="source" aria-label="Markdown source">
            <SourceEditor key={active.id} value={active.text} onChange={(t) => ws.setText(active.id, t)} registerApi={sync.registerSource} />
          </section>
        )}
        {showVisual && (
          <section className="card pane visual" data-pane="visual" aria-label="Visual editor">
            <VisualEditor key={active.id} value={fm.body} onChange={setBody} registerApi={sync.registerVisual} links={links} docPath={active.path} />
          </section>
        )}
      </main>

      <footer className="status">
        {gh.signedIn && (() => {
          // Only the file in front decides: a local or untitled tab shows the dull icon, even if the open folder is a repo.
          const here = active.path ? parseGithubPath(active.path) : null;
          const who = gh.login ? `Signed in as ${gh.login}` : "Signed in to GitHub";
          const label = here ? `${who} · viewing ${here.owner}/${here.repo} (${decodeRef(here.ref)})${active.path && parseGithubPath(active.path) ? ` · ${parseGithubPath(active.path)?.path}` : ""}` : `${who} · working on local files`;
          return (
            <button type="button" className={"gh-status" + (here ? " on" : "")} title={label} aria-label={label} onClick={() => setGithub(true)}>
              <GithubIcon size={14} />
              {here && <span>{whereLabel(here).repo} · {whereLabel(here).ref} · {pillLabel(here, proposal.view).state}</span>}
            </button>
          );
        })()}
        <span className={dirty ? "dot unsaved" : "dot"} aria-hidden="true" />
        <span>{status}</span>
        <span>{words} words</span>
        {ws.dirtyCount > 1 && <span>{ws.dirtyCount} documents unsaved</span>}
        {message && <span className="notice" role="status">{message}</span>}
        <span className="grow" />
        <span className="zoom-live" role="status">
          {(zoom !== ZOOM_DEFAULT || zoomShown) && (
            <button
              type="button"
              className={"zoom-pill" + (zoomShown ? " flash" : "")}
              onClick={() => setZoom(ZOOM_DEFAULT)}
              disabled={zoom === ZOOM_DEFAULT}
              title={zoom === ZOOM_DEFAULT ? "Text zoom" : `Text zoom. Click to reset (${formatKeys("Mod+0")})`}
            >
              Zoom {zoom}%{zoomEdge}
            </button>
          )}
        </span>
        <span>UTF-8</span>
        <span>Markdown</span>
      </footer>
    </div>
    )}
    {settings && (
      <SettingsDialog
        section={settings}
        onSection={setSettings}
        onClose={() => setSettings(null)}
        autosave={ws.autosave}
        onAutosave={ws.setAutosave}
        recovery={ws.recovery}
        onRecovery={ws.setRecovery}
        onClearRecovery={ws.clearRecovery}
        layout={diagrams.layout}
        onLayout={diagrams.setLayout}
        zoom={zoom}
        onZoom={setZoom}
        updater={updater}
        shortcuts={commands.filter((c) => c.keys).map((c) => ({ id: c.id, title: c.title, group: c.group, keys: c.keys as string, alsoKeys: c.alsoKeys }))}
      />
    )}
    <ConfirmHost />
    {github && <GithubDialog onClose={() => setGithub(false)} onOpen={ws.openRemoteFolder} />}
    {reviewing && pv && (
      <SendForReview view={pv} onClose={() => setReviewing(false)} onOpenLink={(url) => void openExternal(url).catch(() => say("Could not open the browser."))}
        onSent={() => { say(`Sent “${pv.title}” for review.`); proposal.refresh(); }} />
    )}
    {showChanges && pv && <ChangesDialog view={pv} onClose={() => setShowChanges(false)} onOpenLink={(url) => void openExternal(url).catch(() => say("Could not open the browser."))} />}
    {about && <AboutPanel updater={updater} onClose={() => setAbout(false)} />}
    {palette !== null && (
      <Palette
        key={palette} // so Ctrl+P and Ctrl+Shift+P switch modes while it is open
        initial={palette}
        commands={commands}
        docs={docs.map((d) => ({ id: d.id, name: d.name, path: d.path }))}
        files={index.files}
        repos={repos}
        folder={ws.folder}
        headings={headings}
        onClose={() => setPalette(null)}
        onOpenFile={(p) => void ws.openPath(p)}
        onOpenRepo={(r) => { const [owner, repo] = r.full_name.split("/"); const root = { owner, repo, ref: r.default_branch }; forgetRepo(root); ws.openRemoteFolder(githubRoot(owner, repo, root.ref)); }}
        onSelectDoc={ws.setActiveId}
        onHeading={(h) => sync.reveal(h)}
      />
    )}
    </>
  );
}
