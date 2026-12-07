import type { Editor } from "@milkdown/kit/core";
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorState } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { lift } from "@milkdown/kit/prose/commands";
import { callCommand } from "@milkdown/kit/utils";
import {
  createCodeBlockCommand,
  insertHrCommand,
  liftListItemCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleStrongCommand,
  turnIntoTextCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
} from "@milkdown/kit/preset/commonmark";
import { toggleStrikethroughCommand } from "@milkdown/kit/preset/gfm";

/**
 * Formatting for the visual editor: the toolbar above it and the "Format" commands in the
 * palette. Each one runs a command the editor already has (the same ones its keyboard
 * shortcuts run), so the Markdown it writes is exactly what typing the shortcut would write.
 */
export type FormatId =
  | "paragraph" | "h1" | "h2" | "h3"
  | "bold" | "italic" | "strike" | "code"
  | "bullet" | "ordered" | "quote" | "codeBlock" | "rule";

export interface FormatAction {
  id: FormatId;
  /** Text on the toolbar button. */
  label: string;
  /** Name in tooltips and the command palette. */
  title: string;
  /** The editor's own shortcut (see keys.ts for the notation). The editor handles it, not the app. */
  keys?: string;
  /** Buttons are drawn in groups with a divider between them. */
  group: "block" | "inline" | "insert";
}

export const FORMATS: FormatAction[] = [
  { id: "paragraph", label: "¶", title: "Normal text", keys: "Mod+Alt+0", group: "block" },
  { id: "h1", label: "H1", title: "Heading 1", keys: "Mod+Alt+1", group: "block" },
  { id: "h2", label: "H2", title: "Heading 2", keys: "Mod+Alt+2", group: "block" },
  { id: "h3", label: "H3", title: "Heading 3", keys: "Mod+Alt+3", group: "block" },
  { id: "bold", label: "B", title: "Bold", keys: "Mod+B", group: "inline" },
  { id: "italic", label: "I", title: "Italic", keys: "Mod+I", group: "inline" },
  { id: "strike", label: "S", title: "Strikethrough", keys: "Mod+Alt+X", group: "inline" },
  { id: "code", label: "</>", title: "Inline code", keys: "Mod+E", group: "inline" },
  { id: "bullet", label: "•", title: "Bulleted list", keys: "Mod+Alt+8", group: "insert" },
  { id: "ordered", label: "1.", title: "Numbered list", keys: "Mod+Alt+7", group: "insert" },
  { id: "quote", label: "❝", title: "Quote", keys: "Mod+Shift+B", group: "insert" },
  { id: "codeBlock", label: "{ }", title: "Code block", keys: "Mod+Alt+C", group: "insert" },
  { id: "rule", label: "—", title: "Horizontal rule", group: "insert" },
];

const HEADING: Partial<Record<FormatId, number>> = { h1: 1, h2: 2, h3: 3 };
const MARK: Partial<Record<FormatId, string>> = { bold: "strong", italic: "emphasis", strike: "strike_through", code: "inlineCode" };
const LIST: Partial<Record<FormatId, string>> = { bullet: "bullet_list", ordered: "ordered_list" };

/** Names of the nodes around the cursor, innermost first. */
function ancestors(state: EditorState): string[] {
  const { $from } = state.selection;
  const names: string[] = [];
  for (let d = $from.depth; d > 0; d--) names.push($from.node(d).type.name);
  return names;
}

/** The formats that apply where the cursor is, for showing toolbar buttons as pressed. */
export function activeFormats(state: EditorState): Set<FormatId> {
  const on = new Set<FormatId>();
  const { $from, from, to, empty } = state.selection;
  const block = $from.parent;
  if (block.type.name === "heading") {
    const id = (Object.keys(HEADING) as FormatId[]).find((k) => HEADING[k] === block.attrs.level);
    if (id) on.add(id);
  } else if (block.type.name === "paragraph") on.add("paragraph");
  else if (block.type.name === "code_block") on.add("codeBlock");

  for (const id of Object.keys(MARK) as FormatId[]) {
    const type = state.schema.marks[MARK[id]!];
    if (!type) continue;
    const has = empty ? !!type.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, type);
    if (has) on.add(id);
  }

  const around = ancestors(state);
  const list = around.find((n) => n === "bullet_list" || n === "ordered_list");
  if (list === "bullet_list") on.add("bullet");
  if (list === "ordered_list") on.add("ordered");
  if (around.includes("blockquote")) on.add("quote");
  return on;
}

/** Turn the innermost list around the cursor into the other kind (bulleted or numbered). */
function switchList(view: EditorView, to: string) {
  const { $from } = view.state.selection;
  const type = view.state.schema.nodes[to];
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name;
    if (name === "bullet_list" || name === "ordered_list") {
      view.dispatch(view.state.tr.setNodeMarkup($from.before(d), type));
      return;
    }
  }
}

/**
 * Apply a format at the cursor. Pressing a block format that is already on turns it off
 * (a heading back to normal text, a list item or quote back out of it), as in word processors.
 */
export function applyFormat(editor: Editor, id: FormatId): void {
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  const on = activeFormats(view.state);
  const run = (cmd: Parameters<typeof callCommand>[0], payload?: unknown) => editor.action(callCommand(cmd, payload));

  const level = HEADING[id];
  if (level) run(on.has(id) ? turnIntoTextCommand.key : wrapInHeadingCommand.key, level);
  else if (id === "paragraph") run(turnIntoTextCommand.key);
  else if (id === "bold") run(toggleStrongCommand.key);
  else if (id === "italic") run(toggleEmphasisCommand.key);
  else if (id === "strike") run(toggleStrikethroughCommand.key);
  else if (id === "code") run(toggleInlineCodeCommand.key);
  else if (LIST[id]) {
    const other = id === "bullet" ? "ordered" : "bullet";
    if (on.has(id)) run(liftListItemCommand.key);
    else if (on.has(other)) switchList(view, LIST[id]!);
    else run(id === "bullet" ? wrapInBulletListCommand.key : wrapInOrderedListCommand.key);
  } else if (id === "quote") {
    if (on.has("quote")) lift(view.state, view.dispatch);
    else run(wrapInBlockquoteCommand.key);
  } else if (id === "codeBlock") run(on.has("codeBlock") ? turnIntoTextCommand.key : createCodeBlockCommand.key);
  else if (id === "rule") run(insertHrCommand.key);

  view.focus();
}
