/** A soft tint behind notes in the Source editor, so they stand out from the text. */
import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";

const mark = Decoration.mark({ class: "cm-note" });

function decorate(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  let done = -1;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        // A comment inside code is part of the code.
        if (node.name === "FencedCode" || node.name === "CodeBlock") return false;
        if ((node.name === "Comment" || node.name === "CommentBlock") && node.from > done) {
          // A line starting with a comment is one node to its end: tint only the comments.
          for (const m of view.state.sliceDoc(node.from, node.to).matchAll(/<!--[\s\S]*?(?:-->|$)/g)) {
            builder.add(node.from + m.index, node.from + m.index + m[0].length, mark);
          }
          done = node.to;
          return false;
        }
      },
    });
  }
  return builder.finish();
}

export const noteTint = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(u: ViewUpdate) {
      // The tree grows as long documents are parsed, without the text changing.
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = decorate(u.view);
    }
  },
  { decorations: (p) => p.decorations },
);
