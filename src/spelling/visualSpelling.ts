/** Underlines misspelt words in the Visual editor. */
import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { linksInLine } from "../links/wikiLinks";
import { isMisspelt, onSpellingChange, spellingOn, systemSpelling, type SpellingHit } from "./spelling";
import { CODE, GAP, wordsIn, type Word } from "./words";

interface Spelling {
  /** The cursor, while a word is being typed there: that word is left alone until it is done. */
  typing: number | null;
  marks: DecorationSet;
}
const key = new PluginKey<Spelling>("mf-spelling");

/** Words by block. A block that is edited becomes a new object, so these never go stale. */
const cache = new WeakMap<Node, Word[]>();

/** The words of one paragraph, heading or cell. A word may be partly bold or italic. */
export function blockWords(block: Node): Word[] {
  const had = cache.get(block);
  if (had) return had;
  let text = "";
  block.forEach((child) => {
    const code = child.marks.some((m) => m.type.name === "inlineCode" || m.type.name === "code_inline");
    text += child.isText && !code ? child.text! : (code ? CODE : GAP).repeat(child.nodeSize);
  });
  for (const l of linksInLine(text)) text = text.slice(0, l.from) + GAP.repeat(l.to - l.from) + text.slice(l.to);
  const words = wordsIn(text);
  cache.set(block, words);
  return words;
}

/** Blocks of writing: not code, maths or diagrams. */
const isWriting = (node: Node) => node.isTextblock && !node.isAtom && !node.type.spec.code;

function marksFor(doc: Node, typing: number | null): DecorationSet {
  if (!spellingOn()) return DecorationSet.empty;
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return !node.isAtom;
    if (!isWriting(node)) return false;
    for (const w of blockWords(node)) {
      const from = pos + 1 + w.from, to = pos + 1 + w.to;
      if (typing !== null && from <= typing && typing <= to) continue;
      if (isMisspelt(w.word)) out.push(Decoration.inline(from, to, { class: "misspelt" }));
    }
    return false;
  });
  return DecorationSet.create(doc, out);
}

export const visualSpellingPlugin = () => {
  // Text can also change from the Source pane; only a change made here is typing.
  let editor: EditorView | null = null;
  return new Plugin<Spelling>({
    key,
    state: {
      init: (_config, state) => ({ typing: null, marks: marksFor(state.doc, null) }),
      apply(tr, old) {
        const head = tr.selection.empty && editor?.hasFocus() ? tr.selection.head : null;
        const typing = tr.docChanged ? head : head === old.typing ? old.typing : null;
        if (!tr.docChanged && typing === old.typing && !tr.getMeta(key)) return old;
        return { typing, marks: marksFor(tr.doc, typing) };
      },
    },
    props: {
      decorations: (state) => key.getState(state)?.marks,
      attributes: () => ({ spellcheck: systemSpelling() ? "true" : "false" }),
    },
    view(view) {
      editor = view;
      let later: ReturnType<typeof setTimeout> | undefined;
      const redraw = () => {
        clearTimeout(later);
        // Redrawing would break off a character being composed (accents, Chinese and Japanese).
        if (view.composing) later = setTimeout(redraw, 300);
        else view.dispatch(view.state.tr.setMeta(key, true));
      };
      const stop = onSpellingChange(redraw);
      return { destroy() { stop(); clearTimeout(later); if (editor === view) editor = null; } };
    },
  });
};

function hit(view: EditorView, word: string, from: number, to: number): SpellingHit {
  return {
    word,
    replace(text) {
      const { state } = view;
      if (to <= state.doc.content.size && state.doc.textBetween(from, to) === word) {
        const tr = closeHistory(state.tr).insertText(text, from, to);
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + text.length)));
      }
      view.focus();
    },
    focus: () => view.focus(),
  };
}

/** The underlined word at a position. */
export function visualHitAt(view: EditorView, pos: number): SpellingHit | null {
  const mark = key.getState(view.state)?.marks.find(pos, pos)[0];
  return mark ? hit(view, view.state.doc.textBetween(mark.from, mark.to), mark.from, mark.to) : null;
}

/** The word the cursor is in or beside, right or wrong, and where it starts. */
export function visualWordAtCursor(view: EditorView): (SpellingHit & { from: number }) | null {
  const at = wordAt(view.state);
  return at && { ...hit(view, at.word, at.from, at.to), from: at.from };
}

function wordAt(state: EditorState): Word | null {
  const { $head } = state.selection;
  if (!isWriting($head.parent)) return null;
  const w = blockWords($head.parent).find((x) => x.from <= $head.parentOffset && $head.parentOffset <= x.to);
  return w ? { word: w.word, from: $head.start() + w.from, to: $head.start() + w.to } : null;
}
