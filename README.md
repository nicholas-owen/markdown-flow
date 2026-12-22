<p align="center">
  <img src="assets/logo.png" alt="markdown-flow, visual Markdown editor" width="520">
</p>

# markdown-flow

[![Latest release](https://img.shields.io/github/v/release/nicholas-owen/markdown-flow)](https://github.com/nicholas-owen/markdown-flow/releases/latest)
[![Build](https://github.com/nicholas-owen/markdown-flow/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/nicholas-owen/markdown-flow/actions/workflows/build.yml)
[![Downloads](https://img.shields.io/github/downloads/nicholas-owen/markdown-flow/total)](https://github.com/nicholas-owen/markdown-flow/releases)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-informational)](#download)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-blue)](LICENSE)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25104979.svg)](https://doi.org/10.5281/zenodo.25104979)

A fast, local-first visual Markdown editor for Windows, macOS and Linux. Write in a clean visual editor, in plain Markdown, or both side by side. Your notes stay ordinary `.md` files on your own disk.

**[See all the features](FEATURES.md)**

## Download

Get the installer for your system from the [latest release](https://github.com/nicholas-owen/markdown-flow/releases/latest):

| System  | Download                                                           |
| ------- | ------------------------------------------------------------------ |
| Windows | the `.msi` or `-setup.exe` file                                    |
| macOS   | the `.dmg` file (works on Apple silicon and Intel)                 |
| Linux, Intel or AMD | the `.AppImage` (`amd64`), or the `.deb` / `.rpm` package (`amd64` / `x86_64`) |
| Linux, ARM 64-bit | the `.AppImage` (`aarch64`), or the `.deb` / `.rpm` package (`arm64` / `aarch64`) |

### First run: the app is unsigned

markdown-flow is free and open source, and its installers are not signed with a paid code-signing certificate. Your system will warn you the first time. This is expected:

- **Windows:** SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS:** open the `.dmg`, drag markdown-flow into **Applications** and double-click it there. The first time, macOS says the app can't be opened, or "Apple could not verify" it. Click **Done** (or **OK**), then:
  1. Open **System Settings** (the Apple menu, top left) and choose **Privacy & Security** in the sidebar.
  2. Scroll down past the privacy list to the **Security** section. There is a line saying markdown-flow was blocked.
  3. Click **Open Anyway** next to it and confirm with your password or Touch ID.
  4. Click **Open** in the box that follows. From then on, markdown-flow opens normally.

  The **Open Anyway** button shows only after you have tried to open the app once, and for about an hour afterwards. On macOS 15 (Sequoia) and later, Control-clicking the app and choosing **Open** no longer gets past this warning.
- **Linux:** make the AppImage executable (`chmod +x markdown-flow*.AppImage`) and run it, or install the `.deb` / `.rpm` with your package manager.

Only download from the official [releases page](https://github.com/nicholas-owen/markdown-flow/releases). The full source is in this repository if you would rather read or build it yourself.

**Checking a download:** each release lists a `SHA256SUMS-…` file with the checksum of every installer, and the installers carry signed build provenance from GitHub, which the [GitHub CLI](https://cli.github.com) can check:

```powershell
gh attestation verify <installer file> --repo nicholas-owen/markdown-flow
```

### Updates

markdown-flow checks the releases page for a newer version a few seconds after it starts, and shows a bar with **Update and restart** when there is one. The only thing it contacts is GitHub, to read the release information; nothing about you or your notes is sent. You can also run **Check for updates** from the command palette (`Ctrl+P`), or turn the automatic check off there.

On Linux only the AppImage updates itself; the `.deb` and `.rpm` packages are updated by downloading the new package. Any version can also be installed by hand over the old one, and your settings and open tabs are kept.

**Updating from 0.4 to 0.5:** open your folder once more after updating (**Open folder**). Version 0.5 keeps a short list of recent folders instead of every folder ever opened; see [Privacy](#privacy).

### Privacy

markdown-flow keeps your notes on your computer and loads nothing from the web on its own:

- **Pictures from the web** in a note show a placeholder naming the website. Click **Show** to load pictures from that website until the app closes. Pictures saved beside a note show straight away; pictures on network shares never do.
- **Exported HTML and PDF** contain their pictures, so opening an export loads nothing from the web. Pictures from websites you did not choose to show become links, unless you turn on **Web pictures in exports**.
- **Recent folders:** the app remembers up to 10 folders and 30 files you opened, and forgets any not used for 60 days, so they reopen after a restart.
- **Recovery copies:** unsaved changes are kept in the app's own data folder until you save or close the tab (30 days at most), so they come back after a crash.

All of these are in **Settings → Privacy** (the purple **M** at the top left, then **Settings…**, or `Ctrl+,`), where you can also turn recovery copies off, delete them, or forget folder access.

### GitHub repositories (desktop app)

**New to GitHub?** The [GitHub guide](GITHUB-GUIDE.md) walks a team through setting up from scratch and working together, step by step, with pictures.

Choose **GitHub** in the M menu, or **Open GitHub Repo** in the toolbar, to sign in and open a repository without cloning it. Sign-in is GitHub's own device login: you approve a short code on github.com, and markdown-flow never sees your password. The sign-in token is kept in your operating system's credential store, and the app can only reach the repositories you install it on. Saving a file never changes the version everyone reads: the first save starts a **proposal**, a branch of your own (`mf/<your GitHub name>/…`) with a draft pull request, and later saves add to it. A pill in the toolbar shows where you are (Viewing, Draft, In review, Main changed, Published or Closed), and its menu has **Send for review…**, **Changes** and **Bring in latest**. Starting a proposal and sending it for review are confirmed in a system dialog. Nothing you save replaces someone else's work without asking. See [FEATURES.md](FEATURES.md#github-repositories) for the details and limits. While signed in, the app contacts `api.github.com` to read the files you open and save your proposals.

### Editing diagrams visually

In the Visual view, every Mermaid diagram type can be edited by clicking it. Click a shape, connector, slice, bar, task or label to open a small picker for its text, numbers and colours; **double-click** to type text in place. [FEATURES.md](FEATURES.md#editing-by-clicking) lists what each type offers.

- **Flowcharts and swimlanes:** change a shape's shape, fill, outline and border, connect it to another shape, or group shapes into a titled box. Click a connector (or its label) to set its text, colour and style, or delete it.
- **State, class, entity relationship and sequence diagrams:** change text, add connectors (or messages) with **Connect to…**, and change a connector's text, arrow type or ends. A renamed box keeps its name in the code and gets new display text.
- **Block, C4, requirement and use case diagrams:** change text and the fields each one has (a C4 description, a requirement's risk, and so on), and colour boxes.
- **Charts** (pie, XY, quadrant, radar, treemap, Gantt, Sankey) and **timeline, kanban, user journey, mind map, git, tree view, fishbone and architecture** diagrams: change titles, labels, values and, where Mermaid allows, colours, shapes, icons and statuses.

Every change is written into the diagram's ordinary Mermaid code, so it looks the same on GitHub and in exports. It is drawn before it is kept: anything Mermaid can't draw is refused with a message. A name used on several lines, such as a git branch or a Sankey node, is renamed on every line. Colours Mermaid has no statement for, such as chart colours, are saved in an `%%{init}%%` line at the top of the diagram. Mermaid numbers connectors by their order in the file: if you add or delete connectors **by hand** above a coloured one, its colour moves.

Colours and themes set in a diagram's own front matter (`config:` then `themeVariables:` or `theme:`) are used as written, over the app's own.

**Save one diagram as an image:** open it with **Edit**, then **Export SVG** underneath. The file uses light colours, and keeps the ones you set.

### Notes

**Right-click** in either editor and choose **Note** (or use the note button on the toolbar over selected text in Visual) to leave a note to yourself. In the Visual view it shows as a small speech bubble: click it to read, change or delete it. A note is a Markdown comment marked as the app's own, `<!-- mf-note: like this -->`, so other viewers hide it, PDF and HTML exports leave it out, and it is not counted in the word count. Anyone who opens the file itself can still read it. Other comments in a file, such as `<!-- prettier-ignore -->`, are left alone and never treated as notes.

`Ctrl+Alt+M` (`Cmd+Option+M` on macOS) adds a note at the cursor. The **Notes** button on the left rail lists every note in the document; click one to jump to it and, in the Visual view, open it. In Source, notes are lightly tinted.

## A quick tour

- **Open** a file, or **Open folder** to browse a whole folder of notes in the side panel.
- **Source / Split / Visual** (`Ctrl+1`, `Ctrl+2`, `Ctrl+3`): edit in plain Markdown, side by side, or visually. Scrolling and selections follow between the two panes.
- **Formatting** in the Visual view: select text for a floating toolbar (headings, bold, italic, strikethrough, code, lists, quote), or click the **+** beside an empty line to insert a table, diagram, code block, divider or note.
- **Right-click** in either editor, with nothing selected, to insert the same things where you clicked. Choosing a diagram shows the common Mermaid types, learning which you use most (kept on your computer); open it up for all 26, or just type to find one. Hold `Shift` while right-clicking for the usual menu (Paste).
- **Spelling:** misspelt words are underlined in both editors, in British or American English. **Right-click** one and open **Spelling**, or press `Ctrl+.` with the cursor in it, for corrections, to add it to your dictionary or to ignore it until the app closes. Words are checked on your computer. Change the language or turn it off in **Settings → Editor**.
- **Text zoom** (`Ctrl` and `+` or `-`, `Ctrl+0` to reset, or `Ctrl` with the mouse wheel): make the document's text bigger or smaller in every view, from 50% to 200%, leaving the rest of the app as it is. The level is remembered.
- **Find and replace** in the current document (`Ctrl+F`, `Ctrl+H`; on macOS `Cmd+F`, `Cmd+Option+F`).
- **Command palette** (`Ctrl+P`): run any command, jump to a file, or type `#` to jump to a heading.
- **Search** across every note in the open folder (`Ctrl+Shift+F`).
- **Panels** on the left: Files, Outline, Properties (the YAML front matter at the top of a note) and Backlinks (notes that link here with `[[Note name]]`).
- **Maths** (`$E = mc^2$`; a price such as `$5` stays as typed), **Mermaid diagrams** (a ` ```mermaid ` block) and **syntax-highlighted code**.
- **Icons in diagrams:** write `fa:fa-car` in a label (or `fab:fa-github`, `far:fa-user`) for a [Font Awesome Free](https://fontawesome.com/search?ic=free) icon. They work offline and in exports.
- **Focus mode** (`Ctrl+Shift+Enter`) for distraction-free writing, with a word goal and timer, typewriter scrolling and dimming of all but the current paragraph. `Esc` leaves.
- **Export** to HTML or PDF, from the Export button, with a footer giving the file name, date, time and app version (on every page in PDF). A single diagram can be saved as SVG.
- **Themes:** light, dark or follow your system, plus optional animated backgrounds. Open them from the purple **M** at the top left.

`Ctrl+B`, `Ctrl+I` and `Ctrl+E` make text bold, italic or code in both views, and `Ctrl+\` shows or hides the side panel.

On macOS, use `Cmd` in place of `Ctrl` (switching tabs stays `Control+Tab`).

## Building from source

Most people should use the installers above. To build or change the app yourself:

**Prerequisites**

- Node.js 20.19+ or 22.12+, and npm
- Rust (stable) via <https://rustup.rs>
- Windows: Microsoft C++ Build Tools ("Desktop development with C++") and WebView2 (preinstalled on Windows 11)
- Linux: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf`

**Run**

```powershell
npm install
npm run dev          # web UI only, http://localhost:1420
npm run tauri dev    # full desktop app (needs Rust)
npm run build:app    # installers for the current OS
npm test             # unit tests
```

On Windows, `npm run desktop` runs the desktop app with Rust build output kept off a synced drive.

`npm run build:app` makes installers without the signed in-app update files, which only the official releases have. The app code is in `src/` (React) and `src-tauri/` (the Rust shell). Official installers are built by [GitHub Actions](.github/workflows/build.yml).

## Licence

markdown-flow is free software under the [GNU Affero General Public Licence v3](LICENSE) (AGPL-3.0-only). You may use, change and share it; if you distribute a modified version or run one as a network service, you must publish its source under the same licence.

The licence covers the code, not the brand. The name "markdown-flow", the logo, the 流 mark and the icon are reserved: a fork or rebuild must use its own name and logo and must not present itself as the official app. See [NOTICE](NOTICE) for the exact terms.

Your documents, and anything you export from them, belong to you and are not covered by this licence.

## Security

To report a security problem, please don't open an issue. Use GitHub's private reporting instead: **[Report a vulnerability](https://github.com/nicholas-owen/markdown-flow/security/advisories/new)**. Say what you found, which version you use (in About), and how to reproduce it.
