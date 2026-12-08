/**
 * Markdown reads a line that starts with a comment as raw HTML right to its end, so in
 * `<!-- check --> Sales rose.` the sentence would be code that cannot be edited, and missing
 * from exports. This reads such a line as a note followed by an ordinary paragraph.
 */
import type { Processor } from "unified";

interface MdNode { type: string; value?: string; children?: MdNode[] }

const LEADING = /^\s*(<!--(?:(?!-->)[\s\S])*-->)/;
/** What can hold a paragraph. */
const FLOW = new Set(["root", "blockquote", "listItem", "footnoteDefinition"]);

export function remarkNoteLines(this: unknown) {
  const processor = this as Processor;

  /** The line as notes and text, or null if it is not a comment with something after it. */
  const split = (value: string): MdNode[] | null => {
    const out: MdNode[] = [];
    let rest = value;
    for (let m = LEADING.exec(rest); m; m = LEADING.exec(rest)) {
      if (out.length) out.push({ type: "text", value: " " });
      out.push({ type: "html", value: m[1] });
      rest = rest.slice(m[0].length);
    }
    const text = rest.trim();
    if (!out.length || (!text && out.length === 1)) return null;
    if (!text) return out;
    const parsed = (processor.parse(text) as unknown as MdNode).children ?? [];
    // Anything but plain writing (another tag, say) is left as it was.
    if (parsed.length !== 1 || parsed[0].type !== "paragraph") return null;
    if (/^\s/.test(rest)) out.push({ type: "text", value: /^[ \t]*/.exec(rest)![0] });
    return [...out, ...parsed[0].children!];
  };

  const walk = (node: MdNode) => {
    const kids = node.children;
    if (!kids) return;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      // A block of HTML is either here itself, or already wrapped in a paragraph of its own.
      const alone = child.type === "paragraph" && child.children?.length === 1 && child.children[0].type === "html";
      const html = child.type === "html" && FLOW.has(node.type) ? child : alone ? child.children![0] : null;
      const parts = html ? split(html.value ?? "") : null;
      if (parts) kids[i] = { type: "paragraph", children: parts };
      else walk(child);
    }
  };

  return (tree: unknown) => walk(tree as MdNode);
}
