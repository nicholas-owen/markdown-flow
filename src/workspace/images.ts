/**
 * Where a picture in a note comes from, and how the app may show it.
 *
 * The page cannot load anything from the web itself (the app's Content Security Policy), so a
 * note cannot report to a tracking server just by being opened. Web pictures are fetched by
 * the back end only after the user asks (src-tauri/src/images.rs), and pictures beside a note
 * are read by the back end from inside the folders the user opened.
 */
import { isRemotePath } from "./backends";
import { fetchImage, readImage } from "./fs";

export type ImageSource =
  /** A picture written into the note itself (data:image/...), shown as it is. */
  | { kind: "inline"; src: string }
  /** A picture on the web: shown only when the user asks. */
  | { kind: "web"; url: string; host: string }
  /** A picture on this computer, beside the note or at a full path. */
  | { kind: "local"; path: string }
  /** Not shown, and why. */
  | { kind: "none"; reason: string };

const INLINE = /^data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,]/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WINDOWS_ABSOLUTE = /^[a-z]:[\\/]/i;

/** `rel` resolved against the folder of `doc`, with "." and ".." worked out. */
export function resolveBeside(doc: string, rel: string): string | null {
  const sep = doc.includes("\\") ? "\\" : "/";
  const absolute = WINDOWS_ABSOLUTE.test(rel) || rel.startsWith("/");
  const base = absolute ? [] : doc.split(/[\\/]/).slice(0, -1);
  const parts = absolute ? rel.split(/[\\/]/) : [...base, ...rel.split(/[\\/]/)];
  const out: string[] = [];
  for (const [i, p] of parts.entries()) {
    if (p === "." || (p === "" && i > 0)) continue;
    if (p === "..") {
      if (out.length <= 1) return null; // above the drive or root
      out.pop();
    } else out.push(p);
  }
  const joined = out.join(sep);
  return rel.startsWith("/") && sep === "/" ? (joined.startsWith("/") ? joined : `/${joined}`) : joined;
}

/** How the picture `src` in the note at `doc` (null for an unsaved note) may be shown. */
export function classifyImage(src: string, doc: string | null): ImageSource {
  const s = src.trim();
  if (!s) return { kind: "none", reason: "No picture address" };
  if (INLINE.test(s)) return { kind: "inline", src: s };
  if (/^https?:\/\//i.test(s)) {
    try { return { kind: "web", url: s, host: new URL(s).host }; }
    catch { return { kind: "none", reason: "Not a picture address" }; }
  }
  // Network paths would make the computer sign in to another machine to fetch them.
  if (s.startsWith("\\\\") || s.startsWith("//")) return { kind: "none", reason: "Pictures on network shares are not shown" };
  let path = s;
  if (/^file:/i.test(s)) {
    try {
      const u = new URL(s);
      if (u.host) return { kind: "none", reason: "Pictures on network shares are not shown" };
      path = decodeURIComponent(u.pathname).replace(/^\/([a-z]:)/i, "$1");
    } catch { return { kind: "none", reason: "Not a picture address" }; }
  } else if (SCHEME.test(s) && !WINDOWS_ABSOLUTE.test(s)) {
    return { kind: "none", reason: "Not a picture address" };
  } else {
    try { path = decodeURIComponent(s.replace(/[?#].*$/, "")); } catch { path = s; }
  }
  if (WINDOWS_ABSOLUTE.test(path)) path = path.replace(/\//g, "\\");
  if (WINDOWS_ABSOLUTE.test(path) || path.startsWith("/")) {
    const full = resolveBeside(path, path);
    return full ? { kind: "local", path: full } : { kind: "none", reason: "Not a picture address" };
  }
  if (!doc || isRemotePath(doc)) return { kind: "none", reason: "Pictures beside a note are shown once the note is saved on this computer" };
  const full = resolveBeside(doc, path);
  return full ? { kind: "local", path: full } : { kind: "none", reason: "Not a picture address" };
}

/** Hosts the user chose to see pictures from, for this run of the app. */
const allowedHosts = new Set<string>();
const ALLOWED_EVENT = "mf-image-hosts";

export const isHostAllowed = (host: string) => allowedHosts.has(host.toLowerCase());

/** Shows pictures from `host` for the rest of this run, including ones already on screen. */
export function allowHost(host: string) {
  allowedHosts.add(host.toLowerCase());
  window.dispatchEvent(new CustomEvent(ALLOWED_EVENT, { detail: host.toLowerCase() }));
}

export function onHostAllowed(fn: (host: string) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(ALLOWED_EVENT, h);
  return () => window.removeEventListener(ALLOWED_EVENT, h);
}

/** Web pictures already fetched this run (by address), so redrawing does not fetch again. */
const fetched = new Map<string, Promise<string>>();
const MAX_CACHED = 100;

export function webImage(url: string): Promise<string> {
  let p = fetched.get(url);
  if (!p) {
    p = fetchImage(url);
    p.catch(() => fetched.delete(url));
    fetched.set(url, p);
    if (fetched.size > MAX_CACHED) fetched.delete(fetched.keys().next().value as string);
  }
  return p;
}

export const localImage = (path: string) => readImage(path);
