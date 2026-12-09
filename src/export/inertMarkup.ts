/**
 * Parses markup (such as a drawn diagram's SVG) to look at or change it, without it doing
 * anything: the content of a <template> lives in a document of its own that has no window,
 * so pictures are not fetched and event handlers never run, whatever the markup contains.
 * `box.innerHTML = svg` on an ordinary element would start loading any <img> or <image>
 * in it straight away, and fire their onerror handlers.
 */
export function inertMarkup(markup: string): HTMLTemplateElement {
  const t = document.createElement("template");
  t.innerHTML = markup;
  return t;
}
