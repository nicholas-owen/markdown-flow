/** The Source editor's side of "insert": writes the Markdown for a table, diagram and so on. */
import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { Insert, STARTER_DIAGRAM } from "./selectionFormat";

/** The Markdown to write, and which part of it to leave selected. */
function markdownFor(what: Insert, atStart: boolean): { text: string; from: number; to: number } {
  const pick = (text: string, word: string) => ({ text, from: text.indexOf(word), to: text.indexOf(word) + word.length });
  if (what === "table") {
    const row = "|          |          |          |";
    return pick(`| Column 1 | Column 2 | Column 3 |\n| -------- | -------- | -------- |\n${row}\n${row}`, "Column 1");
  }
  if (what === "diagram") return pick(`\`\`\`mermaid\n${STARTER_DIAGRAM}\n\`\`\``, "Start");
  if (what === "code") return { text: "```\n\n```", from: 4, to: 4 };
  // "---" on the first line would start a front matter block.
  const text = atStart ? "***" : "---";
  return { text, from: text.length, to: text.length };
}

/**
 * Inserts at `pos`: on that line if it is blank, otherwise after the block it belongs to, so a
 * paragraph, list or code block is never split. A blank line is kept either side.
 */
export function insertMarkdown(view: EditorView, what: Insert, pos: number = view.state.selection.main.head): void {
  const { state } = view;
  const doc = state.doc;
  let from = pos, to = pos;
  const line = doc.lineAt(pos);
  let block: { from: number; to: number } | null = null;
  for (let n = ensureSyntaxTree(state, doc.length, 200)?.topNode.firstChild ?? null; n; n = n.nextSibling) {
    if (n.from <= line.to && n.to >= line.from) { block = n; break; }
  }
  if (block) from = to = doc.lineAt(block.to).to;
  else { from = line.from; to = line.to; }

  const before = doc.sliceString(0, from).replace(/[ \t]+$/, "");
  const after = doc.sliceString(to);
  const lead = !before ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const tail = !after ? "\n" : after === "\n" ? "" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const md = markdownFor(what, !before);
  const start = from + lead.length;
  view.dispatch({
    changes: { from, to, insert: lead + md.text + tail },
    selection: { anchor: start + md.from, head: start + md.to },
    scrollIntoView: true,
    userEvent: "input",
  });
  view.focus();
}
