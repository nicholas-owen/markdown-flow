// Loaded on demand by the visual editor, so the highlighter and its grammars stay out of the
// main bundle until a document has a fenced code block with a language.
import { createLowlight } from "lowlight";
import { languages } from "./languages";
import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Node as PmNode } from "@milkdown/kit/prose/model";

const lowlight = createLowlight(languages);

export interface TokenRange {
  from: number;
  to: number;
  /** highlight.js class(es), e.g. "hljs-keyword". */
  cls: string;
}

interface HastNode {
  type: string;
  value?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
}

const MAX_CHARS = 60_000; // beyond this, leave a block unhighlighted rather than stall typing

/** The language word of a fence ("ts", "python title=x") reduced to its name, lower-case. */
export const languageName = (info: string) => info.trim().split(/[\s{]/)[0].toLowerCase();

/** Whether the highlighter knows this language (or an alias of it). */
export const isKnownLanguage = (info: string) => {
  const name = languageName(info);
  return !!name && lowlight.registered(name);
};

/** Token spans for `code` as ranges of character offsets. Unknown or empty language: none. */
export function highlightRanges(code: string, info: string): TokenRange[] {
  const name = languageName(info);
  if (!name || code.length > MAX_CHARS || !lowlight.registered(name)) return [];
  const tree = lowlight.highlight(name, code) as unknown as HastNode;
  const out: TokenRange[] = [];
  let offset = 0;
  const walk = (node: HastNode) => {
    for (const child of node.children ?? []) {
      if (child.type === "text") {
        offset += child.value?.length ?? 0;
      } else if (child.type === "element") {
        const start = offset;
        walk(child);
        const cls = child.properties?.className?.join(" ");
        if (cls && offset > start) out.push({ from: start, to: offset, cls });
      }
    }
  };
  walk(tree);
  return out;
}

const cache = new WeakMap<PmNode, TokenRange[]>();

/** Colours the text of every fenced code block in the visual editor. Touches no content. */
export const codeHighlight = $prose(
  () =>
    new Plugin({
      key: new PluginKey("codeHighlight"),
      props: {
        decorations(state) {
          const decorations: Decoration[] = [];
          state.doc.descendants((node, pos) => {
            if (node.type.name !== "code_block") return true;
            let ranges = cache.get(node);
            if (!ranges) {
              ranges = highlightRanges(node.textContent, String(node.attrs.language ?? ""));
              cache.set(node, ranges);
            }
            for (const r of ranges) decorations.push(Decoration.inline(pos + 1 + r.from, pos + 1 + r.to, { class: r.cls }));
            return false;
          });
          return decorations.length ? DecorationSet.create(state.doc, decorations) : null;
        },
      },
    }),
);

export const plugins = [codeHighlight];
