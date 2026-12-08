import { useEffect, useState, type MutableRefObject } from "react";
import { isMac } from "../commands/keys";

const MODIFIERS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph"]);

/** The hidden key: Ctrl+Alt+A, or Cmd+Option+A on macOS. */
export function isPlayKey(
  e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"> & { getModifierState?: (key: string) => boolean },
  mac = isMac(),
): boolean {
  // The AltGr key types letters such as á with A, so it does not count.
  if (e.getModifierState?.("AltGraph")) return false;
  // e.code, because Option and Ctrl+Alt can change which character the key types.
  return e.code === "KeyA" && e.altKey && !e.shiftKey && (mac ? e.metaKey : e.ctrlKey);
}

/** Takes a key during play; returns false to let it end play mode as usual. */
export type PlayKeys = (e: KeyboardEvent) => boolean;

/**
 * Play mode: the window fades so the Blaster can be played across all of it. Any key ends it,
 * and goes no further, so nothing is typed into a document that can hardly be seen.
 */
export function usePlay(allowed: boolean, keys?: MutableRefObject<PlayKeys | null>): boolean {
  const [on, setOn] = useState(false);
  const playing = on && allowed;

  useEffect(() => {
    if (!allowed) return;
    const onKey = (e: KeyboardEvent) => {
      if (MODIFIERS.has(e.key)) return;
      if (!playing && (!isPlayKey(e) || document.querySelector(".scrim"))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      // The game over screen uses letters and Space.
      if (playing && keys?.current?.(e)) return;
      if (!playing) (document.activeElement as HTMLElement | null)?.blur?.();
      setOn(!playing);
    };
    // Capture, so this runs before the editors and the app's other shortcuts.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [allowed, playing, keys]);

  useEffect(() => {
    if (!playing) return;
    document.documentElement.dataset.play = "on";
    return () => { delete document.documentElement.dataset.play; };
  }, [playing]);

  return playing;
}
