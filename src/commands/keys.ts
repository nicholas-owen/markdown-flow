/**
 * Keyboard shortcuts are written once, as strings like "Mod+Shift+P". "Mod" is Ctrl on
 * Windows and Linux and Cmd on macOS; "Ctrl" is the Control key everywhere (macOS keeps
 * Cmd+Tab for switching apps). The same string drives matching and what is shown.
 */
export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

interface KeyEvent {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function matches(e: KeyEvent, spec: string, mac = isMac()): boolean {
  const parts = spec.split("+");
  const key = parts[parts.length - 1].toLowerCase();
  const mods = parts.slice(0, -1);
  const control = mods.includes("Ctrl") || (!mac && mods.includes("Mod"));
  const command = mac && mods.includes("Mod");
  return (
    e.ctrlKey === control &&
    e.metaKey === command && // a modifier that was not asked for must be up
    e.shiftKey === mods.includes("Shift") &&
    e.altKey === mods.includes("Alt") &&
    // macOS Option changes the character a letter key types, so go by the key itself.
    (mac && mods.includes("Alt") && /^[a-z]$/.test(key) ? e.code === `Key${key.toUpperCase()}` : e.key.toLowerCase() === key)
  );
}

/** How a shortcut is shown to people: "Ctrl+Shift+P" or, on macOS, "⌘⇧P". */
export function formatKeys(spec: string, mac = isMac()): string {
  const parts = spec.split("+");
  const key = parts[parts.length - 1];
  const shown = key.length === 1 ? key.toUpperCase() : key;
  const mods = parts.slice(0, -1);
  if (mac) {
    const sym: Record<string, string> = { Mod: "⌘", Ctrl: "⌃", Shift: "⇧", Alt: "⌥" };
    return mods.map((m) => sym[m] ?? m).join("") + shown;
  }
  return [...mods.map((m) => (m === "Mod" ? "Ctrl" : m)), shown].join("+");
}

/** Keys that would reload the desktop app, losing undo history. */
export function isReloadKey(e: KeyEvent, mac = isMac()): boolean {
  return e.key === "F5" || (e.key.toLowerCase() === "r" && (mac ? e.metaKey : e.ctrlKey) && !e.altKey);
}
