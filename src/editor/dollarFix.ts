interface Node { type: string; value?: string; children?: Node[] }

/**
 * remark-math treats any pair of dollar signs as maths, so "costs $5 and $10" would turn
 * "5 and " into an equation. As in Pandoc, an inline pair only counts as maths when there
 * is no space just inside the dollars; anything else goes back to being plain text.
 */
export function dollarsBackToText(node: Node) {
  node.children?.forEach((child, i) => {
    if (child.type === "inlineMath" && /^\s|\s$/.test(child.value ?? "")) {
      node.children![i] = { type: "text", value: `$${child.value}$` };
    } else {
      dollarsBackToText(child);
    }
  });
}
