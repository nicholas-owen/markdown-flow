import type { ChartField, ChartPart } from "./mermaidCharts";
import { FILLS, OUTLINES } from "./nodePalette";

export interface ChartPalette {
  el: HTMLDivElement;
  open(id: string, part: ChartPart, at: { x: number; y: number }): void;
  /** Shows the part's values again after a change, keeping what is being typed. */
  refresh(part: ChartPart): void;
  /** Puts the cursor in the first text or number box. */
  focusFirst(): void;
  close(): void;
  readonly openId: string | null;
}

/**
 * The picker shown beside a clicked part of a chart: a box per text or number, and colour
 * swatches. Enter, or leaving a box, applies it; Esc closes without applying.
 */
export function createChartPalette(onSet: (id: string, key: string, value: string | null) => void): ChartPalette {
  const el = document.createElement("div");
  el.className = "diagram-palette chart-palette";
  el.setAttribute("role", "dialog");
  el.hidden = true;
  const head = document.createElement("div");
  head.className = "dp-head";
  const rows = document.createElement("div");
  rows.className = "dp-fields";
  el.append(head, rows);

  let openId: string | null = null;
  /** The boxes shown, with the value each had when shown, to apply only what changed. */
  let boxes: { input: HTMLInputElement; key: string; shown: string }[] = [];

  const applyBox = (box: (typeof boxes)[number]) => {
    if (openId === null || box.input.value === box.shown) return;
    box.shown = box.input.value;
    onSet(openId, box.key, box.input.value);
  };
  const applyAll = () => boxes.forEach(applyBox);

  const box = (f: ChartField) => {
    const row = document.createElement("label");
    row.className = "dp-row dp-field";
    const name = document.createElement("span");
    name.className = "dp-label";
    name.textContent = f.label;
    const input = document.createElement("input");
    input.type = f.kind === "number" ? "number" : "text";
    input.spellcheck = false;
    input.value = f.value;
    input.dataset.key = f.key;
    if (f.kind === "number") {
      input.step = "any";
      if (f.min !== undefined) input.min = String(f.min);
      if (f.max !== undefined) input.max = String(f.max);
    }
    const entry = { input, key: f.key, shown: f.value };
    boxes.push(entry);
    input.addEventListener("change", () => applyBox(entry));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); applyBox(entry); } });
    row.append(name, input);
    return row;
  };

  /** A list to pick from: applied as soon as it changes. */
  const choice = (f: ChartField) => {
    const row = document.createElement("label");
    row.className = "dp-row dp-field";
    const name = document.createElement("span");
    name.className = "dp-label";
    name.textContent = f.label;
    const select = document.createElement("select");
    select.dataset.key = f.key;
    select.append(...(f.options ?? []).map(([value, text]) => new Option(text, value)));
    select.value = f.value;
    select.addEventListener("change", () => { if (openId) onSet(openId, f.key, select.value); });
    row.append(name, select);
    return row;
  };

  const swatches = (f: ChartField) => {
    const row = document.createElement("div");
    row.className = "dp-row";
    row.dataset.key = f.key;
    const name = document.createElement("span");
    name.className = "dp-label";
    name.textContent = f.label;
    const grid = document.createElement("div");
    grid.className = "dp-grid";
    row.append(name, grid);
    for (const value of [...(f.swatches === "outline" ? OUTLINES : FILLS), null]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = value ? "dp-swatch" : "dp-swatch dp-none";
      b.dataset.value = value ?? "";
      if (value) b.style.setProperty("--sw", value);
      const what = value ? `${f.label} ${value}` : `Default ${f.label.toLowerCase()}`;
      b.title = what;
      b.setAttribute("aria-label", what);
      b.addEventListener("click", () => { if (openId) onSet(openId, f.key, value); });
      (value ? grid : row).append(b);
    }
    return row;
  };

  const showColours = (part: ChartPart) => {
    for (const f of part.fields) {
      if (f.kind !== "colour") continue;
      rows.querySelectorAll<HTMLButtonElement>(`[data-key="${f.key}"] .dp-swatch`).forEach((b) => {
        b.setAttribute("aria-pressed", String(f.value.toLowerCase() === b.dataset.value));
      });
    }
  };

  const onDown = (e: MouseEvent) => {
    const t = e.target as Element;
    // A part of this same diagram opens its own picker instead; anything else closes this one.
    if (!el.contains(t) && !(el.parentElement?.contains(t) && t.closest?.(".diagram-out [data-chart]"))) close();
  };
  const close = () => {
    if (openId === null) return;
    applyAll();
    el.hidden = true;
    openId = null;
    boxes = [];
    document.removeEventListener("mousedown", onDown, true);
  };
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    boxes.forEach((b) => { b.input.value = b.shown; });
    close();
  });

  return {
    el,
    close,
    get openId() { return openId; },
    open(id, part, at) {
      close();
      openId = id;
      el.setAttribute("aria-label", part.title);
      head.textContent = part.title;
      rows.replaceChildren(...part.fields.map((f) => (f.kind === "colour" ? swatches(f) : f.kind === "choice" ? choice(f) : box(f))));
      showColours(part);
      el.hidden = false;
      // Inside the diagram box, as the shape picker is.
      const room = (el.parentElement?.clientWidth ?? 0) - el.offsetWidth - 4;
      el.style.left = `${room < 4 ? (room + 4) / 2 : Math.max(4, Math.min(at.x - el.offsetWidth / 2, room))}px`;
      el.style.top = `${at.y + 6}px`;
      document.addEventListener("mousedown", onDown, true);
    },
    refresh(part) {
      head.textContent = part.title;
      for (const f of part.fields) {
        const b = boxes.find((x) => x.key === f.key);
        // A box with something typed but not yet applied keeps it.
        if (b && (document.activeElement !== b.input || b.input.value === b.shown)) { b.input.value = f.value; b.shown = f.value; }
      }
      showColours(part);
      for (const f of part.fields) {
        const select = f.kind === "choice" ? rows.querySelector<HTMLSelectElement>(`select[data-key="${f.key}"]`) : null;
        if (select) select.value = f.value;
      }
    },
    focusFirst() {
      const first = boxes[0]?.input;
      first?.focus();
      first?.select();
    },
  };
}
