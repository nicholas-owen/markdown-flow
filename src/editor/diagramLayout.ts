import { useCallback, useEffect, useState } from "react";

/** How Mermaid positions nodes and routes lines: dagre (curved) or ELK (right-angled). */
export type DiagramLayout = "dagre" | "elk";

export const DIAGRAM_LAYOUTS: { id: DiagramLayout; label: string; hint: string }[] = [
  { id: "dagre", label: "Dagre", hint: "Curved lines, quick" },
  { id: "elk", label: "ELK", hint: "Right-angled lines, tidier routing" },
];

const KEY = "mf-diagram-layout";

export function getDiagramLayout(): DiagramLayout {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "dagre" || v === "elk") return v;
  } catch { /* ignore */ }
  return "dagre";
}

/** The chosen layout, kept on <html> too so open diagrams can notice a change and redraw. */
export function useDiagramLayout() {
  const [layout, setLayoutState] = useState<DiagramLayout>(getDiagramLayout);
  useEffect(() => { document.documentElement.dataset.diagramLayout = layout; }, [layout]);
  const setLayout = useCallback((l: DiagramLayout) => {
    setLayoutState(l);
    try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  }, []);
  return { layout, setLayout };
}
