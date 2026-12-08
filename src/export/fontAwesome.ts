/**
 * Font Awesome Free (version 6) for diagrams: `fa:fa-car`, `fab:fa-github` and so on become
 * drawings inside the diagram itself, so they show in exports without any font. The icons are
 * built into the app and loaded only when a diagram uses one.
 */
import type { IconifyJSON } from "@iconify/types";

/** Names from earlier Font Awesome versions that people still type. */
export const OLD_NAMES: Record<string, string> = {
  cog: "gear", cogs: "gears", home: "house", search: "magnifying-glass", times: "xmark",
  "shield-alt": "shield-halved", "check-circle": "circle-check", "times-circle": "circle-xmark",
  "info-circle": "circle-info", "question-circle": "circle-question", "exclamation-circle": "circle-exclamation",
  "exclamation-triangle": "triangle-exclamation", "user-circle": "circle-user", "sign-in-alt": "right-to-bracket",
  "sign-out-alt": "right-from-bracket", "trash-alt": "trash-can", edit: "pen-to-square", save: "floppy-disk",
  "external-link-alt": "up-right-from-square", sync: "rotate", "sync-alt": "rotate",
  "cloud-upload-alt": "cloud-arrow-up", "cloud-download-alt": "cloud-arrow-down", "map-marker-alt": "location-dot",
  "file-alt": "file-lines", "shopping-cart": "cart-shopping", "tachometer-alt": "gauge", "mobile-alt": "mobile-screen-button",
};

/** Whether the code names a Font Awesome icon. */
export const usesIcons = (code: string): boolean => /\bfa[brs]?:(?:fa-)?[a-z]/.test(code);

/**
 * One pack from several, earlier ones winning a shared name, with the old names added. Each icon
 * keeps its own size, which differs between sets.
 */
export function combine(prefix: string, packs: IconifyJSON[]): IconifyJSON {
  const out: IconifyJSON = { prefix, icons: {}, aliases: {} };
  for (const pack of [...packs].reverse()) {
    for (const [name, icon] of Object.entries(pack.icons)) out.icons[name] = { width: pack.width, height: pack.height, ...icon };
    Object.assign(out.aliases!, pack.aliases);
  }
  for (const [old, now] of Object.entries(OLD_NAMES)) {
    if (!out.icons[old] && !out.aliases![old] && (out.icons[now] || out.aliases![now])) out.aliases![old] = { parent: now };
  }
  return out;
}

const solid = async () => (await import("@iconify-json/fa6-solid/icons.json")).default as unknown as IconifyJSON;
const regular = async () => (await import("@iconify-json/fa6-regular/icons.json")).default as unknown as IconifyJSON;
const brands = async () => (await import("@iconify-json/fa6-brands/icons.json")).default as unknown as IconifyJSON;

/**
 * Mermaid looks icons up as "fa-car" (from `fa:fa-car`) in labels and as "car" (`fa:car`) in
 * architecture diagrams, so both spellings are provided.
 */
async function pack(prefix: string, sets: (() => Promise<IconifyJSON>)[]): Promise<IconifyJSON> {
  const out = combine(prefix, await Promise.all(sets.map((load) => load())));
  for (const name of [...Object.keys(out.icons), ...Object.keys(out.aliases!)]) out.aliases![`fa-${name}`] = { parent: name };
  return out;
}

let registered = false;

export function registerFontAwesome(mermaid: { registerIconPacks: (packs: { name: string; loader: () => Promise<IconifyJSON> }[]) => void }): void {
  if (registered) return;
  registered = true;
  mermaid.registerIconPacks([
    // Plain "fa" covers solid icons and, as older diagrams expect, brand names too.
    { name: "fa", loader: () => pack("fa", [solid, brands]) },
    { name: "fas", loader: () => pack("fas", [solid]) },
    { name: "far", loader: () => pack("far", [regular]) },
    { name: "fab", loader: () => pack("fab", [brands]) },
  ]);
}
