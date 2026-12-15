import { useCallback, useLayoutEffect, useState } from "react";
import { isMac } from "../commands/keys";

/**
 * Text zoom, as in VS Code: Ctrl and + or - (Cmd on macOS) makes the document text in the
 * editors bigger or smaller, and Ctrl+0 puts it back. One level for the whole app, remembered
 * between launches. The level is a percentage, kept on <html> as `--mf-zoom` (1 is 100%); the
 * editors' text sizes are written as `calc(15px * var(--mf-zoom, 1))`, so the app's own
 * interface, which never reads it, stays the same size.
 */
export const ZOOM_MIN = 50;
export const ZOOM_MAX = 200;
export const ZOOM_STEP = 10;
export const ZOOM_DEFAULT = 100;

const KEY = "mf-zoom";

/** A level on the 10% steps, within 50% to 200%. Anything unreadable is 100%. */
export function clampZoom(pct: number): number {
  if (!Number.isFinite(pct)) return ZOOM_DEFAULT;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(pct / ZOOM_STEP) * ZOOM_STEP));
}

/** One step bigger (1) or smaller (-1). */
export function stepZoom(pct: number, dir: 1 | -1): number {
  return clampZoom(clampZoom(pct) + dir * ZOOM_STEP);
}

export function readZoom(): number {
  try {
    const v = localStorage.getItem(KEY);
    if (v !== null && v.trim() !== "") return clampZoom(Number(v));
  } catch { /* storage unavailable */ }
  return ZOOM_DEFAULT;
}

export function saveZoom(pct: number) {
  try {
    if (pct === ZOOM_DEFAULT) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(pct));
  } catch { /* ignore */ }
}

export type ZoomAction = "in" | "out" | "reset";

interface KeyLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Which zoom a key press asks for, if any. The + key is Shift and = on UK and US keyboards, so
 * both Ctrl+= and Ctrl+Shift+= zoom in; layouts with a key of their own for + or - send that
 * character; the numeric keypad's + - and 0 count too. Alt must be up: Ctrl+Alt+0 is
 * "Normal text" in the Visual editor.
 */
export function zoomKey(e: KeyLike, mac = isMac()): ZoomAction | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey) return null;
  if (e.key === "=" || e.key === "+" || e.code === "NumpadAdd") return "in";
  if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") return "out";
  // The 0 key by its place too: on a French keyboard it types "à" unless Shift is held.
  if (e.key === "0" || e.code === "Digit0" || e.code === "Numpad0") return "reset";
  return null;
}

/**
 * Ctrl and the mouse wheel (or a touchpad pinch, which arrives the same way) zoom too. A wheel
 * notch is about 100 pixels, a pinch many small amounts: add them up and take one step for
 * every 100 so a pinch does not race to the limit. Returns 1 to zoom in, -1 out, 0 not yet.
 */
export function wheelStepper(threshold = 100) {
  let sum = 0;
  let last = 0;
  return (deltaY: number, deltaMode = 0, now = Date.now()): 1 | -1 | 0 => {
    if (now - last > 400) sum = 0; // a fresh gesture
    last = now;
    const px = deltaMode === 1 ? deltaY * 40 : deltaMode === 2 ? deltaY * 800 : deltaY;
    if (sum !== 0 && Math.sign(px) !== Math.sign(sum)) sum = 0; // turned round
    sum += px;
    if (Math.abs(sum) < threshold) return 0;
    const dir = sum < 0 ? 1 : -1; // wheel away from you, or fingers apart: bigger
    sum = 0;
    return dir;
  };
}

/**
 * Each editor keeps its place when the text changes size: called just before the change, it
 * notes what is at the top and returns how to bring that back afterwards.
 */
export type PlaceKeeper = () => () => void;
const keepers = new Set<PlaceKeeper>();

export function onZoomChange(keep: PlaceKeeper): () => void {
  keepers.add(keep);
  return () => { keepers.delete(keep); };
}

/** Sets the level on the page, keeping each editor's place. */
export function applyZoom(pct: number, root: HTMLElement = document.documentElement) {
  const value = String(clampZoom(pct) / 100);
  if (root.style.getPropertyValue("--mf-zoom") === value) return;
  const restore = [...keepers].map((keep) => { try { return keep(); } catch { return () => {}; } });
  root.style.setProperty("--mf-zoom", value);
  for (const r of restore) { try { r(); } catch { /* a pane that went away */ } }
}

/**
 * Keeps the block at the top of `scroller` at the top while its size changes. `blocks` lists the
 * candidates, outer ones before the ones inside them, so the innermost block across the top
 * edge wins; the part of it already scrolled past stays in proportion.
 */
export function keepScrollPlace(scroller: HTMLElement, blocks: () => Iterable<Element>): () => void {
  if (scroller.scrollTop <= 0) return () => {}; // at the top: stay there
  const top = scroller.getBoundingClientRect().top;
  let anchor: Element | null = null;
  let below: Element | null = null;
  for (const b of blocks()) {
    const r = b.getBoundingClientRect();
    if (r.height <= 0) continue;
    if (r.top <= top && r.bottom > top) anchor = b;
    else if (!below && r.top > top) below = b;
  }
  const el = anchor ?? below;
  if (!el) return () => {};
  const r = el.getBoundingClientRect();
  const frac = anchor ? (top - r.top) / r.height : 0;
  const gap = anchor ? 0 : r.top - top;
  return () => {
    if (!el.isConnected) return;
    const n = el.getBoundingClientRect();
    const t = scroller.getBoundingClientRect().top;
    scroller.scrollTop += n.top - t + frac * n.height - gap;
  };
}

/** The app's zoom level: kept, saved and applied to the page. */
export function useTextZoom() {
  const [zoom, setZoomState] = useState(readZoom);
  useLayoutEffect(() => { applyZoom(zoom); }, [zoom]);
  const setZoom = useCallback((pct: number) => {
    const next = clampZoom(pct);
    setZoomState(next);
    saveZoom(next);
  }, []);
  const zoomBy = useCallback((dir: 1 | -1) => {
    setZoomState((z) => { const next = stepZoom(z, dir); saveZoom(next); return next; });
  }, []);
  return { zoom, setZoom, zoomBy };
}
