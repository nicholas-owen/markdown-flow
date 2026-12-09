/**
 * Links never navigate the app window. A link in a note or a diagram is a web address the
 * document's author chose, so the window must not follow it: that would replace the editor
 * with someone else's page, inside the app's own frame, with no address bar. Instead every
 * link's default action is cancelled, and a link in the document opens in the user's own
 * browser on Ctrl+click (Cmd+click on macOS), like wiki links do. The app's own links (About,
 * GitHub sign-in) keep their own click handlers.
 *
 * The Rust side also refuses any navigation away from the app and every new window, so this is
 * the friendly half of a two-part guard, not the only one.
 */

/** Where document content is drawn: the visual editor and its diagrams. */
const CONTENT = ".ProseMirror, .diagram";

/** The address of a link element, HTML (`href`) or SVG (`href` or `xlink:href`). */
export function linkHref(a: Element): string {
  return a.getAttribute("href") ?? a.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? a.getAttribute("xlink:href") ?? "";
}

/** The link an event happened on, if any. SVG links inside diagrams count. */
export function linkOf(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest("a") : null;
}

/** Only web addresses are ever handed to the browser; never javascript:, file: or data:. */
export const isWebAddress = (href: string) => /^https?:\/\//i.test(href.trim());

export type LinkDecision = { kind: "ignore" } | { kind: "block" } | { kind: "open"; url: string };

/** What a click on (or in) `target` should do. Pure, for testing. */
export function decideLinkClick(target: EventTarget | null, e: { ctrlKey: boolean; metaKey: boolean; button: number }): LinkDecision {
  const a = linkOf(target);
  if (!a) return { kind: "ignore" };
  const href = linkHref(a);
  const inContent = !!a.closest(CONTENT);
  if (inContent && e.button === 0 && (e.ctrlKey || e.metaKey) && isWebAddress(href)) return { kind: "open", url: href.trim() };
  return { kind: "block" };
}

/** Installs the guard on a document. Returns a function that removes it. */
export function installLinkGuard(doc: Document, open: (url: string) => void): () => void {
  const onClick = (e: MouseEvent) => {
    const d = decideLinkClick(e.target, e);
    if (d.kind === "ignore") return;
    e.preventDefault();
    if (d.kind === "open") open(d.url);
  };
  // Middle-click and other buttons would open a new window: never.
  const onAux = (e: MouseEvent) => { if (linkOf(e.target)) e.preventDefault(); };
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("auxclick", onAux, true);
  return () => {
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("auxclick", onAux, true);
  };
}
