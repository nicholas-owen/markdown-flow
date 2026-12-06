import { common } from "lowlight";
import clojure from "highlight.js/lib/languages/clojure";
import dart from "highlight.js/lib/languages/dart";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import julia from "highlight.js/lib/languages/julia";
import powershell from "highlight.js/lib/languages/powershell";
import scala from "highlight.js/lib/languages/scala";

/** Languages highlighted in the visual editor and in exports: highlight.js "common" plus extras. */
export const languages = { ...common, clojure, dart, dockerfile, julia, powershell, scala };
