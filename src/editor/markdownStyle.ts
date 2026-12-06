import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { defaultHandlers, type Handle } from "mdast-util-to-markdown";

/** `\[\[note]]` as the serializer would write it for the text "[[note]]". */
const ESCAPED_WIKI_LINK = /\\\[\\\[([^\]\n]+?)\]\]/g;

const text: Handle = (node, parent, state, info) =>
  defaultHandlers.text(node, parent, state, info).replace(ESCAPED_WIKI_LINK, "[[$1]]");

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
      // the first time anything is edited. Write them back as typed.
      text,
    },
  }));
}
