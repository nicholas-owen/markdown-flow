import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { defaultHandlers, type Handle } from "mdast-util-to-markdown";

/** `\[\[note]]` as the serializer would write it for the text "[[note]]". */
const ESCAPED_WIKI_LINK = /\\\[\\\[([^\]\n]+?)\]\]/g;

interface MdNode { type: string; value?: string; children?: MdNode[] }

/**
 * Whether `written`, read back as Markdown on its own, is the text `value` and nothing else.
 * Set by the maths support when it loads (it needs the maths reader); until then it is unset,
 * and no `$` is escaped anyway, because only the maths extension marks `$` as unsafe.
 */
let readsBackAs: ((written: string, value: string) => boolean) | null = null;

export function setDollarCheck(check: typeof readsBackAs) {
  readsBackAs = check;
}

/** Blocks whose text can hold a price written as a bare `$`. */
const PLAIN_PARENTS = new Set(["paragraph", "heading", "tableCell"]);

/** Stands in for `$` while the default handler escapes everything else. */
const PLACEHOLDER = "";

const hasDollar = (n: MdNode): boolean =>
  n.type === "inlineMath" || (n.value ?? "").includes("$") || (n.children ?? []).some(hasDollar);

/**
 * With maths on, the serializer writes every `$` in text as `\$`, so a visual edit turned
 * "costs $5" into "costs \$5" across the note. This writes the `$` bare when that cannot change
 * what the note means: the text sits directly in a paragraph, heading or table cell; nothing
 * else there has a `$` (so no pair can form across bold, links or formulas); there is no `$$`
 * (which can start a formula block); and the bare text reads back as exactly the same text.
 * Otherwise the `$` stays escaped, as before.
 */
function writeDollarsBare(node: MdNode, parent: MdNode | undefined, state: Parameters<Handle>[2], info: Parameters<Handle>[3]): string | null {
  const value = node.value ?? "";
  if (!readsBackAs || !value.includes("$") || value.includes("$$") || value.includes(PLACEHOLDER)) return null;
  if (!parent || !PLAIN_PARENTS.has(parent.type)) return null;
  if (parent.children?.some((c) => c !== node && hasDollar(c))) return null;
  const written = defaultHandlers
    .text({ type: "text", value: value.replaceAll("$", PLACEHOLDER) }, parent as never, state, info)
    .replaceAll(PLACEHOLDER, "$");
  return readsBackAs(written, value) ? written : null;
}

const text: Handle = (node, parent, state, info) =>
  (writeDollarsBare(node as MdNode, parent as MdNode | undefined, state, info) ?? defaultHandlers.text(node, parent, state, info))
    .replace(ESCAPED_WIKI_LINK, "[[$1]]");

/**
 * Pins the Markdown style the visual editor writes, so a visual edit changes as little
 * of the user's file as possible. Used by both the app and the round-trip tests.
 */
export function configureMarkdownStyle(ctx: Ctx) {
  ctx.update(remarkStringifyOptionsCtx, (prev) => ({
    ...prev,
    bullet: "-" as const,
    rule: "-" as const,
    emphasis: "*" as const,
    strong: "*" as const,
    fence: "`" as const,
    fences: true,
    listItemIndent: "one" as const,
    handlers: {
      ...prev.handlers,
      // Markdown escapes "[[" in text, which would turn every [[wiki link]] into \[\[wiki link]]
      // the first time anything is edited. Write them back as typed. Prices keep a bare "$"
      // where that is safe (see writeDollarsBare).
      text,
    },
  }));
}
