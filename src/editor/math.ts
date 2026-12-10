// Loaded on demand by the visual editor; importing here keeps KaTeX out of the main bundle.
//
// Maths nodes for Milkdown: `$inline$` and `$$` blocks, read and written by remark-math and
// drawn by KaTeX. Adapted from @milkdown/plugin-math 7.5.9, which is no longer maintained:
//
//   The MIT License (MIT)
//   Copyright (c) 2020-present Mirone
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this
//   software and associated documentation files (the "Software"), to deal in the Software
//   without restriction, including without limitation the rights to use, copy, modify, merge,
//   publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons
//   to whom the Software is furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all copies or
//   substantial portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
//   INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
//   PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
//   FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
//   OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
//   DEALINGS IN THE SOFTWARE.
//
// Changes from the original: KaTeX always gets KATEX_OPTIONS (there is no settings slot to
// change them), the package's meta labels and its exception helper are left out, and it uses
// the app's own copy of Milkdown through @milkdown/kit.
import "katex/dist/katex.min.css";
import katex, { type KatexOptions } from "katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { nodeRule } from "@milkdown/kit/prose";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { Fragment } from "@milkdown/kit/prose/model";
import { $inputRule, $nodeSchema, $remark } from "@milkdown/kit/utils";
import { dollarsBackToText } from "./dollarFix";
import { setDollarCheck } from "./markdownStyle";

/**
 * Reads Markdown the way the visual editor does for `$`: GitHub tables and the like, maths,
 * then prices back to text. Used to check that a `$` can be written bare (markdownStyle.ts).
 */
const reader = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

interface MdNode { type: string; value?: string; children?: MdNode[] }

/**
 * Whether `written` reads back as the single text `value`. Letters are put on both sides so
 * the text is read mid-paragraph, with its own spaces kept, as it sits in the note.
 */
function readsBackAs(written: string, value: string): boolean {
  const tree = reader.parse(`x${written}x`) as MdNode;
  dollarsBackToText(tree as never);
  const [para] = tree.children ?? [];
  if (tree.children?.length !== 1 || para.type !== "paragraph") return false;
  const parts = para.children ?? [];
  // Neighbouring text pieces count as one: "$" put back as text may sit beside other text.
  return parts.every((p) => p.type === "text") && parts.map((p) => p.value).join("") === `x${value}x`;
}

setDollarCheck(readsBackAs);

/**
 * KaTeX options for maths in the visual editor. KaTeX's default throws on any mistake, such as
 * an unknown command or a missing brace. The throw happened while ProseMirror drew the note, so
 * one typo left the whole visual view empty. With `throwOnError: false` the mistake is shown in
 * red instead, as exports already do. `trust` stays off (no `\href`, `\url` or
 * `\includegraphics`) and the expansion limits stay at KaTeX's defaults.
 */
export const KATEX_OPTIONS: KatexOptions = { throwOnError: false, trust: false };

const MATH_INLINE = "math_inline";
const MATH_BLOCK = "math_block";

/** Reads `$…$` and `$$…$$` into `inlineMath` and `math` nodes, and writes them back. */
const remarkMathPlugin = $remark("remarkMath", () => remarkMath);

/** `$a^2 + b^2 = c^2$` */
const mathInlineSchema = $nodeSchema(MATH_INLINE, () => ({
  group: "inline",
  content: "text*",
  inline: true,
  atom: true,
  parseDOM: [
    {
      tag: `span[data-type="${MATH_INLINE}"]`,
      getContent: (dom, schema) =>
        Fragment.from(schema.text(dom instanceof HTMLElement ? (dom.dataset.value ?? "") : "")),
    },
  ],
  toDOM: (node) => {
    const code = node.textContent;
    const dom = document.createElement("span");
    dom.dataset.type = MATH_INLINE;
    dom.dataset.value = code;
    katex.render(code, dom, KATEX_OPTIONS);
    return dom;
  },
  parseMarkdown: {
    match: (node) => node.type === "inlineMath",
    runner: (state, node, type) => {
      state.openNode(type).addText(node.value as string).closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === MATH_INLINE,
    runner: (state, node) => {
      state.addNode("inlineMath", undefined, node.textContent);
    },
  },
}));

/** Typing `$E=mc^2$` makes an inline formula. */
const mathInlineInputRule = $inputRule((ctx) =>
  nodeRule(/(?:\$)([^$]+)(?:\$)$/, mathInlineSchema.type(ctx), {
    beforeDispatch: ({ tr, match, start }) => {
      tr.insertText(match[1] ?? "", start + 1);
    },
  }),
);

/** `$$` on its own line, the formula, then `$$`. */
const mathBlockSchema = $nodeSchema(MATH_BLOCK, () => ({
  content: "text*",
  group: "block",
  marks: "",
  defining: true,
  atom: true,
  isolating: true,
  attrs: { value: { default: "" } },
  parseDOM: [
    {
      tag: `div[data-type="${MATH_BLOCK}"]`,
      preserveWhitespace: "full" as const,
      getAttrs: (dom) => ({ value: dom instanceof HTMLElement ? (dom.dataset.value ?? "") : "" }),
    },
  ],
  toDOM: (node) => {
    const code = node.attrs.value as string;
    const dom = document.createElement("div");
    dom.dataset.type = MATH_BLOCK;
    dom.dataset.value = code;
    katex.render(code, dom, KATEX_OPTIONS);
    return dom;
  },
  parseMarkdown: {
    match: ({ type }) => type === "math",
    runner: (state, node, type) => {
      state.addNode(type, { value: node.value as string });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === MATH_BLOCK,
    runner: (state, node) => {
      state.addNode("math", undefined, node.attrs.value as string);
    },
  },
}));

/** Typing `$$` and a space starts a formula block. */
const mathBlockInputRule = $inputRule(
  (ctx) =>
    new InputRule(/^\$\$\s$/, (state, _match, start, end) => {
      const $start = state.doc.resolve(start);
      const type = mathBlockSchema.type(ctx);
      if (!$start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), type)) return null;
      return state.tr.delete(start, end).setBlockType(start, start, type);
    }),
);

/** Turns `$5 and $10` back into text after remark-math, so prices are not formulas. */
const prices = $remark("dollarsBackToText", () => () => (tree) => dollarsBackToText(tree as never));

export const plugins = [
  remarkMathPlugin,
  mathInlineSchema,
  mathBlockSchema,
  mathBlockInputRule,
  mathInlineInputRule,
  prices,
].flat();
