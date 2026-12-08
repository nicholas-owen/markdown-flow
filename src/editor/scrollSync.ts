import { useCallback, useMemo, useRef } from "react";
import type { LineTarget, SelItem } from "./selectionMirror";

/** What a pane tells the sync logic about itself. */
export interface PaneApi {
  scroller: HTMLElement;
  /** Document-space y of the top of each top-level block, in order. */
  tops: () => number[];
  /** Number of top-level blocks. */
  blockCount: () => number;
  /** Softly tint the line the cursor is on (or its twin from the other pane); null clears it. */
  setHighlight: (t: LineTarget | null) => void;
  /** Scroll a heading into view: `line` is its source line, `index` its order among headings. */
  reveal: (h: Place) => void;
  /** What is selected in this pane, block by block, or null when nothing is. */
  selection: () => SelItem[] | null;
  /** Highlight the same text here (or clear with null) while it is selected in the other pane. */
  mirror: (items: SelItem[] | null) => void;
  /** Called whenever this pane's selection changes. */
  subscribeSelection: (cb: () => void) => () => void;
  /** Called with the block holding this pane's cursor, or null when it has no focus. */
  subscribe: (cb: (t: LineTarget | null) => void) => () => void;
}

/** Somewhere to jump to: a line of the source, and which heading or note it is. */
export interface Place {
  line: number;
  index: number;
  note?: { text: string; nth: number };
  /** Show a note without taking the keyboard from the other pane. */
  keepFocus?: boolean;
}

type Which = "source" | "visual";

/**
 * Maps a scroll position in one pane to the matching position in the other by walking
 * the top-level blocks (heading, paragraph, list, table, ...) both panes share, so the
 * same paragraph stays level even though rendered blocks are taller than their source.
 * Falls back to a plain proportional mapping when the block counts disagree.
 */
export function mapScroll(from: PaneApi, to: PaneApi): number {
  const s = from.scroller.scrollTop;
  const fromMax = from.scroller.scrollHeight - from.scroller.clientHeight;
  const toMax = to.scroller.scrollHeight - to.scroller.clientHeight;
  if (fromMax <= 0 || toMax <= 0) return 0;
  if (s <= 0) return 0;
  if (s >= fromMax - 1) return toMax;

  const a = from.tops();
  const b = to.tops();
  if (a.length === 0 || a.length !== b.length) return (s / fromMax) * toMax;

  const fa = [0, ...a, from.scroller.scrollHeight];
  const fb = [0, ...b, to.scroller.scrollHeight];
  let i = 0;
  while (i < fa.length - 2 && fa[i + 1] <= s) i++;
  const span = fa[i + 1] - fa[i];
  const f = span > 0 ? Math.min(1, Math.max(0, (s - fa[i]) / span)) : 0;
  return Math.min(toMax, Math.max(0, fb[i] + f * (fb[i + 1] - fb[i])));
}

/**
 * Keeps two panes scrolled together. Only the pane the user is interacting with drives
 * the other, which prevents feedback loops without timers.
 */
export function useScrollSync() {
  const source = useRef<PaneApi | null>(null);
  const visual = useRef<PaneApi | null>(null);
  const active = useRef<Which | null>(null);
  const frame = useRef(0);

  const drive = useCallback((which: Which) => {
    if (active.current !== which) return;
    const from = which === "source" ? source.current : visual.current;
    const to = which === "source" ? visual.current : source.current;
    if (!from || !to) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      to.scroller.scrollTop = mapScroll(from, to);
    });
  }, []);

  // The block with the cursor in one pane is tinted in both, when the panes agree on blocks.
  const owner = useRef<Which | null>(null);
  const clearTimer = useRef(0);
  const link = useCallback((which: Which, target: LineTarget | null) => {
    window.clearTimeout(clearTimer.current);
    if (target == null) {
      // Only the pane that set the tint may clear it, and only after a short pause: a click in
      // one pane makes the other report "no cursor" a moment before the new cursor is known,
      // and that must not wipe a tint that is about to be redrawn.
      if (owner.current !== which) return;
      clearTimer.current = window.setTimeout(() => {
        owner.current = null;
        source.current?.setHighlight(null);
        visual.current?.setHighlight(null);
      }, 150);
      return;
    }
    owner.current = which;
    const own = which === "source" ? source.current : visual.current;
    const other = which === "source" ? visual.current : source.current;
    own?.setHighlight(target);
    other?.setHighlight(target);
  }, []);

  // Text selected in one pane is highlighted in the same place in the other, when the panes
  // agree on blocks. Only the pane that made the selection may clear the other's highlight.
  const selOwner = useRef<Which | null>(null);
  const mirrorSelection = useCallback((which: Which) => {
    const own = which === "source" ? source.current : visual.current;
    const other = which === "source" ? visual.current : source.current;
    const items = own?.selection() ?? null;
    if (!items) {
      if (selOwner.current !== which) return;
      selOwner.current = null;
      other?.mirror(null);
      return;
    }
    selOwner.current = which;
    other?.mirror(items);
  }, []);

  const attach = useCallback(
    (which: Which, ref: { current: PaneApi | null }) => (api: PaneApi | null) => {
      const prev = ref.current;
      if (prev) (prev.scroller as HTMLElement & { __syncOff?: () => void }).__syncOff?.();
      ref.current = api;
      if (!api) {
        // A pane went away (mode switch): clear the tint in the one that remains.
        const other = which === "source" ? visual.current : source.current;
        other?.setHighlight(null);
        other?.mirror(null);
        return;
      }
      const unsubCursor = api.subscribe((t) => link(which, t));
      const unsubSel = api.subscribeSelection(() => mirrorSelection(which));
      const unsub = () => { unsubCursor(); unsubSel(); };
      const el = api.scroller as HTMLElement & { __syncOff?: () => void };
      const claim = () => { active.current = which; };
      const onScroll = () => drive(which);
      const claimEvents = ["pointerenter", "pointerdown", "wheel", "touchstart", "focusin", "keydown"] as const;
      claimEvents.forEach((e) => el.addEventListener(e, claim, { passive: true }));
      el.addEventListener("scroll", onScroll, { passive: true });
      el.__syncOff = () => {
        unsub();
        claimEvents.forEach((e) => el.removeEventListener(e, claim));
        el.removeEventListener("scroll", onScroll);
      };
    },
    [drive, link, mirrorSelection],
  );

  /** Jump to a heading or a note. In Split the source pane leads and the visual pane follows. */
  const reveal = useCallback((h: Place) => {
    if (source.current) {
      active.current = "source";
      source.current.reveal(h);
      // Once the panes have scrolled together, open the note beside its bubble.
      if (h.note) window.setTimeout(() => visual.current?.reveal({ ...h, keepFocus: true }), 120);
    } else {
      visual.current?.reveal(h);
    }
  }, []);

  return useMemo(
    () => ({
      registerSource: attach("source", source),
      registerVisual: attach("visual", visual),
      reveal,
    }),
    [attach, reveal],
  );
}
