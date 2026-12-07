// Loaded on demand by the visual editor; importing here keeps Mermaid out of the main bundle.
import { $view } from "@milkdown/kit/utils";
import { diagram, diagramSchema, mermaidConfigCtx } from "@milkdown/plugin-diagram";
import { getDiagramLayout } from "./diagramLayout";
import { flowchartEdgeIds, flowchartEdges, flowchartGroups, renderMermaid } from "../export/renderDiagram";
import { getShape, getShapeText, setShape, setShapeText } from "./mermaidText";
import type { ShapeKey } from "./mermaidText";
import { createGroup, getGroupTitle, removeGroup, setGroupTitle } from "./mermaidGroups";
import { addLink, deleteLink, getLinkText, setLinkText } from "./mermaidLinks";
import { getLinkStyle, getNodeStyle, isFlowchart, nodeIdFromElementId, setLinkStyle, setNodeStyle, subgraphIdFromElementId, subgraphIds } from "./mermaidStyle";
import { createNodePalette } from "./nodePalette";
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

  // Clicking a flowchart shape or connector offers colours, saved as `style` or `linkStyle` lines.
  // A connector's picker id is "link:<number>".
  const linkNumber = (id: string) => (id.startsWith("link:") ? Number(id.slice(5)) : null);
  const styleOf = (code: string, id: string) => {
    const n = linkNumber(id);
    return n === null ? getNodeStyle(code, id) : getLinkStyle(code, n);
  };
  const setCode = (value: string) => {
    const pos = getPos();
    if (pos != null) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, value }));
  };

  // "Connect to…": the next shape clicked becomes the other end of a new connector.
  const hint = document.createElement("div");
  hint.className = "diagram-hint";
  hint.setAttribute("role", "status");
  hint.hidden = true;
  let connectFrom: string | null = null;
  const onEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopConnecting(); }
  };
  const onOutside = (e: MouseEvent) => { if (!out.contains(e.target as Node)) stopConnecting(); };
  const stopConnecting = () => {
    connectFrom = null;
    hint.hidden = true;
    out.classList.remove("connecting");
    document.removeEventListener("keydown", onEscape, true);
    document.removeEventListener("mousedown", onOutside, true);
  };
  const startConnecting = (id: string) => {
    connectFrom = id;
    hint.textContent = `Click the shape to connect "${id}" to. Esc cancels.`;
    hint.hidden = false;
    out.classList.add("connecting");
    document.addEventListener("keydown", onEscape, true);
    document.addEventListener("mousedown", onOutside, true);
  };

  // Deleting rewrites the source, so Mermaid is asked to confirm that exactly that one connector went.
  const removeLink = async (id: string) => {
    const n = linkNumber(id);
    if (n === null) return;
    const code: string = node.attrs.value ?? "";
    const next = deleteLink(code, n);
    let ok = false;
    if (next !== null) {
      try {
        const key = (e: { start: string; end: string }) => `${e.start} ${e.end}`;
        const before = (await flowchartEdges(code)).map(key);
        const after = (await flowchartEdges(next)).map(key);
        before.splice(n, 1);
        ok = before.join("|") === after.join("|");
      } catch { ok = false; }
    }
    if (ok && node.attrs.value === code) setCode(next!);
    else if (!ok) err.textContent = "This connector can't be removed from here. Use Edit to delete it in the code.";
  };

  const kindOf = (id: string) => (linkNumber(id) !== null ? "link" : subgraphIds(node.attrs.value ?? "").includes(id) ? "group" : "shape");
  const textOf = (id: string) => {
    const code: string = node.attrs.value ?? "";
    const kind = kindOf(id);
    return kind === "link" ? getLinkText(code, linkNumber(id)!) : kind === "group" ? getGroupTitle(code, id) : "";
  };

  // "Group…": click shapes to pick them, name the box, then create it.
  const picker = document.createElement("form");
  picker.className = "diagram-hint diagram-grouping";
  picker.hidden = true;
  const pickedText = document.createElement("span");
  const titleInput = document.createElement("input");
  titleInput.type = "text";
  titleInput.placeholder = "Box title";
  titleInput.setAttribute("aria-label", "Box title");
  const make = document.createElement("button");
  make.type = "submit";
  make.textContent = "Create box";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  picker.append(pickedText, titleInput, make, cancel);
  let picked: Set<string> | null = null;

  const showPicked = () => {
    if (!picked) return;
    pickedText.textContent = `Click shapes to add or remove (${picked.size} chosen).`;
    make.disabled = picked.size === 0;
    out.querySelectorAll("g.node").forEach((g) => {
      g.classList.toggle("picked", picked!.has(nodeIdFromElementId(g.id) ?? ""));
    });
  };
  const onGroupEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopGrouping(); }
  };
  const onGroupOutside = (e: MouseEvent) => { if (!dom.contains(e.target as Node)) stopGrouping(); };
  const stopGrouping = () => {
    picked = null;
    picker.hidden = true;
    out.classList.remove("connecting");
    out.querySelectorAll("g.node.picked").forEach((g) => g.classList.remove("picked"));
    document.removeEventListener("keydown", onGroupEscape, true);
    document.removeEventListener("mousedown", onGroupOutside, true);
  };
  const startGrouping = (id: string) => {
    picked = new Set([id]);
    titleInput.value = "";
    err.textContent = "";
    picker.hidden = false;
    out.classList.add("connecting");
    showPicked();
    document.addEventListener("keydown", onGroupEscape, true);
    document.addEventListener("mousedown", onGroupOutside, true);
  };
  cancel.addEventListener("click", stopGrouping);
  picker.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!picked?.size) return;
    const shapes = [...picked];
    const code: string = node.attrs.value ?? "";
    const next = createGroup(code, shapes, titleInput.value);
    stopGrouping();
    // A shape already in another box stays there, so check Mermaid put them all in the new one.
    let inside: string[] = [];
    try { inside = (await flowchartGroups(next.code)).find((g) => g.id === next.id)?.nodes ?? []; } catch { /* reported below */ }
    const left = shapes.filter((s) => !inside.includes(s));
    if (left.length) err.textContent = `${left.join(", ")} ${left.length === 1 ? "is" : "are"} already in another box. Remove that box first.`;
    else if (node.attrs.value === code) setCode(next.code);
  });

  const ungroup = (id: string) => {
    const next = removeGroup(node.attrs.value ?? "", id);
    if (next === null) err.textContent = "A connector goes to this box itself. Use Edit to change that first.";
    else setCode(next);
  };

  const renameLink = async (id: string, text: string) => {
    const n = linkNumber(id);
    if (n === null) return;
    const code: string = node.attrs.value ?? "";
    const next = setLinkText(code, n, text);
    let ok = false;
    if (next !== null) {
      try {
        const key = (e: { start: string; end: string }) => `${e.start} ${e.end}`;
        ok = (await flowchartEdges(code)).map(key).join("|") === (await flowchartEdges(next)).map(key).join("|");
      } catch { ok = false; }
    }
    if (ok && node.attrs.value === code) setCode(next!);
    else if (!ok) err.textContent = "This connector's text can't be changed from here. Use Edit to change it in the code.";
  };

  const rename = (id: string, text: string) => {
    if (linkNumber(id) !== null) void renameLink(id, text);
    else setCode(setGroupTitle(node.attrs.value ?? "", id, text));
  };

  const reshape = (id: string, shape: ShapeKey) => {
    const code: string = node.attrs.value ?? "";
    const next = setShape(code, id, shape);
    flowchartEdges(next).then(
      () => { if (node.attrs.value === code) setCode(next); },
      () => { err.textContent = "That shape can't be set from here. Use Edit to change it in the code."; },
    );
  };

  const palette = createNodePalette((id, change) => {
    const pos = getPos();
    if (pos == null) return;
    const n = linkNumber(id);
    const code: string = node.attrs.value ?? "";
    const value = n === null ? setNodeStyle(code, id, change) : setLinkStyle(code, n, change);
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, value }));
    palette.update(styleOf(value, id));
  }, { reshape, shapeOf: (id) => getShape(node.attrs.value ?? "", id), connect: startConnecting, group: startGrouping, remove: (id) => void removeLink(id), ungroup, rename });

  dom.append(bar, hint, picker, out, src, err, palette.el);

  const shapeAt = (target: EventTarget | null) => {
    // A connector (its wide invisible hit line, or its label).
    const link = target instanceof Element ? target.closest("[data-link]") : null;
    if (link && out.contains(link)) return view.editable ? { g: link, id: `link:${link.getAttribute("data-link")}` } : null;
    // A shape, or else the group (subgraph) box it was clicked in.
    const g = target instanceof Element ? target.closest("g.node") ?? target.closest("g.cluster") : null;
    const id = !g || !out.contains(g) ? null
      : g.classList.contains("cluster") ? subgraphIdFromElementId(g.id, node.attrs.value ?? "")
      : nodeIdFromElementId(g.id);
    return g && id && view.editable && isFlowchart(node.attrs.value ?? "") ? { g, id } : null;
  };
  const pickShape = (target: EventTarget | null) => {
    const hit = shapeAt(target);
    if (!hit) return false;
    if (picked) {
      if (kindOf(hit.id) !== "shape") return false;
      if (!picked.delete(hit.id)) picked.add(hit.id);
      showPicked();
      return true;
    }
    if (connectFrom !== null) {
      if (linkNumber(hit.id) !== null) return false; // a connector cannot be an end
      const from = connectFrom;
      stopConnecting();
      setCode(addLink(node.attrs.value ?? "", from, hit.id));
      return true;
    }
    err.textContent = ""; // an earlier message no longer applies
    const box = hit.g.getBoundingClientRect();
    const frame = dom.getBoundingClientRect();
    palette.open(hit.id, styleOf(node.attrs.value ?? "", hit.id), { x: box.left - frame.left + box.width / 2, y: box.bottom - frame.top }, kindOf(hit.id), textOf(hit.id));
    return true;
  };
  // Double-click (or F2) on a shape, box or connector label types straight onto it.
  const typing = document.createElement("input");
  typing.type = "text";
  typing.className = "diagram-label-input";
  typing.spellcheck = false;
  typing.hidden = true;
  dom.append(typing);
  let typingFor: string | null = null;
  let before = "";

  const finishTyping = (keep: boolean) => {
    const id = typingFor;
    if (id === null) return;
    typingFor = null;
    typing.hidden = true;
    if (!keep || typing.value === before) return;
    const kind = kindOf(id);
    if (kind !== "shape") { rename(id, typing.value); return; }
    const code: string = node.attrs.value ?? "";
    const next = setShapeText(code, id, typing.value);
    // Ask Mermaid to read the result before keeping it.
    flowchartEdges(next).then(
      () => { if (node.attrs.value === code) setCode(next); },
      () => { err.textContent = "That text can't be set from here. Use Edit to change it in the code."; },
    );
  };
  const startTyping = (target: EventTarget | null) => {
    const hit = shapeAt(target);
    if (!hit || connectFrom !== null || picked) return false;
    palette.close();
    typingFor = hit.id;
    const kind = kindOf(hit.id);
    before = kind === "shape" ? getShapeText(node.attrs.value ?? "", hit.id) : textOf(hit.id);
    typing.value = before;
    typing.setAttribute("aria-label", kind === "link" ? "Connector text" : kind === "group" ? "Box title" : "Shape text");
    // Over the shape; for a box, over its title at the top.
    const box = hit.g.getBoundingClientRect();
    const frame = dom.getBoundingClientRect();
    const width = Math.max(150, Math.min(box.width, 260));
    typing.style.width = `${width}px`;
    typing.style.left = `${box.left - frame.left + box.width / 2 - width / 2}px`;
    typing.style.top = `${box.top - frame.top + (kind === "group" ? 2 : box.height / 2 - 15)}px`;
    typing.hidden = false;
    typing.focus();
    typing.select();
    return true;
  };
  typing.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finishTyping(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finishTyping(false); }
  });
  typing.addEventListener("blur", () => finishTyping(true));

  out.addEventListener("dblclick", (e) => { if (startTyping(e.target)) e.preventDefault(); });
  out.addEventListener("keydown", (e) => { if (e.key === "F2" && startTyping(e.target)) e.preventDefault(); });
  out.addEventListener("click", (e) => { if (e.detail < 2) pickShape(e.target); });
  out.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && pickShape(e.target)) {
      e.preventDefault();
      palette.el.querySelector("button")?.focus();
    } else if (e.key === "Escape") palette.close();
  });

  /** Tags each drawn connector with its linkStyle number and gives thin lines a wider target. */
  const markConnectors = async (code: string, mine: number) => {
    let ids: string[];
    try { ids = await flowchartEdgeIds(code); } catch { return; }
    if (mine !== token) return;
    out.querySelectorAll<SVGPathElement>("path.flowchart-link").forEach((path) => {
      const n = ids.indexOf(path.getAttribute("data-id") ?? "");
      if (n < 0) return;
      const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hit.setAttribute("d", path.getAttribute("d") ?? "");
      hit.setAttribute("class", "link-hit");
      hit.setAttribute("data-link", String(n));
      hit.setAttribute("tabindex", "0");
      hit.setAttribute("role", "button");
      hit.setAttribute("aria-label", `Connector ${n + 1}`);
      path.after(hit);
    });
    out.querySelectorAll("g.edgeLabel g.label[data-id]").forEach((label) => {
      const n = ids.indexOf(label.getAttribute("data-id") ?? "");
      if (n >= 0 && label.textContent?.trim()) label.closest("g.edgeLabel")?.setAttribute("data-link", String(n));
    });
  };

  const render = async () => {
    const mine = ++token;
    const code: string = node.attrs.value ?? "";
    if (!code.trim()) { out.textContent = "Empty diagram"; err.textContent = ""; return; }
    try {
      const svg = await renderSvg(code);
      if (mine !== token) return;
      out.innerHTML = svg;
      if (isFlowchart(code)) {
        out.querySelectorAll("g.cluster").forEach((g) => {
          if (!subgraphIdFromElementId(g.id, code)) return;
          g.classList.add("stylable");
          g.setAttribute("tabindex", "0");
          g.setAttribute("role", "button");
        });
        out.querySelectorAll("g.node").forEach((g) => {
          g.setAttribute("tabindex", "0");
          g.setAttribute("role", "button");
        });
      }
      out.classList.toggle("colourable", isFlowchart(code));
      if (isFlowchart(code)) await markConnectors(code, mine);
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
    stopEvent: (e) => e.target instanceof Element && (!!e.target.closest(".diagram-bar, .diagram-src, .diagram-palette, .diagram-grouping, .diagram-label-input") || !!shapeAt(e.target)),
    ignoreMutation: () => true,
    destroy() { token++; window.clearTimeout(timer); palette.close(); stopConnecting(); stopGrouping(); },
  };
});

export const plugins = [...diagram, diagramView].flat();
export const configKey = mermaidConfigCtx.key;
