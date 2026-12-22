import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { APP } from "../about/info";
import { DIAGRAM_LAYOUTS, DiagramLayout } from "../editor/diagramLayout";
import { formatKeys } from "../commands/keys";
import { ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN, stepZoom } from "../editor/textZoom";
import { editorShortcuts, type ShortcutRow } from "../commands/editorShortcuts";
import { forgetAccess, isTauri, rememberedAccess, type RememberedAccess } from "../workspace/fs";
import { exportsEmbedAllWebImages, setExportsEmbedAllWebImages } from "../export/exportDoc";
import type { useUpdater } from "../updates/useUpdater";
import { SPELLING_CHOICES, useSpelling } from "../spelling/spelling";

export type SettingsSection = "editor" | "diagrams" | "privacy" | "updates" | "shortcuts";

const SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: "editor", label: "Editor" },
  { id: "diagrams", label: "Diagrams" },
  { id: "privacy", label: "Privacy" },
  { id: "updates", label: "Updates" },
  { id: "shortcuts", label: "Shortcuts" },
];

export type { ShortcutRow };

interface Props {
  section: SettingsSection;
  onSection: (s: SettingsSection) => void;
  onClose: () => void;
  autosave: boolean;
  onAutosave: (on: boolean) => void;
  recovery: boolean;
  onRecovery: (on: boolean) => void;
  onClearRecovery: () => Promise<void>;
  layout: DiagramLayout;
  onLayout: (l: DiagramLayout) => void;
  updater: ReturnType<typeof useUpdater>;
  shortcuts: ShortcutRow[];
  /** Text zoom, as a percentage. */
  zoom: number;
  onZoom: (pct: number) => void;
}

const Toggle = ({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} className="toggle" onClick={() => onChange(!checked)}>
    <span className="toggle-knob" />
  </button>
);

const Row = ({ title, hint, children }: { title: string; hint?: string; children?: React.ReactNode }) => (
  <div className="sd-row">
    <div className="sd-text">
      <div>{title}</div>
      {hint && <div className="muted small">{hint}</div>}
    </div>
    {children && <div className="sd-control">{children}</div>}
  </div>
);

/** Settings → Editor: the language to check spelling in, and the words the user has added. */
function SpellingRows() {
  const { choice, setChoice, available, added, removeWord } = useSpelling();
  const [problem, setProblem] = useState(false);
  if (!available) return <Row title="Spelling" hint="The spelling checker is in the desktop app." />;
  return (
    <>
      <Row title="Spelling" hint={`Right-click an underlined word, or press ${formatKeys("Mod+.")} in it, for corrections. Checked on your computer.`}>
        <div className="menu-seg sd-seg sd-seg-wide" role="radiogroup" aria-label="Spelling">
          {SPELLING_CHOICES.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} title={c.hint} onClick={() => setChoice(c.id)}>{c.label}</button>
          ))}
        </div>
      </Row>
      <Row title="Your words" hint={problem ? "The word could not be removed." : added.length ? "Words you added to the dictionary. Click one to remove it." : "Words you add to the dictionary are listed here."} />
      {added.length > 0 && (
        <ul className="sd-words">
          {added.map((w) => (
            <li key={w}>
              <button type="button" aria-label={`Remove ${w}`} onClick={() => { setProblem(false); removeWord(w).catch(() => setProblem(true)); }}>{w}<span aria-hidden="true">×</span></button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Settings that are set once and left alone. Theme and background stay in the menu. */
/** Settings → Privacy: recovery copies and remembered folder access. */
function PrivacySection({ recovery, onRecovery, onClearRecovery }: Pick<Props, "recovery" | "onRecovery" | "onClearRecovery">) {
  const [access, setAccess] = useState<RememberedAccess[] | null>(null);
  const [cleared, setCleared] = useState(false);
  const [forgotten, setForgotten] = useState(false);
  const [allImages, setAllImages] = useState(exportsEmbedAllWebImages);
  useEffect(() => { void rememberedAccess().then(setAccess).catch(() => setAccess([])); }, []);
  if (!isTauri()) return <><h3>Privacy</h3><p className="muted small">These settings are in the desktop app.</p></>;
  const folders = access?.filter((a) => a.folder) ?? [];
  const files = access?.filter((a) => !a.folder) ?? [];
  return (
    <>
      <h3>Privacy</h3>
      <Row
        title="Keep recovery copies"
        hint="If the app closes unexpectedly, unsaved changes come back next time. Copies are kept in the app's own data folder, deleted once a tab is saved or closed, and after 30 days at most. Turning this off deletes them."
      >
        <Toggle checked={recovery} onChange={onRecovery} label="Keep recovery copies" />
      </Row>
      <Row
        title="Web pictures in exports"
        hint="Exported pages hold their pictures, so opening them loads nothing from the web. When this is off, only pictures from websites you chose to show are fetched for an export; others become links."
      >
        <Toggle checked={allImages} onChange={(on) => { setExportsEmbedAllWebImages(on); setAllImages(on); }} label="Fetch every web picture for exports" />
      </Row>
      <Row title="Recovery copies" hint={cleared ? "Deleted." : "Delete every recovery copy now."}>
        <button type="button" className="btn" onClick={() => void onClearRecovery().then(() => setCleared(true))}>Delete</button>
      </Row>
      <Row
        title="Folder access"
        hint={forgotten
          ? "Forgotten. Files and folders open now stay open until markdown-flow closes; after that, open them again from the File menu."
          : access === null ? "Loading…"
          : `markdown-flow can reopen ${folders.length} folder${folders.length === 1 ? "" : "s"} and ${files.length} file${files.length === 1 ? "" : "s"} you opened recently. Access not used for 60 days is forgotten.`}
      >
        <button type="button" className="btn" disabled={!access?.length || forgotten} onClick={() => void forgetAccess().then(() => { setAccess([]); setForgotten(true); })}>
          Forget folder access
        </button>
      </Row>
      {folders.length > 0 && !forgotten && (
        <ul className="sd-paths muted small">
          {folders.map((f) => <li key={f.path}>{f.path}</li>)}
        </ul>
      )}
    </>
  );
}

export default function SettingsDialog({ section, onSection, onClose, autosave, onAutosave, recovery, onRecovery, onClearRecovery, layout, onLayout, updater, shortcuts, zoom, onZoom }: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(false);

  // Focus moves into the dialog, and back to where it was when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    setMounted(true);
    return () => before?.focus?.();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") {
      const f = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"])') ?? []);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  const onNavKeys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const i = SECTIONS.findIndex((s) => s.id === section);
    const next = SECTIONS[(i + (e.key === "ArrowUp" ? -1 : 1) + SECTIONS.length) % SECTIONS.length];
    onSection(next.id);
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>(`[data-section="${next.id}"]`)?.focus());
  };

  const u = updater.state;
  const status = !isTauri() ? "Updates are checked in the desktop app."
    : u.phase === "checking" ? "Checking…"
    : u.phase === "downloading" ? `Downloading${u.percent !== null ? ` · ${u.percent}%` : "…"}`
    : u.phase === "error" ? `Could not check: ${u.message}`
    : u.phase === "available" ? `Version ${u.version} is available.`
    : updater.upToDate ? "You're up to date." : "";

  // The app's own commands first, then what the editors handle.
  const rows = [...shortcuts, ...editorShortcuts()];
  const groups = Array.from(new Set(rows.map((s) => s.group)));

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={onKeyDown}>
      <div className="sdlg" role="dialog" aria-modal="true" aria-labelledby="settings-title" ref={dialog} data-ready={mounted}>
        <nav className="sd-nav" aria-label="Settings sections">
          <h2 id="settings-title" className="sd-title">Settings</h2>
          <div role="tablist" aria-orientation="vertical" onKeyDown={onNavKeys}>
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                id={`tab-${s.id}`}
                data-section={s.id}
                aria-selected={section === s.id}
                aria-controls="settings-panel"
                tabIndex={section === s.id ? 0 : -1}
                className={"sd-tab" + (section === s.id ? " on" : "")}
                onClick={() => onSection(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </nav>

        <div className="sd-body" role="tabpanel" id="settings-panel" aria-labelledby={`tab-${section}`}>
          <button ref={closeBtn} type="button" className="sd-close" aria-label="Close settings" onClick={onClose}>×</button>

          {section === "editor" && (
            <>
              <h3>Editor</h3>
              <Row title="Autosave" hint="Save changes automatically after a short pause.">
                <Toggle checked={autosave} onChange={onAutosave} label="Autosave" />
              </Row>
              <Row title="Text zoom" hint={`The size of the document's text in both editors. ${formatKeys("Mod+=")} and ${formatKeys("Mod+-")} change it, ${formatKeys("Mod+0")} resets it.`}>
                <div className="sd-zoom" role="group" aria-label="Text zoom">
                  <button type="button" aria-label="Zoom out" disabled={zoom <= ZOOM_MIN} onClick={() => onZoom(stepZoom(zoom, -1))}>−</button>
                  <output aria-live="polite">{zoom}%</output>
                  <button type="button" aria-label="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => onZoom(stepZoom(zoom, 1))}>+</button>
                  <button type="button" className="sd-zoom-reset" disabled={zoom === ZOOM_DEFAULT} onClick={() => onZoom(ZOOM_DEFAULT)}>Reset</button>
                </div>
              </Row>
              <SpellingRows />
            </>
          )}

          {section === "diagrams" && (
            <>
              <h3>Diagrams</h3>
              <Row title="Layout" hint="How Mermaid places boxes and routes lines. A diagram can set its own in its front matter.">
                <div className="menu-seg sd-seg" role="radiogroup" aria-label="Diagram layout">
                  {DIAGRAM_LAYOUTS.map((l) => (
                    <button key={l.id} type="button" role="radio" aria-checked={layout === l.id} title={l.hint} onClick={() => onLayout(l.id)}>
                      {l.label}
                    </button>
                  ))}
                </div>
              </Row>
            </>
          )}

          {section === "privacy" && <PrivacySection recovery={recovery} onRecovery={onRecovery} onClearRecovery={onClearRecovery} />}

          {section === "updates" && (
            <>
              <h3>Updates</h3>
              <Row title={`Version ${APP.version}`} hint={status || undefined}>
                {isTauri() && (
                  <button
                    type="button"
                    className="btn"
                    disabled={u.phase === "checking" || u.phase === "downloading"}
                    onClick={() => void updater.check(true)}
                  >
                    Check for updates
                  </button>
                )}
                {u.phase === "available" && (
                  <button type="button" className="btn primary" onClick={() => void updater.install()}>Update and restart</button>
                )}
              </Row>
              {isTauri() && (
                <Row title="Check automatically" hint="Look for a new version shortly after the app starts.">
                  <Toggle checked={updater.auto} onChange={updater.setAuto} label="Check automatically" />
                </Row>
              )}
            </>
          )}

          {section === "shortcuts" && (
            <>
              <h3>Keyboard shortcuts</h3>
              {groups.map((g) => (
                <div key={g} className="sd-group">
                  <p className="label">{g}</p>
                  {rows.filter((s) => s.group === g).map((s) => (
                    <div key={s.id} className="sd-key">
                      <span>{s.title}</span>
                      <span className="sd-keys">
                        <kbd>{formatKeys(s.keys)}</kbd>
                        {s.alsoKeys && <kbd>{formatKeys(s.alsoKeys)}</kbd>}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
