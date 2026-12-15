// Opens the screen each guide screenshot shows, then sets document.title to "ready".
const shot = window.__shot;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function find(test, what, tries = 60) {
  for (let i = 0; i < tries; i++) {
    const el = test();
    if (el) return el;
    await wait(100);
  }
  throw new Error(`Not found: ${what}`);
}
const byText = (sel, text) => () => Array.from(document.querySelectorAll(sel)).find((e) => e.textContent.trim().startsWith(text));
const click = async (sel, text) => (await find(text ? byText(sel, text) : () => document.querySelector(sel), text ?? sel)).click();

function type(input, value) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function run() {
  await find(() => document.querySelector(".mark"), "the app");
  await wait(600);
  switch (shot) {
    case "signin":
    case "code":
    case "repos":
      await click(".mark");
      await click(".menu-item", "GitHub");
      if (shot === "code") await click(".btn", "Sign in with GitHub");
      if (shot === "repos") {
        const input = await find(() => document.querySelector(".gdlg input"), "repository box");
        input.focus();
        input.click();
      }
      break;
    case "viewing-menu":
    case "draft-menu":
    case "main-changed":
    case "published":
    case "closed":
      await find(() => document.querySelector(".where-pill"), "pill");
      await wait(800);
      if (shot !== "published" && shot !== "closed") await click(".where-pill");
      break;
    case "send":
      await click(".where-pill");
      await click(".menu-item", "Send for review");
      await find(() => document.querySelector(".rdlg textarea")?.value, "the summary");
      type(document.querySelectorAll(".rdlg input")[1], "alex-kim");
      await wait(800);
      break;
    case "changes":
      await click(".where-pill");
      await click(".menu-item", "Changes");
      await wait(800);
      break;
    case "palette": {
      await find(() => document.querySelector(".where-pill"), "pill");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "p", ctrlKey: true, bubbles: true }));
      const input = await find(() => document.querySelector(".palette input"), "palette");
      type(input, ">github");
      break;
    }
    case "conflict":
      await find(() => document.querySelector(".where-pill"), "pill");
      await wait(1500);
      window.__moveHead();
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      await find(() => document.querySelector(".banner"), "conflict bar");
      break;
    default:
      await find(() => document.querySelector(".where-pill"), "pill");
  }
  await wait(900);
  document.activeElement?.blur?.();
  document.title = "ready";
}

run().catch((e) => { document.title = `failed: ${e.message}`; console.error(e); });
