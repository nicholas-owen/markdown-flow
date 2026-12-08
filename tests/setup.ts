// The test page does no layout, so it has no way to measure text. The editors ask for
// measurements from timers (to keep the cursor in view), and without these an error is thrown
// outside any test, which fails the whole run.
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;
  Range.prototype.getClientRects = () => Object.assign([] as DOMRect[], { item: () => null }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = rect;
}
