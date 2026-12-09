// Loaded on demand by the visual editor; importing here keeps KaTeX out of the main bundle.
import "katex/dist/katex.min.css";
import type { KatexOptions } from "katex";
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { $remark } from "@milkdown/kit/utils";
import { katexOptionsCtx, math } from "@milkdown/plugin-math";
import { dollarsBackToText } from "./dollarFix";

const prices = $remark("dollarsBackToText", () => () => (tree) => dollarsBackToText(tree as never));

/**
 * KaTeX options for maths in the visual editor. The plugin's default is `{}`, and KaTeX then
 * throws on any mistake, such as an unknown command or a missing brace. The throw happens while
 * ProseMirror draws the note, so one typo left the whole visual view empty. With
 * `throwOnError: false` the formula's source is shown in red instead, as exports already do.
 * `trust` stays off (no `\href`, `\url` or `\includegraphics`) and the expansion limits stay at
 * KaTeX's defaults.
 */
export const KATEX_OPTIONS: KatexOptions = { throwOnError: false, trust: false };

/** Sets the options. Runs after `math`, whose own setup has already created the slot. */
const safeKatex: MilkdownPlugin = (ctx) => {
  ctx.set(katexOptionsCtx.key, KATEX_OPTIONS);
  return () => {};
};

export const plugins = [...math, safeKatex, prices].flat();
