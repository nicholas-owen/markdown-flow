import { useEffect, useState } from "react";
import { isMac } from "../commands/keys";

const MODIFIERS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph"]);

/** The hidden key: Ctrl+Alt+Shift+B, or Cmd+Option+Shift+B on macOS. */
export function isPlayKey(
  e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
  mac = isMac(),
): boolean {
  // e.code, because Option and AltGr change which character the key types.
  return e.code === "KeyB" && e.altKey && e.shiftKey && (mac ? e.metaKey : e.ctrlKey);
}

/**
 * Play mode: the window fades so the Blaster can be played across all of it. Any key ends it,
 * and goes no further, so nothing is typed into a document that can hardly be seen.
 */
export function usePlay(allowed: boolean): boolean {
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
      if (!playing) (document.activeElement as HTMLElement | null)?.blur?.();
      setOn(!playing);
    };
    // Capture, so this runs before the editors and the app's other shortcuts.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [allowed, playing]);

  useEffect(() => {
    if (!playing) return;
    document.documentElement.dataset.play = "on";
    return () => { delete document.documentElement.dataset.play; };
  }, [playing]);

  return playing;
}
