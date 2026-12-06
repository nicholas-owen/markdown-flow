// Loaded on demand by the visual editor; importing here keeps KaTeX out of the main bundle.
import "katex/dist/katex.min.css";
import { $remark } from "@milkdown/kit/utils";
import { math } from "@milkdown/plugin-math";
import { dollarsBackToText } from "./dollarFix";

const prices = $remark("dollarsBackToText", () => () => (tree) => dollarsBackToText(tree as never));

export const plugins = [...math, prices].flat();
