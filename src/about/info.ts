import pkg from "../../package.json";

/**
 * Content of the About panel. Edit this file to change what it says.
 * Optional fields (links, licence, contact) simply don't show until they are filled in.
 */
export const APP = {
  name: "markdown-flow",
  version: pkg.version,
  tagline: "A fast, local-first visual Markdown editor.",
  year: 2026,
  /** The app's own licence. */
  licence: "AGPL-3.0",
};

export const AUTHOR = {
  name: "Nicholas Owen",
  /** Shown as "Created by <name>". */
  role: "Created by",
};

/** Your links: website, repository, support, ... Each needs a full https:// address. */
export const LINKS: { label: string; url: string; icon?: "github" }[] = [
  { label: "Feature guide", url: "https://nicholas-owen.github.io/markdown-flow/#guide" },
  { label: "Source code on GitHub", url: "https://github.com/nicholas-owen/markdown-flow", icon: "github" },
];

export interface Credit {
  name: string;
  what: string;
  /** Full licence name, shown on hover. */
  licence: string;
  /** Short form for the compact list. */
  short: string;
  url: string;
}

/** Open-source projects the app is built on. */
export const CREDITS: Credit[] = [
  { name: "Tauri", what: "Desktop app framework", licence: "MIT or Apache-2.0", short: "MIT / Apache-2.0", url: "https://tauri.app" },
  { name: "React", what: "User interface", licence: "MIT", short: "MIT", url: "https://react.dev" },
  { name: "Milkdown", what: "Visual Markdown editor", licence: "MIT", short: "MIT", url: "https://milkdown.dev" },
  { name: "ProseMirror", what: "Editing engine behind Milkdown", licence: "MIT", short: "MIT", url: "https://prosemirror.net" },
  { name: "CodeMirror", what: "Source editor", licence: "MIT", short: "MIT", url: "https://codemirror.net" },
  { name: "KaTeX", what: "Maths rendering", licence: "MIT", short: "MIT", url: "https://katex.org" },
  { name: "Mermaid", what: "Diagrams", licence: "MIT", short: "MIT", url: "https://mermaid.js.org" },
  { name: "Vite", what: "Build tooling", licence: "MIT", short: "MIT", url: "https://vitejs.dev" },
  { name: "Spellbook", what: "Spelling checker", licence: "Mozilla Public License 2.0", short: "MPL 2.0", url: "https://github.com/helix-editor/spellbook" },
  { name: "SCOWL", what: "English dictionaries, copyright 2000-2018 Kevin Atkinson", licence: "MIT and BSD", short: "MIT / BSD", url: "http://wordlist.aspell.net" },
  { name: "Inter", what: "Interface typeface", licence: "SIL Open Font Licence 1.1", short: "OFL 1.1", url: "https://rsms.me/inter/" },
  { name: "Newsreader", what: "Focus mode typeface", licence: "SIL Open Font Licence 1.1", short: "OFL 1.1", url: "https://fonts.google.com/specimen/Newsreader" },
  { name: "Font Awesome Free", what: "Icons in diagrams", licence: "Creative Commons Attribution 4.0", short: "CC BY 4.0", url: "https://fontawesome.com" },
  { name: "Tabler Icons", what: "GitHub icon", licence: "MIT", short: "MIT", url: "https://tabler.io/icons" },
  { name: "JetBrains Mono", what: "Code typeface", licence: "SIL Open Font Licence 1.1", short: "OFL 1.1", url: "https://www.jetbrains.com/lp/mono/" },
];
