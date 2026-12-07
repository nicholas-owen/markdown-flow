/** One thing the user can do, reachable from the palette and, if it has `keys`, a shortcut. */
export interface Command {
  id: string;
  title: string;
  /** Section heading in the palette, e.g. "File", "View", "Export". */
  group: string;
  /** Shortcut, e.g. "Mod+Shift+E". See keys.ts. */
  keys?: string;
  /**
   * The shortcut belongs to an editor, which handles it itself (for example Mod+Alt+1 for
   * Heading 1 in the visual editor). It is shown in the palette and the shortcut list, but
   * the app does not bind it.
   */
  editorKeys?: boolean;
  /** False hides the command (for example, "Save" with nothing to save). */
  enabled?: boolean;
  run: () => void | Promise<void>;
}

/** Display order of groups when the palette lists everything. */
export const GROUP_ORDER = ["File", "Export", "View", "Format", "Navigate", "Appearance", "Help"];

export function groupCommands(commands: Command[]): { group: string; items: Command[] }[] {
  const by = new Map<string, Command[]>();
  for (const c of commands) {
    if (c.enabled === false) continue;
    by.set(c.group, [...(by.get(c.group) ?? []), c]);
  }
  const known = GROUP_ORDER.filter((g) => by.has(g));
  const rest = [...by.keys()].filter((g) => !GROUP_ORDER.includes(g));
  return [...known, ...rest].map((group) => ({ group, items: by.get(group)! }));
}
