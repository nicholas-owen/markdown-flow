import { useEffect, useRef, useState } from "react";
import { githubAvailable, githubStatus } from "./api";
import { RepoInfo, listRepos } from "./repos";

const FRESH_MS = 60_000;

/**
 * The repositories the signed-in user can open, fetched when `wanted` turns true (for example
 * when the palette opens) and reused for a minute. Empty when not signed in or not on desktop.
 */
export function useRepos(wanted: boolean): RepoInfo[] {
  const [repos, setRepos] = useState<RepoInfo[]>([]);
  const fetchedAt = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    if (!wanted || !githubAvailable() || busy.current || Date.now() - fetchedAt.current < FRESH_MS) return;
    busy.current = true;
    (async () => {
      try {
        const s = await githubStatus();
        setRepos(s.signed_in ? await listRepos() : []);
        fetchedAt.current = Date.now();
      } catch { /* not signed in, or offline: show no repositories */ }
      finally { busy.current = false; }
    })();
  }, [wanted]);

  return repos;
}
