// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN, applyZoom, clampZoom, keepScrollPlace, onZoomChange, readZoom, saveZoom, stepZoom, wheelStepper, zoomKey,
} from "../src/editor/textZoom";
import { shortcutAllowed } from "../src/commands/keyContext";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const key = (k: string, mods: Partial<{ ctrl: boolean; meta: boolean; shift: boolean; alt: boolean; code: string }> = {}) => ({
  key: k, code: mods.code ?? "", ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, shiftKey: !!mods.shift, altKey: !!mods.alt,
});

afterEach(() => {
  localStorage.clear();
  document.documentElement.style.removeProperty("--mf-zoom");
});

describe("zoom levels", () => {
  it("go in 10% steps from 50% to 200%", () => {
    expect(stepZoom(100, 1)).toBe(110);
    expect(stepZoom(100, -1)).toBe(90);
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
    let z = 100;
    for (let i = 0; i < 30; i++) z = stepZoom(z, 1);
    expect(z).toBe(200);
    for (let i = 0; i < 30; i++) z = stepZoom(z, -1);
    expect(z).toBe(50);
  });

  it("round odd values onto a step and refuse nonsense", () => {
    expect(clampZoom(114)).toBe(110);
    expect(clampZoom(116)).toBe(120);
    expect(clampZoom(10)).toBe(50);
    expect(clampZoom(900)).toBe(200);
    expect(clampZoom(NaN)).toBe(ZOOM_DEFAULT);
    expect(clampZoom(Infinity)).toBe(ZOOM_DEFAULT);
  });

  it("are remembered between launches under mf-zoom, and 100% leaves nothing behind", () => {
    expect(readZoom()).toBe(100);
    saveZoom(130);
    expect(localStorage.getItem("mf-zoom")).toBe("130");
    expect(readZoom()).toBe(130);
    saveZoom(100);
    expect(localStorage.getItem("mf-zoom")).toBeNull();
    localStorage.setItem("mf-zoom", "lots");
    expect(readZoom()).toBe(100);
    localStorage.setItem("mf-zoom", "");
    expect(readZoom()).toBe(100);
    localStorage.setItem("mf-zoom", "5000");
    expect(readZoom()).toBe(200);
  });
});

describe("zoom keys", () => {
  const win = (e: ReturnType<typeof key>) => zoomKey(e, false);
  const mac = (e: ReturnType<typeof key>) => zoomKey(e, true);

  it("take Ctrl and the + key, with or without Shift, as on UK and US keyboards", () => {
    expect(win(key("=", { ctrl: true, code: "Equal" }))).toBe("in");
    expect(win(key("+", { ctrl: true, shift: true, code: "Equal" }))).toBe("in");
    // Some browsers report the unshifted character even with Shift held.
    expect(win(key("=", { ctrl: true, shift: true, code: "Equal" }))).toBe("in");
  });

  it("take layouts with a key of their own for + and -", () => {
    expect(win(key("+", { ctrl: true, code: "BracketRight" }))).toBe("in"); // German
    expect(win(key("-", { ctrl: true, code: "Slash" }))).toBe("out");
  });

  it("take Ctrl - and Ctrl 0, and the 0 key wherever it types something else", () => {
    expect(win(key("-", { ctrl: true, code: "Minus" }))).toBe("out");
    expect(win(key("_", { ctrl: true, shift: true, code: "Minus" }))).toBe("out");
    expect(win(key("0", { ctrl: true, code: "Digit0" }))).toBe("reset");
    expect(win(key("à", { ctrl: true, code: "Digit0" }))).toBe("reset"); // French
  });

  it("take the numeric keypad", () => {
    expect(win(key("+", { ctrl: true, code: "NumpadAdd" }))).toBe("in");
    expect(win(key("-", { ctrl: true, code: "NumpadSubtract" }))).toBe("out");
    expect(win(key("0", { ctrl: true, code: "Numpad0" }))).toBe("reset");
    // With Num Lock off the keypad's 0 is Insert, but its place is the same.
    expect(win(key("Insert", { ctrl: true, code: "Numpad0" }))).toBe("reset");
  });

  it("use Cmd on macOS, not Ctrl", () => {
    expect(mac(key("=", { meta: true }))).toBe("in");
    expect(mac(key("-", { meta: true }))).toBe("out");
    expect(mac(key("0", { meta: true }))).toBe("reset");
    expect(mac(key("=", { ctrl: true }))).toBeNull();
    expect(win(key("=", { meta: true }))).toBeNull();
  });

  it("leave other keys alone, and Ctrl+Alt+0 to the Visual editor", () => {
    expect(win(key("=", {}))).toBeNull();
    expect(win(key("0", { ctrl: true, alt: true, code: "Digit0" }))).toBeNull();
    expect(win(key("=", { ctrl: true, meta: true }))).toBeNull();
    expect(win(key("1", { ctrl: true, code: "Digit1" }))).toBeNull();
    expect(win(key("p", { ctrl: true, code: "KeyP" }))).toBeNull();
  });

  it("work wherever the keyboard is, even over a dialog or the palette", () => {
    for (const id of ["view.zoomIn", "view.zoomOut", "view.zoomReset"]) {
      for (const where of ["editor", "field", "dialog", "palette"] as const) expect(shortcutAllowed(id, where)).toBe(true);
    }
    expect(shortcutAllowed("file.close", "dialog")).toBe(false);
  });
});

describe("Ctrl and the mouse wheel", () => {
  it("take one step for each wheel notch, bigger when the wheel turns away", () => {
    const step = wheelStepper();
    expect(step(-100, 0, 0)).toBe(1);
    expect(step(100, 0, 1000)).toBe(-1);
    expect(step(3, 1, 2000)).toBe(-1); // a notch counted in lines
  });

  it("add up a touchpad pinch's small movements", () => {
    const step = wheelStepper();
    const got = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5].map((d, i) => step(-d, 0, i * 10));
    expect(got.filter((s) => s !== 0)).toEqual([1]);
  });

  it("start again when the gesture turns round or pauses", () => {
    const step = wheelStepper();
    expect(step(-60, 0, 0)).toBe(0);
    expect(step(60, 0, 10)).toBe(0); // turned round: the 60 in counts for nothing
    expect(step(-60, 0, 1000)).toBe(0); // a fresh gesture after a pause
    expect(step(-60, 0, 1010)).toBe(1);
  });
});

describe("applying a level", () => {
  it("sets --mf-zoom on the page, and each editor keeps its place around the change", () => {
    const order: string[] = [];
    const off = onZoomChange(() => {
      order.push(`before ${document.documentElement.style.getPropertyValue("--mf-zoom") || "unset"}`);
      return () => order.push(`after ${document.documentElement.style.getPropertyValue("--mf-zoom")}`);
    });
    applyZoom(120);
    expect(document.documentElement.style.getPropertyValue("--mf-zoom")).toBe("1.2");
    expect(order).toEqual(["before unset", "after 1.2"]);
    applyZoom(120); // no change, nothing to keep
    expect(order).toHaveLength(2);
    off();
    applyZoom(100);
    expect(order).toHaveLength(2);
    expect(document.documentElement.style.getPropertyValue("--mf-zoom")).toBe("1");
  });

  it("carries on when one editor fails to keep its place", () => {
    const later = vi.fn();
    const off1 = onZoomChange(() => { throw new Error("gone"); });
    const off2 = onZoomChange(() => later);
    applyZoom(150);
    expect(later).toHaveBeenCalledOnce();
    expect(document.documentElement.style.getPropertyValue("--mf-zoom")).toBe("1.5");
    off1(); off2();
  });
});

describe("keeping the scroll place", () => {
  // A scroller whose blocks are laid out by hand: each block's height is its base times `z`.
  const layout = (bases: number[]) => {
    const scroller = document.createElement("div");
    const blocks = bases.map(() => scroller.appendChild(document.createElement("p")));
    document.body.appendChild(scroller);
    let z = 1;
    let scrollTop = 0;
    Object.defineProperty(scroller, "scrollTop", { get: () => scrollTop, set: (v: number) => { scrollTop = v; }, configurable: true });
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    scroller.getBoundingClientRect = () => rect(50, 400);
    blocks.forEach((b, i) => {
      b.getBoundingClientRect = () => {
        const top = bases.slice(0, i).reduce((a, h) => a + h * z, 0);
        return rect(50 + top - scrollTop, bases[i] * z);
      };
    });
    return { scroller, blocks, setZoom: (v: number) => { z = v; }, get scrollTop() { return scrollTop; }, set scrollTop(v: number) { scrollTop = v; } };
  };
  afterEach(() => { document.body.innerHTML = ""; });

  it("keeps the block across the top at the top, the part scrolled past in proportion", () => {
    const l = layout([100, 100, 100, 100, 100]);
    l.scrollTop = 250; // halfway through the third block
    const restore = keepScrollPlace(l.scroller, () => l.blocks);
    l.setZoom(2);
    restore();
    expect(l.scrollTop).toBe(500); // still halfway through the third block, now 200 tall
  });

  it("stays at the very top", () => {
    const l = layout([100, 100]);
    const restore = keepScrollPlace(l.scroller, () => l.blocks);
    l.setZoom(1.5);
    restore();
    expect(l.scrollTop).toBe(0);
  });
});

describe("what zooms", () => {
  const css = read("src/styles.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
  const px = (body: string) => /font(?:-size)?:[^;]*\b\d+(?:\.\d+)?px/.test(body.replace(/calc\([^)]*\)/g, ""));

  it("the document's text sizes follow the zoom", () => {
    for (const r of rules.filter((r) => /\.ProseMirror|\.cm-/.test(r.selector))) {
      if (px(r.body)) throw new Error(`${r.selector} has a fixed text size`);
    }
    expect(rules.find((r) => r.selector === ".visual-host .ProseMirror")?.body).toContain("calc(15px * var(--z, 1))");
    expect(read("src/editor/SourceEditor.tsx")).toContain('fontSize: "calc(13px * var(--z, 1))"');
  });

  it("the interface does not", () => {
    for (const r of rules.filter((r) => /^\.(status|toolbar|titlebar|tab|side|rail|palette|menu)\b/.test(r.selector))) {
      expect(r.body, r.selector).not.toContain("--z");
      expect(r.body, r.selector).not.toContain("--mf-zoom");
    }
    // Only the editors pick the level up.
    expect(rules.filter((r) => r.body.includes("var(--mf-zoom")).map((r) => r.selector)).toEqual([".visual-host, .cm-host, .focus-shell"]);
  });

  it("drawn diagrams keep the size they inherit at 100%", () => {
    expect(rules.find((r) => r.selector === ".visual-host .diagram-out")?.body).toMatch(/font-size:\s*15px/);
    expect(rules.find((r) => r.selector === ".focus-shell .visual-host .diagram-out")?.body).toMatch(/font-size:\s*21px/);
  });

  it("the desktop app's web view does not zoom the page itself", () => {
    // Tauri leaves WebView2's zoom keys and Ctrl+wheel off unless a window asks for them.
    const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
    for (const w of conf.app.windows) expect(w.zoomHotkeysEnabled ?? false).toBe(false);
    expect(read("src-tauri/src/lib.rs")).not.toMatch(/zoom_hotkeys_enabled\(\s*true/);
  });
});
