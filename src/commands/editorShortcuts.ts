/**
 * The keys the editors handle themselves, listed for the Shortcuts page in Settings. The app's
 * own shortcuts come from its command list; these are bound by the editors, so keep this in step
 * with them.
 */
import { isMac } from "./keys";

export interface ShortcutRow { id: string; title: string; group: string; keys: string; alsoKeys?: string }

export function editorShortcuts(mac = isMac()): ShortcutRow[] {
  const rows = (group: string, list: [string, string, string?][]): ShortcutRow[] =>
    list.map(([title, keys, alsoKeys]) => ({ id: `${group}:${title}`, group, title, keys, alsoKeys }));

  return [
    // From the macOS menu bar (see src-tauri/src/lib.rs); Cmd+W closes a tab.
    ...(mac ? rows("Window", [["Close window", "Mod+Shift+W"]]) : []),
    ...rows("Text, in Visual and Source", [
      ["Bold", "Mod+B"],
      ["Italic", "Mod+I"],
      ["Inline code", "Mod+E"],
      ["Undo", "Mod+Z"],
      ["Redo", "Mod+Shift+Z", mac ? undefined : "Mod+Y"],
      ["Indent list item", "Mod+]", "Tab"],
      ["Outdent list item", "Mod+[", "Shift+Tab"],
    ]),
    ...rows("Visual editor", [
      ["Normal text", "Mod+Alt+0"],
      ["Heading 1 to 6", "Mod+Alt+1…6"],
      ["Numbered list", "Mod+Alt+7"],
      ["Bulleted list", "Mod+Alt+8"],
      ["Strikethrough", "Mod+Alt+X"],
      ["Code block", "Mod+Alt+C"],
      ["Quote", "Mod+Shift+B"],
      ["Line break", "Shift+Enter"],
      ["Leave a code block or table", "Mod+Enter"],
      ["Next or previous table cell", "Tab", "Shift+Tab"],
      ["Open a [[link]]", "Mod+Click"],
      ["Edit a diagram label", "F2"],
    ]),
    ...rows("Source editor", [
      ["New line below", "Mod+Enter"],
      ["Move line up or down", "Alt+↑", "Alt+↓"],
      ["Copy line up or down", "Shift+Alt+↑", "Shift+Alt+↓"],
      ["Delete line", "Mod+Shift+K"],
      ["Select line", mac ? "Ctrl+L" : "Alt+L"],
      ["Add a cursor above or below", "Mod+Alt+↑", "Mod+Alt+↓"],
      ["Comment out", "Mod+/"],
    ]),
    ...rows("Mouse", [
      ["Insert a table, diagram and more", "Right-click"],
      ["Correct an underlined word", "Right-click"],
      ["The usual menu, with Paste", "Shift+Right-click"],
    ]),
    ...rows("Find bar, popups and focus", [
      ["Next match", "Enter"],
      ["Previous match", "Shift+Enter"],
      ["Close, or leave focus mode", "Esc"],
    ]),
  ];
}
