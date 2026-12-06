import { KeyboardEvent, useEffect, useRef, useState } from "react";
import type { ThemeMode } from "../theme/useTheme";
import { FX_MODES, FxMode } from "../fx/useFx";
import { formatKeys } from "../commands/keys";
import GithubIcon from "./GithubIcon";

const THEMES: { id: ThemeMode; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

interface Props {
  theme: ThemeMode;
  onTheme: (m: ThemeMode) => void;
  fx: FxMode;
  onFx: (m: FxMode) => void;
  onSettings: () => void;
  onAbout: () => void;
}

/** Arrow keys move through a group of radio buttons, selecting as they go. */
function radioKeys(e: KeyboardEvent<HTMLElement>) {
  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
  if (!keys.includes(e.key)) return;
  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  const next = buttons[(i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length];
  next.focus();
  next.click();
}

/**
 * The purple M logo. It opens a short menu: theme and background as one-click controls,
 * then Settings and About. Anything that is set once and left alone lives in Settings.
 */
export default function SettingsMenu({ theme, onTheme, fx, onFx, onSettings, onAbout }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLButtonElement>(null);

  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Put focus on the current theme when the menu opens.
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      logo.current?.focus();
    }
  };

  const go = (fn: () => void) => () => { close(); fn(); };

  return (
    <div className="settings" ref={root} onKeyDown={onKeyDown}>
      <button
        ref={logo}
        type="button"
        className="mark"
        aria-label="Menu"
        aria-haspopup="true"
        aria-expanded={open}
        title="Menu"
        onClick={() => (open ? close() : setOpen(true))}
      >
        M
      </button>
      {open && (
        <div className="menu menu-main" role="group" aria-label="Menu">
          <p className="label menu-label" id="menu-theme">Theme</p>
          <div className="menu-seg" role="radiogroup" aria-labelledby="menu-theme" onKeyDown={radioKeys}>
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={theme === t.id}
                tabIndex={theme === t.id ? 0 : -1}
                onClick={() => onTheme(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <p className="label menu-label" id="menu-bg">Background</p>
          <div className="menu-chips" role="radiogroup" aria-labelledby="menu-bg" onKeyDown={radioKeys}>
            {FX_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={fx === m.id}
                tabIndex={fx === m.id ? 0 : -1}
                title={m.hint}
                onClick={() => onFx(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="menu-sep" role="separator" />
          {/* A reminder for the planned GitHub sign-in; it does nothing yet. */}
          <button type="button" className="menu-item" disabled title="GitHub sign-in is planned, not built yet">
            <span className="menu-github"><GithubIcon />GitHub</span>
            <span className="menu-keys">Coming soon</span>
          </button>
          <button type="button" className="menu-item" onClick={go(onSettings)}>
            <span>Settings…</span>
            <span className="menu-keys">{formatKeys("Mod+,")}</span>
          </button>
          <button type="button" className="menu-item" onClick={go(onAbout)}>
            <span>About</span>
          </button>
        </div>
      )}
    </div>
  );
}
