import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";

/**
 * Marks the paragraph, heading, code block or table cell the cursor is in with the class
 * `focus-current`. It changes nothing on its own; focus mode's stylesheet uses it to keep
 * that block at full strength while the others are dimmed.
 */
export const focusCurrent = $prose(
  () =>
    new Plugin({
      key: new PluginKey("focusCurrent"),
      props: {
        decorations(state) {
          const { $from } = state.selection;
          if (!$from.parent.isTextblock) return null;
          const depth = $from.depth;
          return DecorationSet.create(state.doc, [
            Decoration.node($from.before(depth), $from.after(depth), { class: "focus-current" }),
          ]);
        },
      },
    }),
);
