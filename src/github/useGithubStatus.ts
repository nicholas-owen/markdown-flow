import { useCallback, useEffect, useState } from "react";
import { githubAvailable, githubStatus } from "./api";

export interface GithubState { signedIn: boolean; login: string | null }

/**
 * Whether GitHub is connected. Checked at start, whenever the window regains focus, and when
 * `refresh` is called (for example after the sign-in dialog closes). Offline or an expired
 * sign-in counts as not connected.
 */
export function useGithubStatus() {
  const [state, setState] = useState<GithubState>({ signedIn: false, login: null });

  const refresh = useCallback(async () => {
    if (!githubAvailable()) return;
    try {
      const s = await githubStatus();
      setState({ signedIn: s.signed_in, login: s.login });
    } catch {
      setState({ signedIn: false, login: null });
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  return { ...state, refresh };
}
