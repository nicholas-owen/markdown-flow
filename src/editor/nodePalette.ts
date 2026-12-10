import type { BoxField } from "./mermaidBoxText";
import type { Choice } from "./mermaidRelations";
import type { NodeStyle, StyleChange } from "./mermaidStyle";
import { SHAPE_KINDS, ShapeKey } from "./mermaidText";

// Three shades of each hue (pale, bright, deep). Label text turns dark or white to match.
export const FILLS = [
  "#ffe3e3", "#ffe8cc", "#fff3bf", "#d3f9d8", "#d0ebff", "#e5dbff", "#e9ecef",
  "#ff8787", "#ffa94d", "#ffd43b", "#69db7c", "#4dabf7", "#9775fa", "#adb5bd",
  "#c92a2a", "#d9480f", "#a85d00", "#2b8a3e", "#1864ab", "#5f3dc4", "#343a40",
];
export const OUTLINES = ["#e03131", "#e8590c", "#f08c00", "#2f9e44", "#1971c2", "#7048e8", "#495057"];

export type Kind = "shape" | "group" | "link";
/**
 * "full" is a flowchart. "colour" and "c4" offer only colours (C4 without border thickness or
 * dashes). "edit" and "sequence" add text, connecting and arrow kinds; "sequence" also colours lifelines.
 */
export type Mode = "full" | "colour" | "c4" | "edit" | "sequence";

/** Small drawings of each shape for the picker's buttons. */
const ICONS: Record<ShapeKey, string> = {
  rect: '<rect x="3" y="3" width="18" height="10"/>',
  round: '<rect x="3" y="3" width="18" height="10" rx="3.5"/>',
  stadium: '<rect x="2" y="4" width="20" height="8" rx="4"/>',
  diamond: '<path d="M12 1.5 21 8l-9 6.5L3 8z"/>',
  circle: '<circle cx="12" cy="8" r="6.5"/>',
  database: '<path d="M5 4v8c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V4"/><ellipse cx="12" cy="4" rx="7" ry="2.5"/>',
  subroutine: '<path d="M3 3h18v10H3zM6.5 3v10M17.5 3v10"/>',
  hexagon: '<path d="M6.5 3h11L22 8l-4.5 5h-11L2 8z"/>',
  slant: '<path d="M7 3h15l-5 10H2z"/>',
  flag: '<path d="M3 3h18v10H3l4-5z"/>',
};

export interface NodePalette {
  el: HTMLDivElement;
  /** `kind` decides what is offered: a shape, a box around shapes, or a connector (no fill). */
  open(id: string, style: NodeStyle, at: { x: number; y: number }, kind?: Kind, text?: string, mode?: Mode): void;
  update(current: NodeStyle): void;
  /** Reads the open box's fields again, after a change was kept or refused. */
  refreshFields(): void;
  close(): void;
  readonly openId: string | null;
}

/** The small two-row colour picker shown beside a clicked shape. */
export function createNodePalette(
  onPick: (id: string, change: StyleChange) => void,
  actions: {
    connect: (id: string) => void;
    group: (id: string) => void;
    remove: (id: string) => void;
    ungroup: (id: string) => void;
    reshape: (id: string, shape: ShapeKey) => void;
    shapeOf: (id: string) => ShapeKey | null;
    /** New text for a connector or a box. */
    rename: (id: string, text: string) => void;
    swap: (id: string) => void;
    /** The lists of arrow kinds for a connector, and picking from list number `which`. */
    choices: (id: string) => Choice[];
    choose: (id: string, which: number, value: string) => void;
    /** Block, C4 and requirement text, and changing one field of it. */
    fields?: (id: string) => BoxField[];
    setField?: (id: string, key: string, value: string) => void;
  },
): NodePalette {
  const el = document.createElement("div");
  el.className = "diagram-palette";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Shape style");
  el.hidden = true;
  let openId: string | null = null;

  const row = (label: string, key: "fill" | "stroke" | "lifeline", colours: string[]) => {
    const r = document.createElement("div");
    r.className = "dp-row";
    const name = document.createElement("span");
    name.className = "dp-label";
    name.textContent = label;
    if (key === "stroke") { name.dataset.shape = label; name.dataset.link = "Line"; }
    r.dataset.row = key;
    r.append(name);
    const grid = document.createElement("div");
    grid.className = "dp-grid";
    r.append(grid);
    for (const value of [...colours, null]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = value ? "dp-swatch" : "dp-swatch dp-none";
      b.dataset.key = key;
      b.dataset.value = value ?? "";
      if (value) b.style.setProperty("--sw", value);
      const what = value ? `${label} ${value}` : `Default ${label.toLowerCase()}`;
      b.title = what;
      b.setAttribute("aria-label", what);
      b.addEventListener("click", () => { if (openId) onPick(openId, { [key]: value }); });
      (value ? grid : r).append(b); // "default" sits beside the grid, not in it
    }
    return r;
  };
  // Border thickness and dashes.
  const border = document.createElement("div");
  border.className = "dp-row dp-border";
  const name = document.createElement("span");
  name.className = "dp-label";
  name.textContent = "Border";
  name.dataset.shape = "Border";
  name.dataset.link = "Style";
  border.append(name);
  let current: NodeStyle = {};
  const toggle = (label: string, title: string, key: "stroke-width" | "stroke-dasharray", value: string) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dp-toggle";
    b.textContent = label;
    b.title = title;
    b.dataset.prop = key;
    b.addEventListener("click", () => { if (openId) onPick(openId, { [key]: current[key] === value ? null : value }); });
    border.append(b);
  };
  toggle("Thick", "Thicker border", "stroke-width", "3px");
  toggle("Dashed", "Dashed border", "stroke-dasharray", "5 5");

  // Shapes can start a new connector; connectors can be deleted.
  const act = (label: string, kinds: string, run: (id: string) => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dp-action";
    b.dataset.for = kinds;
    b.dataset.label = label;
    b.textContent = label;
    b.addEventListener("click", () => { const id = openId; if (id) { close(); run(id); } });
    return b;
  };

  // A connector's text: Enter (or leaving the box) applies it, and clearing it removes it.
  const textRow = document.createElement("label");
  textRow.className = "dp-row dp-text";
  const textName = document.createElement("span");
  textName.className = "dp-label";
  textName.textContent = "Text";
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "None";
  input.spellcheck = false;
  textRow.append(textName, input);
  // Remembered separately: clicking away closes the picker before the box reports its change.
  let textFor: string | null = null;
  let shown = "";
  const apply = () => {
    if (textFor === null || input.value === shown) return;
    shown = input.value;
    actions.rename(textFor, input.value);
  };
  input.addEventListener("change", apply);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } });

  // Block, C4 and requirement text: a row per field, each applied when it changes.
  const fieldsBox = document.createElement("div");
  fieldsBox.className = "dp-fields dp-box-fields";
  fieldsBox.hidden = true;
  interface FieldInput { key: string; input: HTMLInputElement | HTMLSelectElement; shown: string }
  let fieldsFor: string | null = null;
  let fieldInputs: FieldInput[] = [];
  const applyField = (f: FieldInput) => {
    if (fieldsFor === null || f.input.value === f.shown) return;
    f.shown = f.input.value;
    actions.setField?.(fieldsFor, f.key, f.input.value);
  };
  const flushFields = () => fieldInputs.forEach(applyField);
  const showFields = (id: string) => {
    const list = actions.fields?.(id) ?? [];
    fieldsFor = list.length ? id : null;
    fieldInputs = [];
    fieldsBox.replaceChildren(...list.map((f) => {
      const r = document.createElement("label");
      r.className = "dp-row dp-field";
      const name = document.createElement("span");
      name.className = "dp-label";
      name.textContent = f.label;
      let input: HTMLInputElement | HTMLSelectElement;
      if (f.kind === "choice") {
        input = document.createElement("select");
        input.append(...(f.options ?? []).map(([value, shown]) => new Option(shown, value)));
      } else {
        input = document.createElement("input");
        input.type = "text";
        input.placeholder = "None";
        input.spellcheck = false;
      }
      input.value = f.value;
      input.dataset.key = f.key;
      const entry: FieldInput = { key: f.key, input, shown: f.value };
      fieldInputs.push(entry);
      input.addEventListener("change", () => applyField(entry));
      input.addEventListener("keydown", (e) => {
        if ((e as KeyboardEvent).key === "Enter" && input instanceof HTMLInputElement) { e.preventDefault(); applyField(entry); }
      });
      r.append(name, input);
      return r;
    }));
    fieldsBox.hidden = !list.length;
  };
  const refreshFields = () => {
    if (fieldsFor === null || openId !== fieldsFor) return;
    const now = new Map((actions.fields?.(fieldsFor) ?? []).map((f) => [f.key, f.value]));
    for (const f of fieldInputs) {
      if (!now.has(f.key) || document.activeElement === f.input && f.input.value !== f.shown) continue;
      f.shown = now.get(f.key)!;
      f.input.value = f.shown;
    }
  };

  const arrows = document.createElement("div");
  arrows.className = "dp-arrows";
  const showChoices = (id: string) => {
    const lists = actions.choices(id);
    el.toggleAttribute("data-er", lists.length > 1); // entity ends are set one by one, not swapped
    arrows.replaceChildren(...lists.map((choice, which) => {
      const r = document.createElement("label");
      r.className = "dp-row";
      const label = document.createElement("span");
      label.className = "dp-label";
      label.textContent = choice.label;
      const select = document.createElement("select");
      select.append(...choice.options.map(([value, name]) => new Option(name, value)));
      select.value = choice.value;
      select.addEventListener("change", () => { if (openId) actions.choose(openId, which, select.value); });
      r.append(label, select);
      return r;
    }));
  };

  // The actions share one line along the bottom; only those for the current kind show.
  const buttons = document.createElement("div");
  buttons.className = "dp-actions";
  buttons.append(
    act("Connect to…", "shape group", actions.connect), act("Group…", "shape", actions.group),
    act("Remove box", "group", actions.ungroup), act("Swap ends", "link", actions.swap), act("Delete connector", "link", actions.remove),
  );

  // Which shape it is drawn as (shapes only).
  const shapes = document.createElement("div");
  shapes.className = "dp-row dp-shapes";
  const shapesName = document.createElement("span");
  shapesName.className = "dp-label";
  shapesName.textContent = "Shape";
  const shapeGrid = document.createElement("div");
  shapeGrid.className = "dp-shape-grid";
  shapes.append(shapesName, shapeGrid);
  const markShape = (key: ShapeKey | null) => {
    shapeGrid.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.shape === key)));
  };
  for (const kind of SHAPE_KINDS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dp-shape";
    b.dataset.shape = kind.key;
    b.title = kind.name;
    b.setAttribute("aria-label", kind.name);
    b.innerHTML = `<svg viewBox="0 0 24 16" aria-hidden="true">${ICONS[kind.key]}</svg>`;
    b.addEventListener("click", () => { if (openId) { actions.reshape(openId, kind.key); markShape(kind.key); } });
    shapeGrid.append(b);
  }

  el.append(
    shapes, textRow, fieldsBox, arrows, row("Fill", "fill", FILLS), row("Outline", "stroke", OUTLINES), border, row("Lifeline", "lifeline", OUTLINES), buttons,
  );

  const update = (next: NodeStyle) => {
    current = next;
    el.querySelectorAll<HTMLButtonElement>(".dp-toggle").forEach((b) => {
      b.setAttribute("aria-pressed", String(!!next[b.dataset.prop as "stroke-width" | "stroke-dasharray"]));
    });
    el.querySelectorAll<HTMLButtonElement>(".dp-swatch").forEach((b) => {
      const now = current[b.dataset.key as "fill" | "stroke" | "lifeline"] ?? "";
      b.setAttribute("aria-pressed", String(now.toLowerCase() === b.dataset.value));
    });
  };

  const onDown = (e: MouseEvent) => {
    const t = e.target as Element;
    // Only shapes of this same diagram keep it open: another diagram's shape opens that one's picker.
    if (!el.contains(t) && !(el.parentElement?.contains(t) && t.closest?.(".diagram-out g.node, .diagram-out g.cluster, .diagram-out [data-link]"))) close();
  };

  const close = () => {
    apply();
    flushFields();
    el.hidden = true;
    openId = null;
    document.removeEventListener("mousedown", onDown, true);
  };

  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      input.value = shown;
      fieldInputs.forEach((f) => { f.input.value = f.shown; });
      close();
    }
  });

  return {
    el,
    update,
    refreshFields,
    close,
    get openId() { return openId; },
    open(id, style, at, kind = "shape", text = "", mode = "full") {
      apply(); // anything typed for the previous connector
      flushFields();
      textFor = kind === "shape" && mode === "full" ? null : id;
      textName.textContent = kind === "group" ? "Title" : "Text";
      shown = text;
      input.value = text;
      openId = id;
      el.dataset.kind = kind;
      el.dataset.mode = mode;
      if (kind === "shape" && mode === "full") markShape(actions.shapeOf(id));
      showFields(id);
      el.removeAttribute("data-er");
      if (kind === "link" && (mode === "edit" || mode === "sequence")) showChoices(id);
      else arrows.replaceChildren();
      el.setAttribute("aria-label", kind === "link" ? "Connector style" : kind === "group" ? "Box style" : "Shape style");
      el.querySelectorAll<HTMLElement>(".dp-label").forEach((l) => {
        if (l.dataset.link) l.textContent = kind === "link" ? l.dataset.link : l.dataset.shape ?? "";
      });
      update(style);
      el.hidden = false;
      // Keep the picker inside the diagram box; if the box is narrower than it, centre it there.
      const room = (el.parentElement?.clientWidth ?? 0) - el.offsetWidth - 4;
      el.style.left = `${room < 4 ? (room + 4) / 2 : Math.max(4, Math.min(at.x - el.offsetWidth / 2, room))}px`;
      el.style.top = `${at.y + 6}px`;
      document.addEventListener("mousedown", onDown, true);
    },
  };
}
