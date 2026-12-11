import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useFx, type FxMode } from "../src/fx/useFx";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mode: FxMode | null = null;
function Probe() {
  mode = useFx().mode;
  return null;
}

async function mount() {
  const root = createRoot(document.createElement("div"));
  await act(async () => { root.render(createElement(Probe)); });
  await act(async () => { root.unmount(); });
}

afterEach(() => { localStorage.clear(); mode = null; });

describe("background animation", () => {
  it("starts off when nothing is saved", async () => {
    await mount();
    expect(mode).toBe("off");
  });

  it("keeps a background the user chose", async () => {
    localStorage.setItem("mf-fx", "sumi");
    await mount();
    expect(mode).toBe("sumi");
  });
});
