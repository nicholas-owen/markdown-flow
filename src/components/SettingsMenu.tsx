import { KeyboardEvent, useEffect, useRef, useState } from "react";
import type { ThemeMode } from "../theme/useTheme";
import { FX_MODES, FxMode } from "../fx/useFx";
import { DIAGRAM_LAYOUTS, DiagramLayout } from "../editor/diagramLayout";

const THEMES: { id: ThemeMode; label: string; hint: string }[] = [
  { id: "light", label: "Light", hint: "Always light" },
  { id: "dark", label: "Dark", hint: "Always dark" },
  { id: "system", label: "System", hint: "Follow Windows" },
];

type Group = "theme" | "background" | "diagrams";

interface Props {
  theme: ThemeMode;
  onTheme: (m: ThemeMode) => void;
  fx: FxMode;
  onFx: (m: FxMode) => void;
  layout: DiagramLayout;
  onLayout: (l: DiagramLayout) => void;
  onAbout: () => void;
}

interface Option { id: string; label: string; hint: string }

const labelOf = <T extends { id: string; label: string }>(list: T[], id: string) =>
  list.find((x) => x.id === id)?.label ?? "";

/** Move focus up or down among the items of one menu. */
function moveFocus(menu: HTMLElement, dir: 1 | -1) {
  const items = Array.from(menu.querySelectorAll<HTMLElement>(':scope > [role^="menuitem"], :scope > .menu-group > [role^="menuitem"]'));
  if (!items.length) return;
  const i = items.indexOf(document.activeElement as HTMLElement);
  items[(i + dir + items.length) % items.length].focus();
}

/**
 * The purple M logo. It opens a settings menu with parent menus (Theme, Background, Diagram
 * layout), each of which opens a submenu of options.
 */
export default function SettingsMenu({ theme, onTheme, fx, onFx, layout, onLayout, onAbout }: Props) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<Group | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLButtonElement>(null);
  const parents = useRef<Record<Group, HTMLButtonElement | null>>({ theme: null, background: null, diagrams: null });

  const close = () => { setOpen(false); setGroup(null); };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Put focus on the first item when the menu opens.
  useEffect(() => {
    if (open) parents.current.theme?.focus();
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const menu = target.closest<HTMLElement>('[role="menu"]');
    if (e.key === "Escape") {
      e.preventDefault();
      if (group) {
        // Close just the submenu and return to its parent row.
        const g = group;
        setGroup(null);
        parents.current[g]?.focus();
      } else {
        close();
        logo.current?.focus();
      }
    } else if (e.key === "ArrowDown" && menu) { e.preventDefault(); moveFocus(menu, 1); }
    else if (e.key === "ArrowUp" && menu) { e.preventDefault(); moveFocus(menu, -1); }
    else if (e.key === "ArrowRight" && target.getAttribute("aria-haspopup")) {
      e.preventDefault();
      const g = (target.dataset.group as Group) ?? null;
      setGroup(g);
      requestAnimationFrame(() => {
        root.current?.querySelector<HTMLElement>(`[data-sub="${g}"] [aria-checked="true"], [data-sub="${g}"] [role^="menuitem"]`)?.focus();
      });
    } else if (e.key === "ArrowLeft" && group) {
      e.preventDefault();
      const g = group;
      setGroup(null);
      parents.current[g]?.focus();
    }
  };

  const options: Record<Group, { list: Option[]; value: string; set: (id: string) => void }> = {
    theme: { list: THEMES, value: theme, set: (id) => onTheme(id as ThemeMode) },
    background: { list: FX_MODES, value: fx, set: (id) => onFx(id as FxMode) },
    diagrams: { list: DIAGRAM_LAYOUTS, value: layout, set: (id) => onLayout(id as DiagramLayout) },
  };

  const parentRow = (g: Group, title: string) => {
    const o = options[g];
    return (
      <div className="menu-group">
        <button
          ref={(el) => { parents.current[g] = el; }}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={group === g}
          data-group={g}
          className={"menu-item" + (group === g ? " open" : "")}
          onMouseEnter={() => setGroup(g)}
          onClick={() => setGroup(group === g ? null : g)}
        >
          <span className="menu-text">
            <span>{title}</span>
          </span>
          <span className="menu-value">{labelOf(o.list, o.value)}<span className="chev" aria-hidden="true">›</span></span>
        </button>
        {group === g && (
          <div className="menu submenu" role="menu" aria-label={title} data-sub={g}>
            {o.list.map((t) => (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={o.value === t.id}
                className="menu-item"
                onClick={() => o.set(t.id)}
              >
                <span className="menu-text">
                  <span>{t.label}</span>
                  <span className="muted small">{t.hint}</span>
                </span>
                <span className="check" aria-hidden="true">{o.value === t.id ? "✓" : ""}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="settings" ref={root} onKeyDown={onKeyDown}>
      <button
        ref={logo}
        type="button"
        className="mark"
        aria-label="Settings"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Settings"
        onClick={() => (open ? close() : setOpen(true))}
      >
        M
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Settings">
          {parentRow("theme", "Theme")}
          {parentRow("background", "Background")}
          {parentRow("diagrams", "Diagram layout")}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onMouseEnter={() => setGroup(null)}
            onClick={() => { close(); onAbout(); }}
          >
            <span className="menu-text"><span>About</span></span>
          </button>
        </div>
      )}
    </div>
  );
}
