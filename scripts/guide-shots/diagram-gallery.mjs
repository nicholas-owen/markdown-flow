// Writes DIAGRAMS.md, the diagram gallery, from diagram-examples.js: one picture of each type, as
// markdown-flow draws it, and the code that draws it. The pictures come from
//   npm run guide-shots -- --diagrams   and   npm run guide-shots -- --diagrams --dark
// which also run this. On its own: node scripts/guide-shots/diagram-gallery.mjs
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GROUPS, EXAMPLES } from "./diagram-examples.js";

const PICTURES = "assets/guides/feature";
const FEATURES = "https://github.com/nicholas-owen/markdown-flow/blob/main/FEATURES.md#diagrams";
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-");

const missing = EXAMPLES.flatMap((e) => [`${e.id}.png`, `${e.id}_dark.png`]).filter((f) => !existsSync(path.join(PICTURES, f)));
if (missing.length) throw new Error(`Pictures not made yet: ${missing.join(", ")}`);

const out = [
  "# Diagram gallery",
  "",
  `One example of each of the ${EXAMPLES.length} kinds of diagram markdown-flow can draw, as it draws them, with the code that draws it.`,
  "",
  "**To use one:** choose **Diagram** from the insert menu and pick its type, then replace the starter code with the example's. Or paste it in Source view, between a ` ```mermaid ` line and a ` ``` ` line. Then change the words to your own: in the Visual view you can click most parts of a diagram to change them.",
  "",
  `What you can change by clicking, for each type, is in the [feature guide](${FEATURES}).`,
  "",
  "## Contents",
  "",
  ...GROUPS.map((g) => `- [${g.name}](#${slug(g.name)}): ${g.examples.map((e) => `[${e.name}](#${slug(e.name)})`).join(", ")}`),
];

for (const g of GROUPS) {
  out.push("", `## ${g.name}`);
  for (const e of g.examples) {
    out.push(
      "",
      `### ${e.name}`,
      "",
      `${e.about}.`,
      "",
      `![${e.alt}](${PICTURES}/${e.id}.png)`,
      "",
      "```",
      e.code,
      "```",
    );
  }
}

writeFileSync("DIAGRAMS.md", `${out.join("\n")}\n`);
console.log(`DIAGRAMS.md: ${EXAMPLES.length} diagrams`);
