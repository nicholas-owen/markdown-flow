/**
 * Theme variables in a diagram's own `%%{init: {...}}%%` line. Chart colours that Mermaid has
 * no statement for (pie slices, XY series, quadrant fills) are kept there. The app draws every
 * diagram with its own init line first, so the diagram's line, read after it, wins.
 */

type Json = Record<string, unknown>;

const INIT = /%%\{\s*(?:init|initialize)\s*:\s*([\s\S]*?)\s*\}%%[ \t]*(?:\r?\n)?/g;
const FRONT = /^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/;

const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

function parseObject(text: string): Json | null {
  // Mermaid also takes single quotes, as many examples use.
  for (const t of [text, text.replace(/'/g, '"')]) {
    try {
      const v: unknown = JSON.parse(t);
      if (isObject(v)) return v;
    } catch { /* try the next form */ }
  }
  return null;
}

/** The diagram's own init settings: {} if it has none, null if written in a way not handled here. */
export function readInit(code: string): Json | null {
  const found = [...code.matchAll(INIT)];
  if (found.length === 0) return {};
  return found.length === 1 ? parseObject(found[0][1]) : null;
}

/** One theme variable, such as ["pie1"] or ["xyChart", "plotColorPalette"]. */
export function getThemeVariable(code: string, path: string[]): string | undefined {
  let v: unknown = readInit(code)?.themeVariables;
  for (const key of path) v = isObject(v) ? v[key] : undefined;
  return typeof v === "string" ? v : undefined;
}

/** Removes `path` from `obj`, and any object the removal leaves empty. */
function remove(obj: Json, path: string[]): void {
  const [key, ...rest] = path;
  if (!rest.length) { delete obj[key]; return; }
  const inner = obj[key];
  if (!isObject(inner)) return;
  remove(inner, rest);
  if (!Object.keys(inner).length) delete obj[key];
}

/**
 * Sets one theme variable, or removes it given null. The init line is added after any front
 * matter if there is none, and goes when nothing is left in it. Null if the diagram's init line
 * can't be read here (or there is more than one).
 */
export function setThemeVariable(code: string, path: string[], value: string | null): string | null {
  const init = readInit(code);
  if (!init) return null;
  const next = structuredClone(init);
  const full = ["themeVariables", ...path];
  if (value === null) remove(next, full);
  else {
    let at = next;
    for (const key of full.slice(0, -1)) {
      if (!isObject(at[key])) at[key] = {};
      at = at[key] as Json;
    }
    at[full[full.length - 1]] = value;
  }
  const line = Object.keys(next).length ? `%%{init: ${JSON.stringify(next)}}%%\n` : "";
  const found = [...code.matchAll(INIT)][0];
  if (found) return code.slice(0, found.index) + line + code.slice(found.index! + found[0].length);
  if (!line) return code;
  const head = FRONT.exec(code)?.[0] ?? "";
  return head + line + code.slice(head.length);
}
