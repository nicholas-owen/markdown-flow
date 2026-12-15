import { useCallback, useEffect, useState } from "react";
import { onProposalBranch, proposalView, type ProposalView } from "./proposals";

/**
 * Where the proposal of the file in front stands, asked of GitHub when the file changes, when
 * `version` changes (such as after a save) and when the window regains focus (never on a timer). Keeps the last answer while offline.
 */
export function useProposalView(path: string | null, version?: unknown) {
  const [view, setView] = useState<ProposalView | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!path || !onProposalBranch(path)) { setView(null); return; }
    let live = true;
    proposalView(path)
      .then((v) => { if (live) setView(v); })
      .catch((e) => console.warn("Could not check the proposal on GitHub:", e)); // offline, say: keep what is shown
    return () => { live = false; };
  }, [path, tick, version]);

  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  return { view, refresh };
}
