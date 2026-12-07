import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { APP } from "../about/info";
import { DIAGRAM_LAYOUTS, DiagramLayout } from "../editor/diagramLayout";
import { formatKeys } from "../commands/keys";
import { editorShortcuts, type ShortcutRow } from "../commands/editorShortcuts";
import { isTauri } from "../workspace/fs";
import type { useUpdater } from "../updates/useUpdater";

export type SettingsSection = "editor" | "diagrams" | "updates" | "shortcuts";

const SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: "editor", label: "Editor" },
  { id: "diagrams", label: "Diagrams" },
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
  layout: DiagramLayout;
  onLayout: (l: DiagramLayout) => void;
  updater: ReturnType<typeof useUpdater>;
  shortcuts: ShortcutRow[];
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

/** Settings that are set once and left alone. Theme and background stay in the menu. */
export default function SettingsDialog({ section, onSection, onClose, autosave, onAutosave, layout, onLayout, updater, shortcuts }: Props) {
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
