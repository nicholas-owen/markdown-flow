import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FocusMode from "../src/focus/FocusMode";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
const onExit = vi.fn();

beforeEach(async () => {
  onExit.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const page = createElement("div", { className: "ProseMirror", tabIndex: 0 }, createElement("textarea"));
  await act(async () => { root.render(createElement(FocusMode, { text: "", onExit, children: page })); });
  // Stands in for the editor, which takes Escape for itself.
  host.querySelector(".ProseMirror")!.addEventListener("keydown", (e) => e.preventDefault());
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
});

const escape = (selector: string) => {
  const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  host.querySelector(selector)!.dispatchEvent(e);
};

describe("Escape in focus mode", () => {
  it("leaves while writing, before the editor can take the key", () => {
    escape(".ProseMirror");
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("stays when something over the page used the key first", () => {
    const popup = (e: Event) => e.preventDefault();
    document.addEventListener("keydown", popup, true);
    escape(".ProseMirror");
    document.removeEventListener("keydown", popup, true);
    expect(onExit).not.toHaveBeenCalled();
  });

  it("leaves boxes inside the page to handle their own", () => {
    escape("textarea");
    expect(onExit).not.toHaveBeenCalled();
  });
});
