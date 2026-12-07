import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import { exitCode } from "@milkdown/kit/prose/commands";

/**
 * Ways to leave a fenced code block while writing in the visual editor, where there is no
 * visible closing fence to type after:
 *  - typing the third backtick on a line that already holds two ends the block, like
 *    typing the closing fence would in Markdown (the backticks themselves are not kept);
 *  - Ctrl+Enter (Cmd+Enter on macOS) leaves the block from anywhere inside it.
 * Both continue in the paragraph after the block, creating one if there is none.
 */
export const codeBlockExit = $prose(
  () =>
    new Plugin({
      key: new PluginKey("codeBlockExit"),
      props: {
        handleTextInput(view, from, _to, text) {
          if (!/^`{1,3}$/.test(text)) return false;
          const { state } = view;
          const $from = state.doc.resolve(from);
          if ($from.parent.type.name !== "code_block") return false;

          const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
          const line = before.slice(before.lastIndexOf("\n") + 1);
          if (line + text !== "```") return false;

          // Remove the two backticks, and the line break before them if that leaves an empty line.
          const n = line.length;
          let start = from - n;
          if (before.length > n && before[before.length - n - 1] === "\n") start -= 1;
          const after = $from.after();
          const tr = state.tr.delete(start, from);
          const end = tr.mapping.map(after);
          const next = tr.doc.resolve(end).nodeAfter;
          if (!next || next.type.name !== "paragraph") {
            tr.insert(end, state.schema.nodes.paragraph.create());
          }
          tr.setSelection(TextSelection.create(tr.doc, end + 1));
          view.dispatch(tr.scrollIntoView());
          return true;
        },
        handleKeyDown(view, event) {
          // Not with Shift or Alt: Ctrl+Shift+Enter is Focus mode.
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && view.state.selection.$from.parent.type.name === "code_block") {
            return exitCode(view.state, view.dispatch);
          }
          return false;
        },
      },
    }),
);
