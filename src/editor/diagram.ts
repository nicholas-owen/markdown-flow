// Loaded on demand by the visual editor; importing here keeps Mermaid out of the main bundle.
import { $view } from "@milkdown/kit/utils";
import { diagram, diagramSchema } from "./diagramNode";
import { getDiagramLayout } from "./diagramLayout";
import { exportSvg } from "../export/diagramFile";
import { flowchartEdgeIds, flowchartEdges, flowchartGroups, renderMermaid, xySeriesColours } from "../export/renderDiagram";
import { getShape, getShapeText, setShape, setShapeText } from "./mermaidText";
import type { ShapeKey } from "./mermaidText";
import { createGroup, getGroupTitle, removeGroup, setGroupTitle } from "./mermaidGroups";
import { addLink, deleteLink, getLinkText, setLinkText } from "./mermaidLinks";
import { getLinkStyle, getNodeStyle, isFlowLike, isSwimlane, nodeIdFromElementId, setLinkStyle, setNodeStyle, subgraphIdFromElementId, subgraphIds, type StyleChange } from "./mermaidStyle";
import { createNodePalette } from "./nodePalette";
import { createChartPalette } from "./chartPalette";
import { chartPart, chartShape, chartType, markChart, setChartField } from "./mermaidCharts";
import { addRelation, arrowChoices, deleteRelation, editType, getLabel, listLinks, setArrow, setLabel, setRelationText, swapEnds } from "./mermaidRelations";
import { canColour, getActorStyle, setActorStyle } from "./mermaidSequenceStyle";
import { boxFields, requirementLinkCount, setBoxField } from "./mermaidBoxText";
import { boxName, c4Relations, colourType, getC4BoxStyle, getC4LinkStyle, labelInside, setC4BoxStyle, setC4LinkStyle, type ColourType } from "./mermaidColour";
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

  // Under the source, while it is open: save this diagram as an image file.
  const foot = document.createElement("div");
  foot.className = "diagram-foot";
  foot.hidden = true;
  const saved = document.createElement("span");
  saved.setAttribute("role", "status");
  const save = document.createElement("button");
  save.type = "button";
  save.textContent = "Export SVG";
  foot.append(saved, save);
  save.addEventListener("click", async () => {
    saved.textContent = "";
    try {
      const where = await exportSvg(node.attrs.value ?? "");
      if (where) saved.textContent = `Saved ${where}`;
    } catch (e) {
      saved.textContent = `Not saved: ${String((e as Error).message ?? e).split("\n")[0]}`;
    }
  });

  // Clicking a flowchart shape or connector offers colours, saved as `style` or `linkStyle` lines.
  // A connector's picker id is "link:<number>".
  const linkNumber = (id: string) => (id.startsWith("link:") ? Number(id.slice(5)) : null);
  const styleOf = (code: string, id: string) => {
    const n = linkNumber(id);
    if (colourType(code) === "c4") {
      if (n === null) return getC4BoxStyle(code, id);
      const rel = c4Relations(code)[n];
      return rel ? getC4LinkStyle(code, rel.from, rel.to) : {};
    }
    if (editType(code) === "sequence") return n === null ? getActorStyle(code, id) : {};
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
    const type = editType(code);
    if (type) { apply((c) => deleteRelation(type, c, n)); return; }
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
    const type = editType(code);
    if (type) return kind === "link" ? listLinks(type, code)[linkNumber(id)!]?.text ?? "" : getLabel(type, code, id);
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
    const type = editType(node.attrs.value ?? "");
    const n = linkNumber(id);
    if (type) apply((code) => (n === null ? setLabel(type, code, id, text) : setRelationText(type, code, n, text)), id);
    else if (n !== null) void renameLink(id, text);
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

  /** The boxes in a drawing, to check that a change added or lost none. */
  const boxesIn = (code: string, svg: string) => {
    const drawing = new DOMParser().parseFromString(svg, "text/html");
    const type = colourType(code);
    // Sequence participants must also keep their order.
    if (!type) return [...drawing.querySelectorAll('[data-et="participant"]')].map((g) => g.getAttribute("data-id")).join("|");
    return [...drawing.querySelectorAll("g.node, g.cluster")].map((g) => boxName(type, g.id)).filter(Boolean).sort().join("|");
  };

  // Outside flowcharts a change is drawn before it is kept, which catches names Mermaid cannot
  // take. One at a time, so a second click builds on the first.
  let queue: Promise<void> = Promise.resolve();
  const apply = (make: (code: string) => string, id?: string) => {
    queue = queue.then(async () => {
      const code: string = node.attrs.value ?? "";
      const next = make(code);
      if (next !== code) {
        let ok = false;
        try { ok = boxesIn(code, await renderSvg(code)) === boxesIn(next, await renderSvg(next)); } catch { ok = false; }
        if (!ok) err.textContent = "That can't be changed from here. Use Edit to change it in the code.";
        else if (node.attrs.value === code) {
          err.textContent = "";
          setCode(next);
          if (id && palette.openId === id) palette.update(styleOf(next, id));
        }
      }
      // A refused change puts the old text back in the picker.
      if (id && palette.openId === id) palette.refreshFields();
    });
  };
  /** One field of a block, C4 or requirement box or connector, drawn before it is kept. */
  const setField = (id: string, key: string, value: string) => apply((code) => {
    const next = setBoxField(code, id, key, value);
    if (next === null) err.textContent = "That can't be set from here. Use Edit to change it in the code.";
    return next ?? code;
  }, id);
  /** The first field, when it is text: what double-click types onto. */
  const firstText = (id: string) => {
    const code: string = node.attrs.value ?? "";
    if (isFlowLike(code) || editType(code)) return null;
    const f = boxFields(code, id)[0];
    return f?.kind === "text" ? f : null;
  };
  const recolour = (id: string, change: StyleChange) => apply((code) => {
    const n = linkNumber(id);
    if (editType(code) === "sequence") {
      const next = setActorStyle(code, id, change);
      if (next === null) err.textContent = canColour(id) ? "This diagram's own themeCSS can't be changed from here. Use Edit to style it." : "That can't be coloured from here.";
      return next ?? code;
    }
    if (colourType(code) !== "c4") return n === null ? setNodeStyle(code, id, change, labelInside(code, id)) : setLinkStyle(code, n, change);
    if (n === null) return setC4BoxStyle(code, id, change);
    const rel = c4Relations(code)[n];
    return rel ? setC4LinkStyle(code, rel.from, rel.to, change) : code;
  }, id);

  const palette = createNodePalette((id, change) => {
    const code: string = node.attrs.value ?? "";
    if (!isFlowLike(code)) { recolour(id, change); return; }
    const n = linkNumber(id);
    const value = n === null ? setNodeStyle(code, id, change) : setLinkStyle(code, n, change);
    setCode(value);
    palette.update(styleOf(value, id));
  }, {
    reshape, shapeOf: (id) => getShape(node.attrs.value ?? "", id), connect: startConnecting, group: startGrouping, remove: (id) => void removeLink(id), ungroup, rename,
    swap: (id) => {
      const type = editType(node.attrs.value ?? "");
      if (type) apply((code) => swapEnds(type, code, linkNumber(id)!));
    },
    choices: (id) => {
      const type = editType(node.attrs.value ?? "");
      return type ? arrowChoices(type, node.attrs.value ?? "", linkNumber(id)!) : [];
    },
    choose: (id, which, value) => {
      const type = editType(node.attrs.value ?? "");
      if (type) apply((code) => setArrow(type, code, linkNumber(id)!, which, value));
    },
    fields: (id) => boxFields(node.attrs.value ?? "", id),
    setField,
  });

  // Quadrant, XY and pie charts: a clicked part offers its text, numbers and colours.
  const charts = createChartPalette((id, key, value) => {
    const seriesColours = xySeriesColours(document.documentElement.dataset.theme === "dark");
    queue = queue.then(async () => {
      const code: string = node.attrs.value ?? "";
      const next = setChartField(code, id, key, value, { seriesColours });
      if (next === code) return;
      const f = next === null ? chartPart(code, id)?.fields.find((x) => x.key === key) : undefined;
      if (f?.kind === "number") {
        const range = f.min !== undefined && f.max !== undefined ? ` from ${f.min} to ${f.max}` : f.min !== undefined ? ` of ${f.min} or more` : "";
        err.textContent = f.key === "min" || f.key === "max" ? "From and To must be numbers. Clear either one to remove the range." : `${f.label} must be a number${range}.`;
        return;
      }
      if (next === null && f?.key === "label" && chartType(code) === "pie") { err.textContent = "Each slice needs a label of its own."; return; }
      let ok = next !== null && chartShape(next) === chartShape(code);
      if (ok) { try { await renderSvg(next!); } catch { ok = false; } }
      if (!ok) { err.textContent = "That can't be set from here. Use Edit to change it in the code."; return; }
      if (node.attrs.value !== code) return;
      err.textContent = "";
      setCode(next!);
      const part = charts.openId === id ? chartPart(next!, id) : null;
      if (part) charts.refresh(part);
    });
  });
  const chartAt = (target: EventTarget | null) => {
    const el = target instanceof Element ? target.closest("[data-chart]") : null;
    return el && out.contains(el) && view.editable ? el : null;
  };
  const pickChart = (target: EventTarget | null, focus = false) => {
    const el = chartAt(target);
    const id = el?.getAttribute("data-chart");
    const part = id ? chartPart(node.attrs.value ?? "", id) : null;
    if (!el || !id || !part) return false;
    palette.close();
    err.textContent = "";
    const box = el.getBoundingClientRect();
    const frame = dom.getBoundingClientRect();
    charts.open(id, part, { x: box.left - frame.left + box.width / 2, y: box.bottom - frame.top });
    if (focus) charts.focusFirst();
    return true;
  };

  dom.append(bar, hint, picker, out, src, foot, err, palette.el, charts.el);

  const shapeAt = (target: EventTarget | null) => {
    // A connector (its wide invisible hit line, or its label).
    const link = target instanceof Element ? target.closest("[data-link]") : null;
    if (link && out.contains(link)) return view.editable ? { g: link, id: `link:${link.getAttribute("data-link")}` } : null;
    // In the other diagrams that can be coloured, the boxes are tagged with their names.
    if (!isFlowLike(node.attrs.value ?? "")) {
      const box = target instanceof Element ? target.closest("[data-box]") : null;
      return box && out.contains(box) && view.editable ? { g: box, id: box.getAttribute("data-box")! } : null;
    }
    // A shape, or else the group (subgraph) box it was clicked in.
    const g = target instanceof Element ? target.closest("g.node") ?? target.closest("g.cluster") : null;
    const id = !g || !out.contains(g) ? null
      : g.classList.contains("cluster") ? subgraphIdFromElementId(g.id, node.attrs.value ?? "")
      : nodeIdFromElementId(g.id);
    return g && id && view.editable ? { g, id } : null;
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
      const type = editType(node.attrs.value ?? "");
      if (type) apply((code) => addRelation(type, code, from, hit.id));
      else setCode(addLink(node.attrs.value ?? "", from, hit.id));
      return true;
    }
    err.textContent = ""; // an earlier message no longer applies
    charts.close();
    const box = hit.g.getBoundingClientRect();
    const frame = dom.getBoundingClientRect();
    const code: string = node.attrs.value ?? "";
    const type = editType(code);
    const mode = isFlowLike(code) ? "full" : type === "sequence" ? "sequence" : type ? "edit" : colourType(code) === "c4" ? "c4" : "colour";
    palette.open(hit.id, styleOf(code, hit.id), { x: box.left - frame.left + box.width / 2, y: box.bottom - frame.top }, kindOf(hit.id), textOf(hit.id), mode);
    // Lanes are not made or removed by clicking: every shape is already in one.
    palette.el.toggleAttribute("data-lanes", isSwimlane(code));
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
    const field = firstText(id);
    if (field) { setField(id, field.key, typing.value); return; }
    const kind = kindOf(id);
    if (kind !== "shape" || !isFlowLike(node.attrs.value ?? "")) { rename(id, typing.value); return; }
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
    const flowchart = isFlowLike(node.attrs.value ?? "");
    const field = hit && firstText(hit.id);
    if (!hit || connectFrom !== null || picked || !(flowchart || editType(node.attrs.value ?? "") || field)) return false;
    palette.close();
    typingFor = hit.id;
    const kind = kindOf(hit.id);
    before = field ? field.value : kind === "shape" && flowchart ? getShapeText(node.attrs.value ?? "", hit.id) : textOf(hit.id);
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

  // On a chart, double-click (or F2) opens the part's picker with the cursor in its first box.
  out.addEventListener("dblclick", (e) => { if (pickChart(e.target, true) || startTyping(e.target)) e.preventDefault(); });
  out.addEventListener("keydown", (e) => { if (e.key === "F2" && (pickChart(e.target, true) || startTyping(e.target))) e.preventDefault(); });
  out.addEventListener("click", (e) => { if (e.detail < 2 && !pickChart(e.target)) pickShape(e.target); });
  out.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && pickChart(e.target, true)) e.preventDefault();
    else if ((e.key === "Enter" || e.key === " ") && pickShape(e.target)) {
      e.preventDefault();
      palette.el.querySelector("button")?.focus();
    } else if (e.key === "Escape") { palette.close(); charts.close(); }
  });

  const asButton = (el: Element, label?: string) => {
    el.setAttribute("tabindex", "0");
    el.setAttribute("role", "button");
    if (label) el.setAttribute("aria-label", label);
  };
  /** A wide invisible copy of a thin connector, to click on. */
  const addHit = (line: Element, d: string, n: number) => {
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
    hit.setAttribute("d", d);
    hit.setAttribute("class", "link-hit");
    hit.setAttribute("data-link", String(n));
    asButton(hit, `Connector ${n + 1}`);
    line.after(hit);
  };

  /** State, class and entity connectors are numbered in their ids, in the order written. */
  const markRelations = (type: "state" | "class" | "er", code: string) => {
    const wanted = type === "state" ? /^edge(\d+)$/ : /^id_.*_(\d+)$/;
    const numberOf = (el: Element) => wanted.exec((el.getAttribute("data-id") ?? "").replace(/^mf-mmd-\d+-/, ""))?.[1];
    const lines = [...out.querySelectorAll("path[data-id]")].filter((p) => numberOf(p) !== undefined)
      .sort((a, b) => Number(numberOf(a)) - Number(numberOf(b)));
    if (lines.length !== listLinks(type, code).length) return; // written in a way not followed here
    const ids = lines.map((l) => l.getAttribute("data-id"));
    lines.forEach((line, n) => addHit(line, line.getAttribute("d") ?? "", n));
    out.querySelectorAll("g.edgeLabel g.label[data-id]").forEach((label) => {
      const n = ids.indexOf(label.getAttribute("data-id"));
      if (n >= 0 && label.textContent?.trim()) label.closest("g.edgeLabel")?.setAttribute("data-link", String(n));
    });
  };

  const markSequence = (code: string) => {
    const mark = (el: Element | null, name: string | null) => {
      if (!el || !name || el.closest("[data-box]")) return;
      el.setAttribute("data-box", name);
      asButton(el);
    };
    out.querySelectorAll('[data-et="participant"]').forEach((g) => mark(g, g.getAttribute("data-id")));
    // The repeated boxes along the bottom.
    out.querySelectorAll("rect.actor[name]").forEach((r) => mark(r.parentElement?.tagName === "g" ? r.parentElement : r, r.getAttribute("name")));
    out.querySelectorAll("g.actor-man[name]").forEach((g) => mark(g, g.getAttribute("name")));
    const lines = [...out.querySelectorAll('[data-et="message"]')];
    if (lines.length !== listLinks("sequence", code).length) return;
    lines.forEach((line, n) => {
      for (let text = line.previousElementSibling; text?.classList.contains("messageText"); text = text.previousElementSibling) text.setAttribute("data-link", String(n));
      const at = (a: string) => line.getAttribute(a) ?? "0";
      addHit(line, line.getAttribute("d") ?? `M${at("x1")},${at("y1")} L${at("x2")},${at("y2")}`, n);
    });
  };

  /** Requirement connectors are numbered at the end of their ids, in the order written. */
  const markRequirementLinks = (code: string) => {
    const numberOf = (el: Element) => Number(/-(\d+)$/.exec(el.id)?.[1]);
    const lines = [...out.querySelectorAll("path.relationshipLine")].filter((p) => /-\d+$/.test(p.id))
      .sort((a, b) => numberOf(a) - numberOf(b));
    if (lines.length !== requirementLinkCount(code)) return; // written in a way not followed here
    lines.forEach((line, n) => addHit(line, line.getAttribute("d") ?? "", n));
    const ids = lines.map((l) => l.id.replace(/^mf-mmd-\d+-/, ""));
    out.querySelectorAll("g.edgeLabel [data-id]").forEach((label) => {
      const n = ids.indexOf(label.getAttribute("data-id") ?? "");
      if (n >= 0) label.closest("g.edgeLabel")?.setAttribute("data-link", String(n));
    });
  };

  /** Makes the boxes of the other diagram types clickable, and the connectors that can be changed. */
  const markColourable = (type: ColourType, code: string) => {
    out.querySelectorAll("g.node, g.cluster").forEach((g) => {
      const name = g.classList.contains("cluster") ? null : boxName(type, g.id);
      if (!name) return;
      g.setAttribute("data-box", name);
      asButton(g);
    });
    if (type === "state" || type === "class" || type === "er") markRelations(type, code);
    if (type === "requirement") markRequirementLinks(code);
    if (type !== "c4") return;
    // C4 draws its connectors in the order written, each followed by its text.
    const lines = [...out.querySelectorAll<SVGElement>("line[marker-end], path[marker-end]")];
    if (lines.length !== c4Relations(code).length) return;
    lines.forEach((line, n) => {
      for (let next = line.nextElementSibling; next?.tagName === "text"; next = next.nextElementSibling) next.setAttribute("data-link", String(n));
      const at = (a: string) => line.getAttribute(a) ?? "0";
      addHit(line, line.getAttribute("d") ?? `M${at("x1")},${at("y1")} L${at("x2")},${at("y2")}`, n);
    });
  };

  /** Tags each drawn connector with its linkStyle number and gives thin lines a wider target. */
  const markConnectors = async (code: string, mine: number) => {
    let ids: string[];
    try { ids = await flowchartEdgeIds(code); } catch { return; }
    if (mine !== token) return;
    out.querySelectorAll<SVGPathElement>("path.flowchart-link").forEach((path) => {
      const n = ids.indexOf(path.getAttribute("data-id") ?? "");
      if (n >= 0) addHit(path, path.getAttribute("d") ?? "", n);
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
      const flowLike = isFlowLike(code);
      if (flowLike) {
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
      out.classList.toggle("colourable", flowLike);
      if (flowLike) await markConnectors(code, mine);
      const type = colourType(code);
      // A swimlane's shapes, lanes and connectors were marked above, as a flowchart's are.
      if (type && type !== "swimlane") markColourable(type, code);
      else if (editType(code) === "sequence") markSequence(code);
      else if (chartType(code)) markChart(code, out);
      out.classList.toggle("chart", !!chartType(code));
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
    foot.hidden = src.hidden;
    saved.textContent = "";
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
    stopEvent: (e) => e.target instanceof Element && (!!e.target.closest(".diagram-bar, .diagram-foot, .diagram-src, .diagram-palette, .diagram-grouping, .diagram-label-input") || !!shapeAt(e.target) || !!chartAt(e.target)),
    ignoreMutation: () => true,
    destroy() { token++; window.clearTimeout(timer); palette.close(); charts.close(); stopConnecting(); stopGrouping(); },
  };
});

export const plugins = [...diagram, diagramView].flat();
