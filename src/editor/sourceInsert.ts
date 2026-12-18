/** The Source editor's side of "insert": writes the Markdown for a table, diagram and so on. */
import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { DiagramType, FLOWCHART } from "./diagramTypes";
import { EMPTY_NOTE, EMPTY_NOTE_CURSOR } from "./notes";
import type { BlockInsert, Insert } from "./selectionFormat";

/** The Markdown to write, and which part of it to leave selected. */
function markdownFor(what: BlockInsert, atStart: boolean, diagram: DiagramType): { text: string; from: number; to: number } {
  const pick = (text: string, word: string) => ({ text, from: text.indexOf(word), to: text.indexOf(word) + word.length });
  if (what === "table") {
    const row = "|          |          |          |";
    return pick(`| Column 1 | Column 2 | Column 3 |\n| -------- | -------- | -------- |\n${row}\n${row}`, "Column 1");
  }
  if (what === "diagram") return pick(`\`\`\`mermaid\n${diagram.code}\n\`\`\``, diagram.pick);
  if (what === "code") return { text: "```\n\n```", from: 4, to: 4 };
  // "---" on the first line would start a front matter block.
  const text = atStart ? "***" : "---";
  return { text, from: text.length, to: text.length };
}

/**
 * An empty note with the cursor inside: after the selection, or at `pos`, past the end of any
 * word there. In code or front matter a comment would be part of it, so it goes on a line after.
 */
function insertSourceNote(view: EditorView, pos: number): void {
  const { state } = view;
  const doc = state.doc;
  const selection = state.selection.main;
  let at = selection.empty ? pos : selection.to;
  const tree = ensureSyntaxTree(state, doc.length, 200);
  let verbatim: { to: number } | null = null;
  for (let n = tree?.resolveInner(at, -1) ?? null; n; n = n.parent) {
    if (n.name === "FencedCode" || n.name === "CodeBlock") verbatim = n;
  }
  const front = /^---\n[\s\S]*?\n---(?=\n|$)/.exec(doc.toString());
  if (front && at <= front[0].length) verbatim = { to: front[0].length };

  let lead: string;
  let tail = "";
  if (verbatim) {
    at = doc.lineAt(verbatim.to).to;
    lead = "\n\n";
    // A blank line before whatever follows.
    const after = doc.sliceString(at, at + 2);
    if (after.length === 2 && after !== "\n\n") tail = "\n";
  } else {
    while (at < doc.length && /[\p{L}\p{N}]/u.test(doc.sliceString(at, at + 1))) at++;
    lead = at > doc.lineAt(at).from && !/\s/.test(doc.sliceString(at - 1, at)) ? " " : "";
  }
  const cursor = at + lead.length + EMPTY_NOTE_CURSOR;
  view.dispatch({
    changes: { from: at, insert: `${lead}${EMPTY_NOTE}${tail}` },
    selection: { anchor: cursor },
    scrollIntoView: true,
    userEvent: "input",
  });
  view.focus();
}

/**
 * Inserts at `pos`: on that line if it is blank, otherwise after the block it belongs to, so a
 * paragraph, list or code block is never split. A blank line is kept either side.
 */
export function insertMarkdown(view: EditorView, what: Insert, pos: number = view.state.selection.main.head, diagram: DiagramType = FLOWCHART): void {
  if (what === "note") { insertSourceNote(view, pos); return; }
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
  const md = markdownFor(what, !before, diagram);
  const start = from + lead.length;
  view.dispatch({
    changes: { from, to, insert: lead + md.text + tail },
    selection: { anchor: start + md.from, head: start + md.to },
    scrollIntoView: true,
    userEvent: "input",
  });
  view.focus();
}
