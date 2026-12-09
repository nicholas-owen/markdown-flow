import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/newsreader";
import "./theme/tokens.css";
import "./styles.css";
import "./github/backend"; // lets github:// paths open like local files
import App from "./App";
import { isReloadKey } from "./commands/keys";
import { installLinkGuard } from "./links/linkGuard";
import { openExternal } from "./workspace/fs";

// Links never take over the app window; document links open in the browser on Ctrl+click.
installLinkGuard(document, (url) => void openExternal(url).catch(() => {}));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Reveal the (initially hidden) desktop window once React has rendered. A timer, not
// requestAnimationFrame: frames may not run while the window is still hidden.
setTimeout(() => {
  if ("__TAURI_INTERNALS__" in window) {
    import("@tauri-apps/api/core").then(({ invoke }) => invoke("show_main_window")).catch(() => {});
  }
}, 60);

// The browser's own right-click menu (Back, Reload, Inspect...) makes no sense on buttons, tabs
// and panels. It stays where it helps: text fields, the editors, and any selected text, where
// it offers Cut, Copy, Paste and spelling suggestions.
document.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement | null;
  if (t?.closest("input, textarea, [contenteditable='true'], .cm-editor, .ProseMirror")) return;
  if (!(window.getSelection()?.isCollapsed ?? true)) return;
  e.preventDefault();
});

// In the desktop app a reload would only throw away undo history. A web browser keeps its own keys.
if ("__TAURI_INTERNALS__" in window) {
  window.addEventListener("keydown", (e) => { if (isReloadKey(e)) e.preventDefault(); }, true);
}
