/**
 * What the Visual editor's floating toolbar can do to the selected text, written against the
 * editor's document so it can be tested without the toolbar.
 */
import { lift, setBlockType, toggleMark, wrapIn } from "@milkdown/kit/prose/commands";
import { liftListItem, wrapInList } from "@milkdown/kit/prose/schema-list";
import { Selection, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";

export type MarkName = "strong" | "emphasis" | "strike_through" | "inlineCode";
export type ListName = "bullet_list" | "ordered_list";
/** 0 is ordinary text; 1 to 3 are heading levels. */
export type Level = 0 | 1 | 2 | 3;

export interface Formats {
  marks: Set<MarkName>;
  /** Null for anything else, such as a smaller heading or a table cell. */
  level: Level | null;
  list: ListName | null;
  quote: boolean;
  /** Table cells take bold and the like, but not headings, lists or quotes. */
  inTable: boolean;
}

const MARKS: MarkName[] = ["strong", "emphasis", "strike_through", "inlineCode"];

/** The names of the nodes around the start of the selection, innermost first, with their positions. */
function around(state: EditorState): { name: string; pos: number }[] {
  const { $from } = state.selection;
  const out: { name: string; pos: number }[] = [];
  for (let d = $from.depth; d > 0; d--) out.push({ name: $from.node(d).type.name, pos: $from.before(d) });
  return out;
}

export function formatsAt(state: EditorState): Formats {
  const { from, to, $from } = state.selection;
  const nodes = around(state);
  const inTable = nodes.some((n) => n.name === "table");
  const block = $from.parent;
  let level: Level | null = null;
  if (block.type.name === "paragraph" && !inTable) level = 0;
  else if (block.type.name === "heading" && block.attrs.level <= 3) level = block.attrs.level as Level;
  return {
    marks: new Set(MARKS.filter((m) => state.schema.marks[m] && state.doc.rangeHasMark(from, to, state.schema.marks[m]))),
    level,
    list: (nodes.find((n) => n.name === "bullet_list" || n.name === "ordered_list")?.name as ListName) ?? null,
    quote: nodes.some((n) => n.name === "blockquote"),
    inTable,
  };
}

/** Whether there is selected text that formatting could apply to. */
export function hasFormattableSelection(state: EditorState): boolean {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || sel.empty) return false;
  if (sel.$from.parent.type.spec.code && sel.$from.sameParent(sel.$to)) return false;
  return state.doc.textBetween(sel.from, sel.to).trim() !== "";
}

export function toggleInline(view: EditorView, mark: MarkName): void {
  toggleMark(view.state.schema.marks[mark])(view.state, view.dispatch);
}

export function setLevel(view: EditorView, level: Level): void {
  const { nodes } = view.state.schema;
  const command = level === 0 ? setBlockType(nodes.paragraph) : setBlockType(nodes.heading, { level });
  command(view.state, view.dispatch);
}

/** Puts the text in this kind of list, changes the other kind into it, or takes it back out. */
export function toggleList(view: EditorView, list: ListName): void {
  const { schema } = view.state;
  const current = formatsAt(view.state);
  if (current.list === list) {
    liftListItem(schema.nodes.list_item)(view.state, view.dispatch);
    return;
  }
  if (current.list) {
    const found = around(view.state).find((n) => n.name === current.list)!;
    const tr = view.state.tr.setNodeMarkup(found.pos, schema.nodes[list]);
    // Each item remembers its kind too; left alone, the editor would change the list back.
    const ordered = list === "ordered_list";
    tr.doc.nodeAt(found.pos)!.forEach((item, offset, i) => {
      tr.setNodeMarkup(found.pos + 1 + offset, undefined, {
        ...item.attrs,
        listType: ordered ? "ordered" : "bullet",
        label: ordered ? `${i + 1}.` : "•",
      });
    });
    view.dispatch(tr);
    return;
  }
  // A heading cannot start a list item, so it becomes ordinary text first.
  if (current.level) setLevel(view, 0);
  wrapInList(schema.nodes[list])(view.state, view.dispatch);
}

export function toggleQuote(view: EditorView): void {
  if (formatsAt(view.state).quote) lift(view.state, view.dispatch);
  else wrapIn(view.state.schema.nodes.blockquote)(view.state, view.dispatch);
}

/** Whether the cursor sits on an empty line of ordinary text, where something can be inserted. */
export function onEmptyLine(state: EditorState): boolean {
  const { empty, $from } = state.selection;
  return empty && $from.depth === 1 && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0;
}

export type Insert = "table" | "divider" | "code";

/** Puts a table, divider or code block on the empty line, leaving the cursor ready to carry on. */
export function insertBlock(view: EditorView, what: Insert): void {
  const { state } = view;
  if (!onEmptyLine(state)) return;
  const { nodes } = state.schema;
  const { $from } = state.selection;
  const start = $from.before();

  if (what === "code") {
    setBlockType(nodes.code_block)(state, view.dispatch);
    return;
  }

  let node;
  if (what === "divider") node = nodes.hr.create();
  else {
    // Three columns: a heading row and two rows to fill in.
    const cells = (type: "table_header" | "table_cell") =>
      [0, 1, 2].map(() => nodes[type].createAndFill()!);
    node = nodes.table.create(null, [
      nodes.table_header_row.create(null, cells("table_header")),
      nodes.table_row.create(null, cells("table_cell")),
      nodes.table_row.create(null, cells("table_cell")),
    ]);
  }
  // At the end of the document the empty line stays below, to carry on typing. Elsewhere what is
  // inserted takes its place: a leftover empty line would be written into the file as "<br />".
  const end = $from.after();
  const tr = end === state.doc.content.size ? state.tr.insert(start, node) : state.tr.replaceWith(start, end, node);
  const inside = what === "table" ? start + 1 : start + node.nodeSize;
  tr.setSelection(Selection.findFrom(tr.doc.resolve(inside), 1, true)!);
  view.dispatch(tr.scrollIntoView());
}
