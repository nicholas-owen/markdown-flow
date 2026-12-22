/** Underlines misspelt words in the Source editor, leaving Markdown's own marks and code alone. */
import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { StateEffect, type EditorState, type Text } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";
import { linksInLine } from "../links/wikiLinks";
import { splitFrontMatter } from "../properties/frontMatter";
import { isMisspelt, onSpellingChange, spellingOn, type SpellingHit } from "./spelling";
import { CODE, GAP, without, wordsIn, type Word } from "./words";

/** Parts of the Markdown tree that are not writing. */
const SKIP = new Set([
  "FencedCode", "CodeBlock", "InlineCode", "URL", "Autolink", "LinkReference", "LinkLabel", "Entity", "TaskMarker",
  "HTMLBlock", "HTMLTag", "Comment", "CommentBlock", "ProcessingInstruction", "ProcessingInstructionBlock",
]);
/** `$a^2$`, but not a price such as $5 or $10. */
const INLINE_MATH = /\$[^\s$](?:[^$\n]*[^\s$])?\$/g;

interface Span { from: number; to: number }

const cache = new WeakMap<Text, Span[]>();
/** Front matter and `$$` blocks, which the Markdown tree does not know about. */
export function otherBlocks(doc: Text): Span[] {
  const had = cache.get(doc);
  if (had) return had;
  const out: Span[] = [];
  const front = splitFrontMatter(doc.toString()).raw.length;
  if (front) out.push({ from: 0, to: front });
  let pos = 0, fence: string | null = null, maths = -1;
  for (const line of doc.iterLines()) {
    const start = pos;
    pos += line.length + 1;
    if (start < front) continue;
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (maths < 0 && fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; continue; }
    if (maths < 0 && f) { fence = f[1]; continue; }
    const dollars = line.trim();
    if (maths >= 0) {
      if (dollars.endsWith("$$")) { out.push({ from: maths, to: start + line.length }); maths = -1; }
    } else if (dollars.startsWith("$$") && !(dollars.length > 2 && dollars.slice(2).includes("$$"))) maths = start;
  }
  if (maths >= 0) out.push({ from: maths, to: doc.length });
  cache.set(doc, out);
  return out;
}

/** The words of writing between two positions, which are taken out to whole lines. */
export function sourceWords(state: EditorState, from: number, to: number): Word[] {
  const tree = syntaxTree(state);
  from = state.doc.lineAt(from).from;
  to = state.doc.lineAt(to).to;
  // Text not read yet might be code. The editor redraws when it has been.
  if (tree.length < to) to = Math.max(from, state.doc.lineAt(tree.length).from);
  let text = state.sliceDoc(from, to);
  const blank = (a: number, b: number, mark = GAP) => {
    a = Math.max(a, from) - from;
    b = Math.min(b, to) - from;
    if (b > a) text = text.slice(0, a) + text.slice(a, b).replace(/[^\n]/g, mark) + text.slice(b);
  };
  tree.iterate({ from, to, enter(n) { if (SKIP.has(n.name)) { blank(n.from, n.to, n.name === "InlineCode" ? CODE : GAP); return false; } } });
  for (const s of otherBlocks(state.doc)) blank(s.from, s.to);
  text = without(text, INLINE_MATH);
  let at = 0;
  for (const line of text.split("\n")) {
    for (const l of linksInLine(line)) blank(from + at + l.from, from + at + l.to);
    at += line.length + 1;
  }
  return wordsIn(text).map((w) => ({ word: w.word, from: from + w.from, to: from + w.to }));
}

const redraw = StateEffect.define<null>();
const mark = Decoration.mark({ class: "misspelt" });

class Spelling {
  marks: DecorationSet;
  /** The cursor, while a word is being typed there: that word is left alone until it is done. */
  private typing: number | null = null;
  private stop: () => void;

  constructor(view: EditorView) {
    this.marks = this.build(view);
    this.stop = onSpellingChange(() => view.dispatch({ effects: redraw.of(null) }));
  }

  update(u: ViewUpdate) {
    const { main } = u.state.selection;
    const head = main.empty && u.view.hasFocus ? main.head : null;
    const typing = u.docChanged ? head : head === this.typing ? this.typing : null;
    const moved = typing !== this.typing;
    this.typing = typing;
    if (u.docChanged || u.viewportChanged || moved || syntaxTree(u.startState) !== syntaxTree(u.state)
      || u.transactions.some((t) => t.effects.some((e) => e.is(redraw)))) this.marks = this.build(u.view);
  }

  destroy() { this.stop(); }

  private build(view: EditorView): DecorationSet {
    if (!spellingOn()) return Decoration.none;
    const at = this.typing;
    const ranges = [];
    let done = -1; // two visible stretches can share a line
    for (const { from, to } of view.visibleRanges) {
      for (const w of sourceWords(view.state, from, to)) {
        if (w.from < done) continue;
        done = w.to;
        if (at !== null && w.from <= at && at <= w.to) continue;
        if (isMisspelt(w.word)) ranges.push(mark.range(w.from, w.to));
      }
    }
    return Decoration.set(ranges);
  }
}

export const sourceSpelling = ViewPlugin.fromClass(Spelling, { decorations: (s) => s.marks });

function hit(view: EditorView, word: string, from: number, to: number): SpellingHit {
  return {
    word,
    replace(text) {
      if (view.state.sliceDoc(from, to) === word) {
        view.dispatch({
          changes: { from, to, insert: text },
          selection: { anchor: from + text.length },
          annotations: isolateHistory.of("full"),
          userEvent: "input.replace",
        });
      }
      view.focus();
    },
    focus: () => view.focus(),
  };
}

/** The underlined word at a position. */
export function sourceHitAt(view: EditorView, pos: number): SpellingHit | null {
  let found: SpellingHit | null = null;
  view.plugin(sourceSpelling)?.marks.between(pos, pos, (from, to) => {
    found = hit(view, view.state.sliceDoc(from, to), from, to);
    return false;
  });
  return found;
}

/** The word the cursor is in or beside, right or wrong, and where it starts. */
export function sourceWordAtCursor(view: EditorView): (SpellingHit & { from: number }) | null {
  const { head } = view.state.selection.main;
  const w = sourceWords(view.state, head, head).find((x) => x.from <= head && head <= x.to);
  return w ? { ...hit(view, w.word, w.from, w.to), from: w.from } : null;
}
