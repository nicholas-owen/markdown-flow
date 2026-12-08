/**
 * What the Visual editor's floating toolbar can do to the selected text, written against the
 * editor's document so it can be tested without the toolbar.
 */
import { lift, setBlockType, toggleMark, wrapIn } from "@milkdown/kit/prose/commands";
import { liftListItem, wrapInList } from "@milkdown/kit/prose/schema-list";
import type { Node } from "@milkdown/kit/prose/model";
import { FLOWCHART } from "./diagramTypes";
import { Selection, TextSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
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

export type Insert = "table" | "diagram" | "code" | "divider" | "note";
/** A note goes among the text rather than between blocks, so the editors add it their own way. */
export type BlockInsert = Exclude<Insert, "note">;

/** What a new diagram starts as unless another type is chosen. */
export const STARTER_DIAGRAM = FLOWCHART.code;

function block(state: EditorState, what: BlockInsert, diagram: string): Node {
  const { nodes } = state.schema;
  if (what === "divider") return nodes.hr.create();
  if (what === "code") return nodes.code_block.create();
  if (what === "diagram") {
    // Until a document has its first diagram, the diagram drawing is not loaded: write the
    // code block, and the editor reloads around it.
    return nodes.diagram
      ? nodes.diagram.create({ value: diagram })
      : nodes.code_block.create({ language: "mermaid" }, state.schema.text(diagram));
  }
  // Three columns: a heading row and two rows to fill in.
  const cells = (type: "table_header" | "table_cell") => [0, 1, 2].map(() => nodes[type].createAndFill()!);
  return nodes.table.create(null, [
    nodes.table_header_row.create(null, cells("table_header")),
    nodes.table_row.create(null, cells("table_cell")),
    nodes.table_row.create(null, cells("table_cell")),
  ]);
}

/**
 * Puts a table, diagram, code block or divider at `pos`: on that line if it is empty, otherwise
 * after the block there. The cursor ends up ready to carry on.
 */
export function insertBlock(view: EditorView, what: BlockInsert, pos: number = view.state.selection.from, diagram = STARTER_DIAGRAM): void {
  const { state } = view;
  const $pos = state.doc.resolve(Math.max(0, Math.min(pos, state.doc.content.size)));
  // Positions around the top-level block at `pos`; between two blocks, both are `pos`.
  let from = $pos.pos, to = $pos.pos;
  if ($pos.depth) {
    from = $pos.before(1);
    to = $pos.after(1);
    const current = $pos.node(1);
    if (!(current.type.name === "paragraph" && current.content.size === 0)) from = to;
  }
  const node = block(state, what, diagram);
  const atEnd = to === state.doc.content.size;
  let tr: Transaction;
  if (from < to) {
    // On an empty line. At the end it stays below, to carry on typing; elsewhere it is replaced,
    // since a leftover empty line would be written into the file as "<br />".
    tr = atEnd ? state.tr.insert(from, node) : state.tr.replaceWith(from, to, node);
  } else {
    tr = state.tr.insert(from, node);
    if (from + node.nodeSize === tr.doc.content.size) tr.insert(tr.doc.content.size, state.schema.nodes.paragraph.create());
  }
  const inside = what === "table" || what === "code" ? from + 1 : from + node.nodeSize;
  const selection = Selection.findFrom(tr.doc.resolve(inside), 1, true);
  if (selection) tr.setSelection(selection);
  view.dispatch(tr.scrollIntoView());
}

/** The position to insert at for a click on the page. */
export function insertPosAt(view: EditorView, x: number, y: number): number {
  const hit = view.posAtCoords({ left: x, top: y });
  if (!hit) return view.state.doc.content.size;
  // A diagram is a single piece: insert after it rather than inside.
  const node = hit.inside >= 0 ? view.state.doc.nodeAt(hit.inside) : null;
  return node?.isAtom && node.isBlock ? hit.inside + node.nodeSize : hit.pos;
}
