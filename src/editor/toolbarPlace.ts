export interface Box { left: number; top: number; right: number; bottom: number }

const GAP = 8;
const EDGE = 4;

/**
 * Where the bubble goes: centred above the selection, or below it when there is no room above,
 * and always inside the panel.
 */
export function placeBubble(
  pane: Box,
  size: { width: number; height: number },
  selection: { x: number; top: number; bottom: number },
): { left: number; top: number } {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const above = selection.top - size.height - GAP;
  const top = above >= pane.top + EDGE ? above : selection.bottom + GAP;
  return {
    left: clamp(selection.x - size.width / 2, pane.left + EDGE, pane.right - size.width - EDGE),
    top: clamp(top, pane.top + EDGE, pane.bottom - size.height - EDGE),
  };
}
