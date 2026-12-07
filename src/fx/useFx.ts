import { useCallback, useEffect, useState } from "react";

export type FxMode = "dots" | "lines" | "circles" | "sumi" | "blaster" | "off";

export const FX_MODES: { id: FxMode; label: string; hint: string }[] = [
  { id: "dots", label: "Dots", hint: "Drifting dots linked to the cursor" },
  { id: "lines", label: "Lines", hint: "Wiggles joined by lightning" },
  { id: "circles", label: "Circles", hint: "Floating rings" },
  { id: "sumi", label: "Sumi-e", hint: "Ink brush 流, edges flowing down" },
  { id: "blaster", label: "Blaster", hint: "Your pointer is a ship that shoots passing dots" },
  { id: "off", label: "Off", hint: "No animation" },
];

const KEY = "mf-fx";

function read(): FxMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "dots" || v === "lines" || v === "circles" || v === "sumi" || v === "blaster" || v === "off") return v;
    if (v === "on") return "dots"; // value written by the earlier on/off toggle
    if (v === "off") return "off";
  } catch { /* ignore */ }
  // Nothing saved: dots, unless the OS asks for reduced motion.
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "off" : "dots";
}

/** Which background animation is showing. */
export function useFx() {
  const [mode, setModeState] = useState<FxMode>(read);

  // Lets the stylesheet adapt to the chosen background (e.g. more see-through side panels).
  useEffect(() => { document.documentElement.dataset.fx = mode; }, [mode]);

  const setMode = useCallback((m: FxMode) => {
    setModeState(m);
    try { localStorage.setItem(KEY, m); } catch { /* ignore */ }
  }, []);

  return { mode, setMode };
}
