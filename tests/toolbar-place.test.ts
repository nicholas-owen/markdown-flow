import { describe, expect, it } from "vitest";
import { placeBubble } from "../src/editor/toolbarPlace";

const pane = { left: 500, top: 100, right: 1000, bottom: 600 };
const size = { width: 400, height: 40 };

describe("floating toolbar position", () => {
  it("sits centred above the selection when there is room", () => {
    expect(placeBubble(pane, size, { x: 750, top: 300, bottom: 320 })).toEqual({ left: 550, top: 252 });
  });

  it("does not spill over either side of the panel", () => {
    expect(placeBubble(pane, size, { x: 520, top: 300, bottom: 320 }).left).toBe(504);
    expect(placeBubble(pane, size, { x: 990, top: 300, bottom: 320 }).left).toBe(596);
  });

  it("goes below a selection at the top of the panel", () => {
    expect(placeBubble(pane, size, { x: 750, top: 110, bottom: 130 }).top).toBe(138);
  });

  it("stays inside when the selection runs past both ends", () => {
    expect(placeBubble(pane, size, { x: 750, top: 20, bottom: 900 }).top).toBe(556);
  });
});
