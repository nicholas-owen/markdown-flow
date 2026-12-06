import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { EditorView } from "@milkdown/kit/prose/view";
import { linksInLine } from "../links/wikiLinks";

/** What the editor needs from the app to treat `[[links]]` as links. */
export interface WikiLinkHandlers {
  /** Opens the note a link points to. */
  open: (target: string, heading: string | null) => void;
  /** Whether a note with this name exists (links to nothing are drawn dimmer). */
  exists: (target: string) => boolean;
}

let handlers: WikiLinkHandlers | null = null;
/** Bumped to make open editors redraw their links, e.g. when the folder's file list changes. */
let version = 0;

export function setWikiLinkHandlers(h: WikiLinkHandlers | null) { handlers = h; }

/** Asks an editor to redraw its links. */
export function refreshWikiLinks(view: EditorView) {
  version++;
  view.dispatch(view.state.tr.setMeta(key, version));
}

const key = new PluginKey("wikiLinks");

/**
 * Draws `[[note]]` in the visual editor as a link, and opens it on Ctrl+click (Cmd+click on
 * macOS). The text itself stays ordinary text, so it is edited and saved exactly as typed.
 */
export const wikiLinks = $prose(
  () =>
    new Plugin({
      key,
      state: {
        init: (_c, state) => build(state.doc),
        apply: (tr, old) => (tr.docChanged || tr.getMeta(key) !== undefined ? build(tr.doc) : old.map(tr.mapping, tr.doc)),
      },
      props: {
        decorations: (state) => key.getState(state),
        handleDOMEvents: {
          click(_view, event) {
            if (!(event.ctrlKey || event.metaKey) || !handlers) return false;
            const el = (event.target as HTMLElement | null)?.closest<HTMLElement>(".wikilink");
            if (!el) return false;
            event.preventDefault();
            handlers.open(el.dataset.target ?? "", el.dataset.heading || null);
            return true;
          },
        },
      },
    }),
);

function build(doc: Parameters<typeof DecorationSet.create>[0]): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos, parent) => {
    if (!node.isText || !node.text || parent?.type.name === "code_block") return;
    if (node.marks.some((m) => m.type.name === "inlineCode" || m.type.name === "code_inline")) return;
    for (const l of linksInLine(node.text)) {
      const missing = l.target && handlers ? !handlers.exists(l.target) : false;
      out.push(Decoration.inline(pos + l.from, pos + l.to, {
        class: "wikilink" + (missing ? " missing" : ""),
        "data-target": l.target,
        "data-heading": l.heading ?? "",
        title: handlers ? "Ctrl+click to open" : "",
      }));
    }
  });
  return DecorationSet.create(doc, out);
}
