// Captures the screenshots in assets/guides/github/ for GITHUB-GUIDE.md, and with --diagrams the
// diagram examples in assets/guides/feature/ (from diagram-examples.js), and writes DIAGRAMS.md.
// Needs the dev server (npm run dev) and Microsoft Edge or Google Chrome. Nothing contacts GitHub:
// the page fakes it (scripts/guide-shots/index.html).
//   node scripts/guide-shots/capture.mjs            all shots
//   node scripts/guide-shots/capture.mjs send       one shot
//   node scripts/guide-shots/capture.mjs --diagrams [pie ...]   diagram examples
//   add --dark for the dark theme, saved as <name>_dark.png
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const diagrams = process.argv.includes("--diagrams");
const OUT = path.resolve(diagrams ? "assets/guides/feature" : "assets/guides/github");
const BASE = "http://localhost:1420/scripts/guide-shots/";
const PORT = 9333;
// What each picture shows: the whole window, or only the parts named (CSS selectors), with a
// margin. page: the screen to open, when it isn't the shot's own name.
// pill: also save the toolbar pill alone, as pill-<name>.png, for the guide's table; pillOnly: just that.
// width: the window's width for this shot (strips are taken narrower, so their text stays readable).
const SHOTS = {
  signin: { parts: [".gdlg"] },
  code: { parts: [".gdlg"] },
  repos: { parts: [".gdlg"] },
  viewing: { pill: true },
  "viewing-menu": { parts: [".where-pill", ".where-menu"] },
  "draft-menu": { parts: [".where-pill", ".where-menu"], pill: "draft" },
  send: { parts: [".gdlg"] },
  changes: { parts: [".gdlg"] },
  review: { pill: true, pillOnly: true },
  "main-changed": { parts: [".where-pill", ".where-menu"], pill: true, width: 1440 },
  conflict: { parts: [".banner"], width: 900, margin: 8 },
  published: { parts: [".banner"], width: 900, margin: 8 },
  closed: { parts: [".banner"], width: 900, margin: 8 },
  "published-pill": { page: "published", pill: "published", pillOnly: true },
  "closed-pill": { page: "closed", pill: "closed", pillOnly: true },
  palette: { parts: [".palette"] },
};
/** The width of every pill picture, in CSS pixels: room for the longest, "Main changed". */
const PILL_WIDTH = 156;
const BROWSERS = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
];

const browser = BROWSERS.find((b) => existsSync(b));
if (!browser) throw new Error("No Edge or Chrome found");
const dark = process.argv.includes("--dark");
const named = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const { EXAMPLES } = diagrams ? await import("./diagram-examples.js") : { EXAMPLES: [] };
const wanted = named.length ? named : diagrams ? EXAMPLES.map((e) => e.id) : Object.keys(SHOTS);
mkdirSync(OUT, { recursive: true });

const profile = mkdtempSync(path.join(tmpdir(), "mf-shots-"));
const proc = spawn(browser, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--headless=new", "--hide-scrollbars", "--no-first-run", "--window-size=1280,800", "about:blank"], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await wait(200);
  }
  throw new Error("The browser did not start");
}

const ws = new WebSocket(await target());
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let next = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++next;
  pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1.5, mobile: false });
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });

let failed = 0;
async function ready() {
  let title = "";
  for (let i = 0; i < 100 && title !== "ready" && !title.startsWith("failed"); i++) {
    await wait(150);
    title = (await send("Runtime.evaluate", { expression: "document.title", returnByValue: true })).result.value;
  }
  return title;
}
async function rect(selector) {
  return (await send("Runtime.evaluate", { returnByValue: true, expression: `(() => {
    const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
    return r ? { x: r.left, y: r.top, width: r.width, height: r.height, scale: 1 } : null;
  })()` })).result.value;
}

if (diagrams) {
  // The page sizes itself to the diagram: a tall window, so nothing is cut off.
  await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 2000, deviceScaleFactor: 1.5, mobile: false });
  for (const id of wanted) {
    await send("Page.navigate", { url: `${BASE}diagrams.html?d=${encodeURIComponent(id)}${dark ? "&theme=dark" : ""}` });
    const title = await ready();
    const clip = title === "ready" ? await rect("#card") : null;
    if (!clip) { console.error(`${id}: ${title || "timed out"}`); failed++; continue; }
    const { data } = await send("Page.captureScreenshot", { format: "png", clip });
    const file = `${id}${dark ? "_dark" : ""}.png`;
    writeFileSync(path.join(OUT, file), Buffer.from(data, "base64"));
    console.log(file);
  }
  wanted.length = 0; // nothing else to capture
  // Once every picture is made, the gallery page is written from the same list.
  if (!named.length && !failed) {
    try { await import("./diagram-gallery.mjs"); } catch (e) { console.error(e.message); }
  }
}

for (const shot of wanted) {
  const want = SHOTS[shot];
  if (!want) { console.error(`${shot}: no such shot`); failed++; continue; }
  await send("Emulation.setDeviceMetricsOverride", { width: want.width ?? 1280, height: 800, deviceScaleFactor: 1.5, mobile: false });
  await send("Page.navigate", { url: `${BASE}?shot=${want.page ?? shot}${dark ? "&theme=dark" : ""}` });
  let title = "";
  for (let i = 0; i < 100 && title !== "ready" && !title.startsWith("failed"); i++) {
    await wait(150);
    title = (await send("Runtime.evaluate", { expression: "document.title", returnByValue: true })).result.value;
  }
  if (title !== "ready") { console.error(`${shot}: ${title || "timed out"}`); failed++; continue; }
  const box = async (parts, margin) => (await send("Runtime.evaluate", { returnByValue: true, expression: `(() => {
    const rs = ${JSON.stringify(parts)}.flatMap((s) => Array.from(document.querySelectorAll(s))).map((e) => e.getBoundingClientRect()).filter((r) => r.width);
    if (!rs.length) return null;
    const x = Math.max(0, Math.min(...rs.map((r) => r.left)) - ${margin}), y = Math.max(0, Math.min(...rs.map((r) => r.top)) - ${margin});
    const right = Math.min(innerWidth, Math.max(...rs.map((r) => r.right)) + ${margin}), bottom = Math.min(innerHeight, Math.max(...rs.map((r) => r.bottom)) + ${margin});
    return { x, y, width: right - x, height: bottom - y, scale: 1 };
  })()` })).result.value;
  const save = async (name, clip) => {
    const { data } = await send("Page.captureScreenshot", clip ? { format: "png", clip } : { format: "png" });
    const file = `${name}${dark ? "_dark" : ""}.png`;
    writeFileSync(path.join(OUT, file), Buffer.from(data, "base64"));
    console.log(file);
  };
  let clip = want.parts ? await box(want.parts, want.margin ?? 28) : null;
  if (want.parts && !clip) { console.error(`${shot}: nothing to crop to`); failed++; continue; }
  if (!want.pillOnly) await save(shot, clip);
  if (want.pill) {
    // The table shows each state alone (no proposal title), on its own in the toolbar, and every
    // picture is the same size with the pill at its left. Viewers scale pictures to fit a column,
    // so pictures of different widths would show the pills at different heights.
    await send("Runtime.evaluate", { expression: `document.head.insertAdjacentHTML("beforeend",
      "<style>.where-repo{display:none} .toolbar *{visibility:hidden} .toolbar .where-pill, .toolbar .where-pill *{visibility:visible} .where-menu{display:none}</style>")` });
    await wait(200);
    const pill = await box([".where-pill"], 6);
    if (pill) await save(`pill-${want.pill === true ? shot : want.pill}`, { ...pill, width: PILL_WIDTH });
  }
}

ws.close();
proc.kill();
await wait(500);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* the browser may still hold it */ }
process.exit(failed ? 1 : 0);
