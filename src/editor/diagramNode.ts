/**
 * The `diagram` node: a ```mermaid code block, kept as one unit in the visual editor and
 * written back as the same code block.
 *
 * Adapted from @milkdown/plugin-diagram 7.7.0 (MIT licence, Copyright (c) 2020-present Mirone).
 * That package also brought its own, older Mermaid (10.9.8), and called `mermaid.initialize`
 * every time the editor was built. Only the node is needed here: diagrams are drawn by the
 * app's own Mermaid in renderDiagram.ts, configured once, securely. So the node lives here,
 * and the package (with its second Mermaid) is gone.
 */
import { $command, $inputRule, $nodeSchema, $remark } from "@milkdown/kit/utils";
import { setBlockType } from "@milkdown/kit/prose/commands";
import { InputRule } from "@milkdown/kit/prose/inputrules";

interface MdNode { type: string; lang?: string | null; value?: string; children?: MdNode[] }

/** Turns every ```mermaid code block in the Markdown tree into a `diagram` node, in place. */
export function mermaidBlocksToDiagrams(tree: MdNode): void {
  const kids = tree.children;
  if (!kids) return;
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i];
    if (n.type === "code" && n.lang === "mermaid") kids[i] = { type: "diagram", value: n.value ?? "" };
    else mermaidBlocksToDiagrams(n);
  }
}

let counter = 0;
/** A short id for each diagram on the page. */
const newIdentity = () => `d${Date.now().toString(36)}${(counter++).toString(36)}`;

const ID = "diagram";

export const remarkDiagram = $remark("remarkMermaid", () => () => (tree: unknown) => mermaidBlocksToDiagrams(tree as MdNode));

export const diagramSchema = $nodeSchema(ID, () => ({
  content: "text*",
  group: "block",
  marks: "",
  defining: true,
  atom: true,
  isolating: true,
  attrs: {
    value: { default: "" },
    identity: { default: "" },
  },
  parseDOM: [
    {
      tag: `div[data-type="${ID}"]`,
      preserveWhitespace: "full",
      getAttrs: (dom) => {
        if (!(dom instanceof HTMLElement)) return false;
        return { value: dom.dataset.value ?? "", identity: dom.dataset.id ?? "" };
      },
    },
  ],
  toDOM: (node) => {
    // Plain text only; the node view (diagram.ts) draws the picture.
    const dom = document.createElement("div");
    dom.dataset.type = ID;
    dom.dataset.id = node.attrs.identity || newIdentity();
    dom.dataset.value = node.attrs.value;
    dom.textContent = node.attrs.value;
    return dom;
  },
  parseMarkdown: {
    match: ({ type }) => type === ID,
    runner: (state, node, type) => {
      state.addNode(type, { value: (node as { value?: string }).value ?? "", identity: newIdentity() });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === ID,
    runner: (state, node) => {
      state.addNode("code", undefined, node.attrs.value || "", { lang: "mermaid" });
    },
  },
}));

/** Typing ```mermaid at the start of a line makes a diagram. */
export const insertDiagramInputRule = $inputRule(
  (ctx) =>
    new InputRule(/^```mermaid$/, (state, _match, start, end) => {
      const type = diagramSchema.type(ctx);
      const $start = state.doc.resolve(start);
      if (!$start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), type)) return null;
      return state.tr.delete(start, end).setBlockType(start, start, type, { identity: newIdentity() });
    }),
);

export const insertDiagramCommand = $command("InsertDiagramCommand", (ctx) => () => setBlockType(diagramSchema.type(ctx), { identity: newIdentity() }));

/** Everything the editor needs for diagrams, except the node view. */
export const diagram = [remarkDiagram, diagramSchema, insertDiagramCommand, insertDiagramInputRule].flat();
