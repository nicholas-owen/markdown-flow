/**
 * Pictures in the visual editor. Web pictures stay hidden behind a "Show" button until the
 * user asks (then every picture from that website shows, for this run of the app); pictures
 * beside the note are read from disk by the back end. See src/workspace/images.ts.
 */
import { imageSchema } from "@milkdown/kit/preset/commonmark";
import { $view } from "@milkdown/kit/utils";
import type { Node as PmNode } from "@milkdown/kit/prose/model";
import type { NodeView } from "@milkdown/kit/prose/view";
import { isTauri } from "../workspace/fs";
import { allowHost, classifyImage, isHostAllowed, localImage, onHostAllowed, webImage } from "../workspace/images";

/** The note being edited, for pictures given relative to it. Set by VisualEditor. */
let docPath: string | null = null;
export function setImageDocument(path: string | null) { docPath = path; }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export const imageView = $view(imageSchema.node, () => (initial: PmNode): NodeView => {
  let node = initial;
  let token = 0;
  const dom = el("span", "md-image");

  const picture = (src: string) => {
    const img = el("img");
    img.alt = node.attrs.alt ?? "";
    if (node.attrs.title) img.title = node.attrs.title;
    img.src = src;
    dom.replaceChildren(img);
  };

  const placeholder = (message: string, action?: { label: string; run: () => void }) => {
    const box = el("span", "img-blocked");
    box.title = node.attrs.src ?? "";
    box.append(el("span", "img-alt", node.attrs.alt || "Picture"), el("span", "img-why", message));
    if (action) {
      const b = el("button", "img-show", action.label);
      b.type = "button";
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", (e) => { e.preventDefault(); action.run(); });
      box.append(b);
    }
    dom.replaceChildren(box);
  };

  const show = (load: () => Promise<string>) => {
    const mine = ++token;
    placeholder("Loading…");
    load().then(
      (src) => { if (mine === token) picture(src); },
      (e) => { if (mine === token) placeholder(String((e as Error)?.message ?? e)); },
    );
  };

  const render = () => {
    token++;
    const source = classifyImage(String(node.attrs.src ?? ""), docPath);
    switch (source.kind) {
      case "inline":
        picture(source.src);
        return;
      case "none":
        placeholder(source.reason);
        return;
      case "local":
        if (!isTauri()) placeholder("Pictures on this computer are shown in the desktop app");
        else show(() => localImage(source.path));
        return;
      case "web": {
        const load = () => (isTauri() ? webImage(source.url) : Promise.resolve(source.url));
        if (isHostAllowed(source.host)) show(load);
        else placeholder(`Picture from ${source.host} not loaded`, { label: "Show", run: () => allowHost(source.host) });
        return;
      }
    }
  };

  const stop = onHostAllowed((host) => {
    const source = classifyImage(String(node.attrs.src ?? ""), docPath);
    if (source.kind === "web" && source.host.toLowerCase() === host) render();
  });
  render();

  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      const changed = next.attrs.src !== node.attrs.src || next.attrs.alt !== node.attrs.alt || next.attrs.title !== node.attrs.title;
      node = next;
      if (changed) render();
      return true;
    },
    destroy: stop,
    ignoreMutation: () => true,
    stopEvent: (e) => e.target instanceof HTMLButtonElement,
  };
});
