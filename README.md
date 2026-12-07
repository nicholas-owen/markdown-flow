<p align="center">
  <img src="assets/logo.png" alt="markdown-flow, visual Markdown editor" width="520">
</p>

# markdown-flow

A fast, local-first visual Markdown editor for Windows, macOS and Linux. Write in a clean visual editor, in plain Markdown, or both side by side. Your notes stay ordinary `.md` files on your own disk.

## Download

Get the installer for your system from the [latest release](https://github.com/nicholas-owen/markdown-flow/releases/latest):

| System | Download |
|---|---|
| Windows | the `.msi` or `-setup.exe` file |
| macOS | the `.dmg` file (works on Apple silicon and Intel) |
| Linux | the `.AppImage` (any distribution), or the `.deb` / `.rpm` package |

### First run: the app is unsigned

markdown-flow is free and open source, and its installers are not signed with a paid code-signing certificate. Your system will warn you the first time. This is expected:

- **Windows:** SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS:** if the app is blocked, Control-click (right-click) it and choose **Open**, then **Open** again. Or go to **System Settings → Privacy & Security** and click **Open Anyway**.
- **Linux:** make the AppImage executable (`chmod +x markdown-flow*.AppImage`) and run it, or install the `.deb` / `.rpm` with your package manager.

Only download from the official [releases page](https://github.com/nicholas-owen/markdown-flow/releases). The full source is in this repository if you would rather read or build it yourself.

### Updates

markdown-flow checks the releases page for a newer version a few seconds after it starts, and shows a bar with **Update and restart** when there is one. The only thing it contacts is GitHub, to read the release information; nothing about you or your notes is sent. You can also run **Check for updates** from the command palette (`Ctrl+P`), or turn the automatic check off there.

On Linux only the AppImage updates itself; the `.deb` and `.rpm` packages are updated by downloading the new package. Any version can also be installed by hand over the old one, and your settings and open tabs are kept.

### GitHub repositories (desktop app)

Choose **GitHub** in the M menu, or **Open GitHub Repo** in the toolbar, to sign in and open a repository without cloning it. Sign-in is GitHub's own device login: you approve a short code on github.com, and markdown-flow never sees your password. The sign-in token is kept in your operating system's credential store, and the app can only reach the repositories you install it on. Repositories open **read-only** for now: you can browse, search and read them, and saving a changed file offers to keep a copy on your computer instead. While signed in, the app contacts `api.github.com` to list and read the files you open.

### Editing flowcharts visually

In the Visual view, Mermaid `graph` and `flowchart` diagrams can be edited by clicking on them:

- **Click a shape** to change its shape, fill, outline and border, connect it to another shape, or group it with others into a titled box.
- **Click a connector** (or its label) to set its text, colour and style, or delete it. **Click a box** to rename, style or remove it.
- **Double-click** a shape, box title or connector label to type its text in place.

Every change is written into the diagram's ordinary Mermaid code, so it looks the same on GitHub and in exports. Mermaid numbers connectors by their order in the file: if you add or delete connectors **by hand** above a coloured one, its colour moves. Other diagram types are edited as code.

## A quick tour

- **Open** a file, or **Open folder** to browse a whole folder of notes in the side panel.
- **Visual / Split / Source** (`Ctrl+1`, `Ctrl+2`, `Ctrl+3`): edit visually, side by side with the Markdown, or in plain Markdown. Scrolling and selections follow between the two panes.
- **Formatting** in the Visual view: the bar above the page sets headings, bold, italic, strikethrough, code, lists, quotes and code blocks, and the Markdown appears in the source pane as you go. The same commands are in the palette under "Format", and each button's tooltip shows its shortcut (for example `Ctrl+Alt+1` for Heading 1).
- **Command palette** (`Ctrl+P`): run any command, jump to a file, or type `#` to jump to a heading.
- **Search** across every note in the open folder (`Ctrl+Shift+F`).
- **Panels** on the left: Files, Outline, Properties (the YAML front matter at the top of a note) and Backlinks (notes that link here with `[[Note name]]`).
- **Maths** (`$E = mc^2$`), **Mermaid diagrams** (a ` ```mermaid ` block) and **syntax-highlighted code**.
- **Focus mode** (`Ctrl+Shift+Enter`) for distraction-free writing.
- **Export** to HTML or PDF, from the Export button.
- **Themes:** light, dark or follow your system, plus optional animated backgrounds. Open them from the purple **M** at the top left.

On macOS, use `Cmd` in place of `Ctrl`.

## Building from source

Most people should use the installers above. To build or change the app yourself:

**Prerequisites**
- Node.js 20+ and npm
- Rust (stable) via https://rustup.rs
- Windows: Microsoft C++ Build Tools ("Desktop development with C++") and WebView2 (preinstalled on Windows 11)
- Linux: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf`

**Run**
```powershell
npm install
npm run dev          # web UI only, http://localhost:1420
npm run tauri dev    # full desktop app (needs Rust)
npm run tauri build  # installers for the current OS
npm test             # unit tests
```
On Windows, `npm run desktop` runs the desktop app with Rust build output kept off a synced drive.

**Layout**
- `src/` React UI. `src/theme/tokens.css` holds all design tokens (light and dark); `useTheme.ts` switches and persists the theme.
- `src-tauri/` Rust shell and bundler config.
- `.github/workflows/build.yml` builds the unsigned installers for Windows, macOS and Linux. Pushing a tag such as `v0.1.0` creates a draft release with them attached.

## Releasing (maintainers)

1. Generate the update-signing key once: `npx tauri signer generate -w "$HOME/.tauri/markdown-flow.key"`. Keep the private key and its password somewhere safe and **never commit them**. If the key is lost, installed copies cannot verify new versions and users must reinstall by hand. The public key is already in `src-tauri/tauri.conf.json`.
2. In the GitHub repository, go to **Settings → Secrets and variables → Actions** and add two repository secrets: `TAURI_SIGNING_PRIVATE_KEY` (the full contents of the key file) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (the password you chose).
3. Set the same new version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`.
4. Commit, then tag and push: `git tag v0.1.1` and `git push origin v0.1.1`. The workflow builds the installers and the signed update files and creates a **draft** release. Review it and click **Publish release**; installed copies pick it up from the release marked "latest".

A local `npm run tauri build` also signs the update files, so it needs `TAURI_SIGNING_PRIVATE_KEY` (and the password) set in that terminal session. Use `npm run desktop` for everyday development, which does not.

## Licence

markdown-flow is free software under the [GNU Affero General Public Licence v3](LICENSE) (AGPL-3.0-only). You may use, change and share it; if you distribute a modified version or run one as a network service, you must publish its source under the same licence.

The licence covers the code, not the brand. The name "markdown-flow", the logo, the 流 mark and the icon are reserved: a fork or rebuild must use its own name and logo and must not present itself as the official app. See [NOTICE](NOTICE) for the exact terms.

Your documents, and anything you export from them, belong to you and are not covered by this licence.
