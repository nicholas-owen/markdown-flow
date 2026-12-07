# Known bugs

Bugs found while working on markdown-flow, with how to reproduce them and their status.

## 1. Ctrl+B in the Visual editor makes text bold and also hides the sidebar

| | |
|---|---|
| **Found in** | v0.2.0 (`main` at `8a37753`) |
| **Affects** | All platforms: `Ctrl+B` on Windows and Linux, `Cmd+B` on macOS |
| **Status** | Fixed on branch `visual-format-toolbar` |

### Steps to reproduce

1. Open any document in the Visual or Split view, with the sidebar showing.
2. Select a word in the Visual editor.
3. Press `Ctrl+B` (`Cmd+B` on macOS).

**Expected:** the word becomes bold (`**word**` in the source) and nothing else changes.

**Actual:** the word becomes bold **and** the sidebar closes. Pressing the shortcut again to remove the bold reopens the sidebar.

### Cause

Two handlers act on the same keypress:

- The visual editor (Milkdown) binds `Mod-b` to bold. It handles the key and calls `preventDefault()`.
- The app binds `Mod+B` to "Toggle sidebar" (`src/App.tsx:125`). Its window-level key handler (`src/App.tsx:152`) runs after the editor's and does not check whether the key was already handled, so it toggles the sidebar as well.

No other app shortcut clashes with a key the editors bind, so only `Ctrl+B` shows the problem today. Any shortcut added later that an editor also uses would have the same bug.

### Fix

In the app's key handler, ignore keys an editor has already handled:

```ts
const onKey = (e: KeyboardEvent) => {
  // An editor already acted on this key (Mod+B is Bold in the visual editor, not "Toggle sidebar").
  if (e.defaultPrevented) return;
  ...
```

After the fix, `Ctrl+B` makes text bold while typing in the Visual editor, and still toggles the sidebar everywhere else, including the source pane (CodeMirror does not bind `Mod-b`).
