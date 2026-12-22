# markdown-flow features

A local-first Markdown editor for Windows, macOS and Linux. Your notes stay ordinary `.md` files on your own disk. For installing it, see the [README](README.md).

Shortcuts below are for Windows and Linux. On macOS use `Cmd` in place of `Ctrl`, and `Option` in place of `Alt`.

- [Getting started](#getting-started)
- [Writing](#writing)
- [Diagrams](#diagrams)
- [Notes](#notes)
- [Focus mode](#focus-mode)
- [Finding things](#finding-things)
- [Files and saving](#files-and-saving)
- [Linking and properties](#linking-and-properties)
- [Export](#export)
- [GitHub repositories](#github-repositories)
- [Appearance and settings](#appearance-and-settings)
- [Privacy and updates](#privacy-and-updates)

## Getting started

- **Create or open notes:** the **+** after your tabs (or `Ctrl+N`) starts a new note, and **Open** (`Ctrl+O`) opens a single file. **Open folder** (`Ctrl+Shift+O`) shows a folder of notes in the left panel.
- **Three views:** Source (`Ctrl+1`), Split (`Ctrl+2`) and Visual (`Ctrl+3`).
- **Settings, themes and backgrounds:** the purple **M** at the top left has light and dark themes, animated backgrounds, GitHub repositories and **Settings…** (also `Ctrl+,`).
- **Left panels:** the buttons on the left open **Files** (the open folder), **Outline** (this note's headings), **Notes** (the notes in this document), **Properties** (metadata such as tags, saved as YAML at the top of the note) and **Backlinks** (other notes that link here with `[[Note name]]`).
- **Command palette:** `Ctrl+P` runs any command or jumps to a file; type `#` to jump to a heading.

## Writing

**Three views.** Source (plain Markdown, `Ctrl+1`), Split (both side by side, `Ctrl+2`) and Visual (formatted, `Ctrl+3`). In Split, scrolling, the current line and selected text follow from one pane to the other.

**Your file is left as you wrote it.** Opening a file or switching view never rewrites it. Once you edit in the Visual view, the Markdown is saved in a consistent style, which can change details such as list markers or the spacing of table columns.

**Floating toolbar (Visual).** Select text for headings, bold, italic, strikethrough, code, bulleted and numbered lists, quote and add note.

**Insert menu.** Right-click in either editor, with nothing selected, to insert a table, diagram, code block, divider or note where you clicked. In Visual, the **+** beside an empty line offers the same. `Shift`+right-click gives the usual menu, with Paste.

**Spelling.** Misspelt words are underlined in both editors. Right-click one and open **Spelling** at the top of the menu, or press `Ctrl+.` (`Cmd+.` on macOS) with the cursor in it, for up to five corrections; choosing one is a single step to undo. **Add to dictionary** accepts the word from then on, and **Ignore** leaves it alone until the app closes. Code, web addresses, file names, `[[links]]`, maths, diagrams, comments, properties and words in capitals are not checked, and nor is the word you are still typing. British and American English come with the app and work offline: no text leaves your computer. In **Settings → Editor** you can change the language, turn spelling off, remove words you added, or choose **System** to use your system's own checker and languages in the Visual view (then `Shift`+right-click a word for its corrections).

**Also supported:** GitHub-style tables and task lists, maths (`$E = mc^2$`; a price such as `$5` stays as typed), syntax-highlighted code blocks, Mermaid diagrams and pictures. Pictures saved beside a note show straight away; pictures from the web wait until you choose to show them (see [Privacy](#privacy-and-updates)).

`Ctrl+B`, `Ctrl+I` and `Ctrl+E` make text bold, italic or code in both views. The full list of shortcuts is in **Settings**, under Keyboard shortcuts.

**Text zoom.** `Ctrl` and `+` makes the document's text bigger and `Ctrl` and `-` makes it smaller, in steps of 10% from 50% to 200%; `Ctrl+0` puts it back to 100%. The `=` key works without `Shift`, and so do the `+`, `-` and `0` keys on the number pad. `Ctrl` with the mouse wheel, or a pinch on a touchpad, over the document does the same. Body text, headings, code, tables and maths grow together in Source, Split and Visual, and in focus mode, while the toolbar, side panel, tabs and status bar stay the same size. Diagrams keep fitting their box. The level shows briefly in the status bar and stays there while it isn't 100%: click it to reset. It's one level for the whole app, kept between launches, and is also in the command palette and in **Settings → Editor**.

## Diagrams

Diagrams are written as [Mermaid](https://mermaid.js.org) code in a ` ```mermaid ` block, and drawn in the Visual view. Press **Edit** on one to change its code.

The [diagram gallery](https://github.com/nicholas-owen/markdown-flow/blob/main/DIAGRAMS.md) shows an example of every type, with the code that draws it.

### Inserting one

Choose **Diagram** from the insert menu. A short row shows the common types and learns which you use most (kept on your computer). Open it up for all 26, or just type to find one.

| Group | Types |
| ----- | ----- |
| Processes and structure | flowchart, sequence, state, class, entity relationship, use case, requirement, architecture, C4, block, swimlane |
| Planning | Gantt, timeline, kanban, user journey, Git branches |
| Ideas and trees | mind map, tree view, fishbone |
| Charts | pie, XY (bar and line), quadrant, radar, Sankey, treemap, Venn |

Several of these are still marked as beta by Mermaid, and may not display in other Markdown viewers.

### Editing by clicking

Click a part of a diagram in the Visual view (a shape, connector, slice, bar, task or label) to open a small picker for it. **Double-click** to type text in place; on a chart, double-click opens the picker with the cursor in its first box.

| Diagram | What you can change by clicking |
| ------- | ------------------------------- |
| Flowchart, swimlane | Shapes: text, shape, fill, outline, border. Connectors: text, colour, style, delete. Connect shapes, and group them into titled boxes (in swimlanes, the lanes stay as written) |
| State, class, entity relationship | Box text, fill and outline. Connectors: text, arrow type, ends, delete. Add connectors |
| Sequence | Participant text, box, outline and lifeline colour. Messages: text, arrow type, delete. Add messages |
| Block | Block and group text, fill, outline, border |
| C4 | Name, description, technology (or type), fill and outline. Connectors: text, technology, colour |
| Requirement | Kind, ID, text, risk and verify method; an element's type and doc ref; fill and outline. Relationships: kind |
| Use case | Actor and use case labels, fill and outline |
| Pie | Title, slice labels, values and colours |
| XY (bar and line) | Title, axis titles, categories, bar and line values, the value range, colour per series |
| Quadrant | Title, axis and quadrant labels, quadrant colours; point names, positions and colours |
| Radar | Title, axis labels, curve names, values and colours, the scale |
| Treemap | Names, values and colours |
| Gantt | Title, section names; task names, start, end, status, critical and milestone |
| Timeline | Title, sections, periods and events; section colours (or period colours when there are no sections) |
| Kanban | Column and card text, column colours; a card's assignee, priority and ticket. Mermaid has no way to colour a single card |
| User journey | Title, sections; task names, scores (1 to 5) and people |
| Mind map | Node text and shape. A top-level idea's colour covers its whole branch; the centre and deeper ideas can each have their own |
| Git | Commit ID, tag and type; branch names (not the main branch's) and colours |
| Sankey | Node names and flow amounts |
| Tree view, fishbone | Names |
| Architecture | Service and group labels and icons |
| Venn | Title; set and overlap labels, sizes and colours (a set is tinted, an overlap filled); the text placed in them |

- **Every change is saved in the diagram's own code**, so it looks the same in other viewers and in exports. Each change is drawn before it is kept: if Mermaid could not draw it, a message says so and the code is left as it was.
- **Names used on several lines** are changed on every one: a git branch, a commit ID that a cherry-pick names, a Sankey node. Boxes in state, class, entity relationship and use case diagrams keep their name in the code and get new display text, so nothing else needs to change.
- **Colours with a statement of their own**, such as `style` in flowcharts and Venn diagrams, are written as one.
- **Colours Mermaid has no statement for**, such as chart, slice and git branch colours, are saved in an `%%{init}%%` line at the top of the diagram. Sequence, kanban column, timeline and mind map colours are saved as a style rule at the top of the diagram, which some viewers ignore. A single mind map idea also gets a `:::` class line naming its colour.

**Your own colours.** Colours and themes in a diagram's front matter (`config:` then `themeVariables:` or `theme:`) are used as written, over the app's own. A diagram with a theme of its own keeps it in both light and dark mode.

**Icons.** Write `fa:fa-car` in a label (or `fab:fa-github`, `far:fa-user`) for a [Font Awesome Free](https://fontawesome.com/search?ic=free) icon. They work offline and in exports.

**Layout.** In Settings, choose Dagre (curved lines) or ELK (right-angled lines).

**Save as an image.** Press **Edit** on a diagram, then **Export SVG**. The file has a white background and keeps your colours. User journey diagrams, and diagrams with icons, may show blank labels in programs other than a web browser.

## Notes

Notes to yourself, stored as Markdown comments marked as the app's own: `<!-- mf-note: like this -->`. Any other comment, such as `<!-- prettier-ignore -->` or `<!-- TOC -->`, is ordinary HTML. The app leaves it as written, never shows it as a note and never lists it.

- **Add** one from the insert menu, from the toolbar over selected text, or with `Ctrl+Alt+M`.
- **In Visual** each shows as a speech bubble. Click it to read, change or delete it.
- **In Source** they are lightly tinted.
- **The Notes button** on the left rail lists every note in the document. Click one to jump to it and open it.

Notes are left out of exports and the word count, and other Markdown viewers hide them. Anyone who opens the file itself can read them, so don't put anything private in one.

Versions before 0.8.0 wrote notes as plain comments, `<!-- like this -->`. Those now show as ordinary HTML. To make one a note again, add `mf-note:` after the `<!--`.

## Focus mode

`Ctrl+Shift+Enter`, or the **Focus** button, gives you one column of formatted text and a quiet bar that fades while you type.

- **Word goal:** set a target and watch the ring fill.
- **Timer:** how long you have been in focus mode.
- **Typewriter:** keeps the line you are writing at a steady height.
- **Dim:** fades everything but the current paragraph.

`Esc` leaves. If a menu or the toolbar is open, the first press closes that.

## Finding things

- **Find and replace** in the current document: `Ctrl+F` and `Ctrl+H` (macOS: `Cmd+F` and `Cmd+Option+F`), with a match-case option.
- **Search the folder** for text in every note: `Ctrl+Shift+F` (desktop app).
- **Command palette:** `Ctrl+P` to run any command or jump to a file; type `#` to jump to a heading.
- **Outline:** the headings of the current document, on the left.

## Files and saving

- Open a single file, or a folder to browse its notes in the side panel.
- Work on several documents in tabs: `Ctrl+Tab` and `Ctrl+Shift+Tab` move between them.
- **Autosave** is on by default for saved files, and can be turned off.
- Open tabs, your recent folders and unsaved text come back after a restart (see [Privacy](#privacy-and-updates)).
- If a file changes on disk while you have unsaved edits, you choose between the disk version and yours. A save never overwrites a change made outside the app.
- Saving is safe: the new version is written in full before it replaces the old one, so a crash or a full disk never leaves half a file.
- The app opens notes (`.md`, `.markdown`, `.mdx`, `.txt`) up to 20 MB. It will not open or save files inside folders such as `.git`, `.ssh` or `.vscode`, and saves only notes and exports.
- The installed app can open `.md` and `.markdown` files directly. Opening another one while the app is running adds it as a tab in the same window.

## Linking and properties

- **Wiki links:** `[[Note name]]` links to another note in the open folder. `Ctrl`+click one in the Visual view to follow it.
- **Backlinks:** the panel lists the notes that link to this one.
- **Properties:** edit the YAML front matter at the top of a note as text, number, checkbox, date and list fields.

## Export

From the **Export** button.

- **PDF** (`Ctrl+Shift+E`): opens the print window; choose to save as PDF.
- **HTML:** a single page that needs nothing else.

Both use light colours, draw your diagrams, and end with a footer giving the file name, the date and time, and the app version. In PDF the footer is at the foot of every page. Notes and front matter are left out.

Pictures are put into the exported page itself, so it opens without an internet connection and loads nothing from the web. Pictures from websites you have not chosen to show become links, unless **Web pictures in exports** is on in Settings → Privacy.

## GitHub repositories

New to GitHub, or setting it up for a team? Read the step-by-step [GitHub guide](https://github.com/nicholas-owen/markdown-flow/blob/main/GITHUB-GUIDE.md).

In the desktop app, choose **GitHub** in the M menu to sign in and open a repository without cloning it. Sign-in is GitHub's own device login, so markdown-flow never sees your password, and the token is kept in your operating system's credential store. The app can only reach the repositories you install it on.

### Proposing changes

Saving a file from a repository never changes the version everyone reads. The first save asks you to **start a proposal**: markdown-flow makes a branch of your own (`mf/<your GitHub name>/…`), saves your change there, and opens a draft pull request. Later saves add to the same proposal, from any file in that repository. A file your proposal has changed opens from the proposal.

GitHub files are only saved when you press **Save**: Autosave writes files on your computer only.

If you can read a repository but not change it, or it is archived, saving says why and offers to keep a copy on your computer instead.

### Where you are

When the file in front comes from GitHub, a pill in the toolbar says where it is. Click it for that state's actions.

| Pill | Means |
|---|---|
| **Viewing** (grey) | The main version. Saving starts a proposal. |
| **Draft** (accent) | Your proposal, not yet sent. **Send for review…** and **Changes** are in its menu. |
| **In review** (green) | Sent for review, or marked ready on GitHub. Saving adds to it. |
| **Main changed** (amber) | The main version has newer changes your proposal doesn't. **Bring in latest** adds them. |
| **Published** (grey) | Merged into the main version. |
| **Closed** (grey) | Closed without merging. **Switch to the main version**, or keep working: saving starts a new proposal. |

The pill keeps itself up to date when you come back to the app. The same actions are in the command palette (`Ctrl+P`), under GitHub.

### Sending for review

**Send for review…** opens a dialog where the pull request's title and description are yours to write. The description starts with a summary the app works out itself of which sections of each note changed, such as: plan.md, updated “Day two”, added “Budget”. Nothing is sent to an AI. If you have Copilot on GitHub, open the pull request to have it write a summary there. You can ask reviewers by their GitHub names; each must have access to the repository.

**Changes** shows what your proposal changes, line by line, compared with the main version.

### When someone else changes a file

- **A file you haven't changed** reloads, and the status bar says so.
- **A file with unsaved edits** keeps them, and a bar asks which version to keep: **Load theirs** or **Keep mine**. Keep mine saves yours on top, and both stay in the proposal's history.
- **Main changed:** **Bring in latest** merges the main version's newer changes into your proposal. If you both changed the same lines, nothing is changed, and you can bring them together on GitHub.

Nothing you save ever replaces someone else's work without asking.

### Limits

- **Files:** notes (`.md`, `.markdown`, `.mdx`, `.txt`) and pictures (PNG, JPEG, GIF, WebP, AVIF). SVG files, and anything in a folder or file whose name starts with `.git` (such as `.github`), are never written.
- **Sizes:** 10 MB per file, 25 MB and 100 files per save.
- **Not yet:** proposals through your own copy (a fork) of a repository you can only read, and merging in the app.

## Appearance and settings

- **Themes:** light, dark or follow your system, from the purple **M** at the top left.
- **Animated backgrounds:** several to choose from, or none. They start off, so the app uses almost no processor time until you pick one.
- **Side panel:** `Ctrl+\` shows or hides it.
- **Text zoom:** `Ctrl` and `+`, `Ctrl` and `-`, and `Ctrl+0` to reset, for the document's text only (see [Writing](#writing)).
- **Settings** (`Ctrl+,`, or **Settings…** in the M menu): autosave, text zoom, diagram layout, privacy, updates and the shortcut list.

## Privacy and updates

Your documents stay on your computer, and the app loads nothing from the web on its own. It contacts GitHub to check for new versions, which you can turn off, and, if you sign in to open a repository, to read its files and save your proposals.

### Pictures from the web

A web picture in a note shows a placeholder naming the website it comes from, so opening a note cannot tell anyone you read it. Click **Show** to load every picture from that website until the app closes. The app fetches them itself, and never from your own computer or local network (a router's or printer's address, for example). Pictures on network shares are never loaded.

### Links

Web links open in your browser with `Ctrl`+click, after the app asks you first and shows the real website. A plain click does nothing, so a link cannot take you anywhere by accident.

### Settings → Privacy

| Setting | What it does |
| ------- | ------------ |
| **Keep recovery copies** | Unsaved changes are kept in the app's own data folder, so they come back after a crash. Each copy is deleted when you save or close the tab, and after 30 days at most. On by default; turning it off deletes them. |
| **Web pictures in exports** | Off: exports fetch only pictures from websites you chose to show, and the rest become links. On: exports fetch every web picture. |
| **Recovery copies → Delete** | Deletes every recovery copy now. |
| **Folder access → Forget folder access** | The app remembers up to 10 folders and 30 files you opened, so they reopen after a restart, and forgets any not used for 60 days. This lists them and forgets them all. What is open stays open until you close the app; after that, open them again with **Open folder**. |

### Updates

When there is a newer version, a bar offers **Update and restart**. Updates are signed, and the app checks the signature before installing. On Linux only the AppImage updates itself.

Updating from 0.4 to 0.5: open your folder once more after updating.

To report a security problem, use GitHub's private reporting: **[Report a vulnerability](https://github.com/nicholas-owen/markdown-flow/security/advisories/new)**.
