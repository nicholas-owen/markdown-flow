// Loaded on demand by the visual editor; importing here keeps Mermaid out of the main bundle.
import { $view } from "@milkdown/kit/utils";
import { diagram, diagramSchema, mermaidConfigCtx } from "@milkdown/plugin-diagram";
import { getDiagramLayout } from "./diagramLayout";
import { renderMermaid } from "../export/renderDiagram";
import type { Node as PmNode } from "@milkdown/kit/prose/model";
import type { EditorView, NodeView } from "@milkdown/kit/prose/view";

/** Renders Mermaid source to SVG in the current app theme. */
const renderSvg = (code: string) =>
  renderMermaid(code, { theme: document.documentElement.dataset.theme === "dark" ? "dark" : "default", layout: getDiagramLayout() });

/**
 * How a ```mermaid block looks in the visual editor: the rendered diagram, with an Edit
 * button that opens its source underneath. A syntax error is shown as a short message and
 * the last good diagram stays on screen.
 */
const diagramView = $view(diagramSchema.node, () => (initial: PmNode, view: EditorView, getPos): NodeView => {
  let node = initial;
  let token = 0;
  let timer = 0;

  const dom = document.createElement("div");
  dom.className = "diagram";
  dom.contentEditable = "false";

  const bar = document.createElement("div");
  bar.className = "diagram-bar";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = "Edit";
  edit.setAttribute("aria-expanded", "false");
  bar.append(edit);

  const out = document.createElement("div");
  out.className = "diagram-out";

  const src = document.createElement("textarea");
  src.className = "diagram-src";
  src.spellcheck = false;
  src.hidden = true;
  src.value = node.attrs.value ?? "";
  src.setAttribute("aria-label", "Diagram source");

  const err = document.createElement("div");
  err.className = "diagram-err";
  err.setAttribute("role", "status");

  dom.append(bar, out, src, err);

  const render = async () => {
    const mine = ++token;
    const code: string = node.attrs.value ?? "";
    if (!code.trim()) { out.textContent = "Empty diagram"; err.textContent = ""; return; }
    try {
      const svg = await renderSvg(code);
      if (mine !== token) return;
      out.innerHTML = svg;
      err.textContent = "";
      dom.classList.remove("bad");
    } catch (e) {
      if (mine !== token) return;
      err.textContent = String((e as Error).message ?? e).split("\n")[0];
      dom.classList.add("bad");
    }
  };
  const later = () => { window.clearTimeout(timer); timer = window.setTimeout(render, 300); };

  edit.addEventListener("click", () => {
    src.hidden = !src.hidden;
    edit.textContent = src.hidden ? "Edit" : "Done";
    edit.setAttribute("aria-expanded", String(!src.hidden));
    if (!src.hidden) src.focus();
  });
  src.addEventListener("input", () => {
    const pos = getPos();
    if (pos == null) return;
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, value: src.value }));
  });

  void render();

  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      if (src.value !== node.attrs.value) src.value = node.attrs.value ?? "";
      later();
      return true;
    },
    selectNode() { dom.classList.add("selected"); },
    deselectNode() { dom.classList.remove("selected"); },
    stopEvent: (e) => e.target instanceof Element && !!e.target.closest(".diagram-bar, .diagram-src"),
    ignoreMutation: () => true,
    destroy() { token++; window.clearTimeout(timer); },
  };
});

export const plugins = [...diagram, diagramView].flat();
export const configKey = mermaidConfigCtx.key;
