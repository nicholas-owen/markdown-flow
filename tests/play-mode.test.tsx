import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPlayKey, usePlay } from "../src/fx/usePlay";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const combo = { code: "KeyA", key: "a", ctrlKey: true, altKey: true, shiftKey: false, metaKey: false };

let playing = false;
let root: ReturnType<typeof createRoot>;
function Probe() {
  playing = usePlay(true);
  return null;
}

const press = async (init: KeyboardEventInit) => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  await act(async () => { window.dispatchEvent(e); });
  return e;
};

beforeEach(async () => {
  root = createRoot(document.createElement("div"));
  await act(async () => { root.render(createElement(Probe)); });
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
});

describe("hidden play mode", () => {
  it("uses Cmd on macOS and Ctrl elsewhere", () => {
    expect(isPlayKey(combo, false)).toBe(true);
    expect(isPlayKey(combo, true)).toBe(false);
    expect(isPlayKey({ ...combo, ctrlKey: false, metaKey: true }, true)).toBe(true);
    expect(isPlayKey({ ...combo, altKey: false }, false)).toBe(false);
    expect(isPlayKey({ ...combo, shiftKey: true }, false)).toBe(false);
    // The AltGr key, used to type letters such as á.
    expect(isPlayKey({ ...combo, getModifierState: (k: string) => k === "AltGraph" }, false)).toBe(false);
  });

  it("starts on the hidden key and any key ends it without reaching the app", async () => {
    await press(combo);
    expect(playing).toBe(true);
    expect(document.documentElement.dataset.play).toBe("on");

    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    const e = await press({ key: "x", code: "KeyX" });
    window.removeEventListener("keydown", seen);
    expect(playing).toBe(false);
    expect(e.defaultPrevented).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.play).toBeUndefined();
  });

  it("leaves ordinary typing alone", async () => {
    const e = await press({ key: "b", code: "KeyB" });
    expect(playing).toBe(false);
    expect(e.defaultPrevented).toBe(false);
  });
});
