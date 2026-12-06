import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "../workspace/fs";

export type UpdateState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "available"; version: string; notes: string }
  | { phase: "downloading"; percent: number | null }
  | { phase: "error"; message: string };

const KEY = "mf-auto-update";
/** Wait this long after start-up before the first check, so it never slows opening the app. */
const FIRST_CHECK_MS = 8000;

const readAuto = () => {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
};

/** The text of a failure, shortened to one line for the interface. */
export const shortError = (e: unknown) => String((e as { message?: string })?.message ?? e).split("\n")[0].slice(0, 160);

type Pending = { version: string; downloadAndInstall: (cb: (e: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void) => Promise<void> };

/**
 * Looks for a newer release on GitHub, tells the user, and installs it on request. Checks
 * once shortly after start-up (unless turned off) and whenever asked. Does nothing in a
 * plain browser or while developing.
 */
export function useUpdater(say: (message: string) => void) {
  const [state, setState] = useState<UpdateState>({ phase: "idle" });
  const [auto, setAutoState] = useState(readAuto);
  /** True after a check the user asked for found nothing newer; shown in the About dialog. */
  const [upToDate, setUpToDate] = useState(false);
  const pending = useRef<Pending | null>(null);
  const busy = useRef(false);
  const sayRef = useRef(say);
  sayRef.current = say;

  /** `manual`: the user asked, so say the result even when there is nothing new. */
  const check = useCallback(async (manual: boolean) => {
    if (!isTauri()) { if (manual) sayRef.current("Updates are checked in the desktop app."); return; }
    if (busy.current) return;
    busy.current = true;
    if (manual) { setUpToDate(false); setState({ phase: "checking" }); }
    try {
      const { check: checkForUpdate } = await import("@tauri-apps/plugin-updater");
      const update = await checkForUpdate();
      if (update) {
        pending.current = update as unknown as Pending;
        setState({ phase: "available", version: update.version, notes: (update.body ?? "").trim() });
      } else {
        pending.current = null;
        setState({ phase: "idle" });
        if (manual) { setUpToDate(true); sayRef.current("You're up to date."); }
      }
    } catch (e) {
      // A failed automatic check (offline, no release yet) is not worth interrupting anyone for.
      setState(manual ? { phase: "error", message: shortError(e) } : { phase: "idle" });
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!auto || import.meta.env.DEV) return;
    const t = window.setTimeout(() => void check(false), FIRST_CHECK_MS);
    return () => window.clearTimeout(t);
  }, [auto, check]);

  /** Downloads the update, installs it, and restarts the app. */
  const install = useCallback(async () => {
    const update = pending.current;
    if (!update) return;
    let total = 0, done = 0;
    setState({ phase: "downloading", percent: null });
    try {
      await update.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data?.contentLength ?? 0;
        else if (e.event === "Progress") {
          done += e.data?.chunkLength ?? 0;
          setState({ phase: "downloading", percent: total ? Math.min(100, Math.round((done / total) * 100)) : null });
        }
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (e) {
      setState({ phase: "error", message: shortError(e) });
    }
  }, []);

  const dismiss = useCallback(() => setState({ phase: "idle" }), []);

  const setAuto = useCallback((on: boolean) => {
    setAutoState(on);
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* ignore */ }
  }, []);

  return { state, auto, setAuto, upToDate, check, install, dismiss };
}
