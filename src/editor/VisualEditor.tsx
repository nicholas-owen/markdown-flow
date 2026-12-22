import { useCallback, useEffect, useRef, useState } from "react";
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { history } from "@milkdown/kit/plugin/history";
import { listener, listenerCtx } from "@milkdown/kit/plugin/listener";
import { $prose, getMarkdown, replaceAll } from "@milkdown/kit/utils";
import { configureMarkdownStyle } from "./markdownStyle";
import { focusCurrent } from "./focusPlugin";
import { codeBlockExit } from "./codeBlockExit";
import { insertNote, noteLines, noteView, showNote } from "./noteView";
import { imageView, setImageDocument } from "./imageView";
import { wikiLinks, setWikiLinkHandlers, refreshWikiLinks, type WikiLinkHandlers } from "./wikiLinkPlugin";
import { trailing } from "@milkdown/kit/plugin/trailing";
import { detectNeeds } from "./extras";
import type { PaneApi } from "./scrollSync";
import FloatingToolbar from "./FloatingToolbar";
import InsertMenu from "./InsertMenu";
import { insertBlock, insertPosAt } from "./selectionFormat";
import { registerFindTarget } from "../find/find";
import { visualFindPlugin, visualFindTarget } from "../find/visualFind";
import { visualHitAt, visualSpellingPlugin, visualWordAtCursor } from "../spelling/visualSpelling";
import { findNear, outward, type LineTarget, type SelItem } from "./selectionMirror";
import { keepScrollPlace, onZoomChange } from "./textZoom";

interface Props {
  value: string;
  onChange: (v: string) => void;
  registerApi?: (api: PaneApi | null) => void;
  /** Opens and checks [[wiki links]]. Without it they are just styled text. */
  links?: WikiLinkHandlers;
  /** Where the note is saved, for pictures given relative to it. */
  docPath?: string | null;
}

interface Loaded {
  math: MilkdownPlugin[] | null;
  code: MilkdownPlugin[] | null;
  diagram: { plugins: MilkdownPlugin[] } | null;
}

const findInPage = $prose(visualFindPlugin);
const spelling = $prose(visualSpellingPlugin);

/** Smallest blocks of text: the "line" the cursor is on in the rendered page. */
const LEAF = "p, h1, h2, h3, h4, h5, h6, pre, td, th, li";

/**
 * Plain text of an element (no whitespace; equations and diagrams skipped), remembering
 * which text node and offset each character came from.
 */
function domPlain(block: Element) {
  const nodes: { node: Text; offset: number }[] = [];
  let plain = "";
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest(".katex-mathml, .diagram") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    const s = t.data;
    for (let i = 0; i < s.length; i++) {
      if (/\s/.test(s[i])) continue;
      plain += s[i];
      nodes.push({ node: t, offset: i });
    }
  }
  return { plain, nodes };
}

/**
 * The leaf whose text is `text`, searching the whole page and preferring the one nearest
 * to `pos` (0 to 1 down the page). Falls back to the smallest leaf that contains it.
 */
function findLeaf(root: Element, text: string, pos: number): Element | null {
  const total = (root.parentElement?.scrollHeight ?? 1) || 1;
  const rootTop = root.getBoundingClientRect().top;
  const want = pos * total;
  let exact: { el: Element; d: number } | null = null;
  let contains: { el: Element; len: number } | null = null;
  for (const el of Array.from(root.querySelectorAll(LEAF))) {
    const { plain } = domPlain(el);
    if (!plain) continue;
    if (plain === text) {
      const d = Math.abs(el.getBoundingClientRect().top - rootTop - want);
      if (!exact || d < exact.d) exact = { el, d };
    } else if (plain.length >= 8 && (plain.includes(text) || text.includes(plain)) && (!contains || plain.length < contains.len)) {
      contains = { el, len: plain.length };
    }
  }
  return exact?.el ?? contains?.el ?? null;
}


/**
 * Round-trip safety: Milkdown re-serialises Markdown in its own style, which can differ
 * from how the file was written. So we only report a change to the parent when the
 * serialised output differs from what the editor last produced itself. Merely opening a
 * file, or switching mode, never rewrites it.
 *
 * Math and diagrams are loaded lazily: the first time a document uses `$math$` or a
 * ```mermaid block, the matching plugin is fetched and the editor is rebuilt around the
 * same text (the cursor and undo history reset once, at that moment).
 */
export default function VisualEditor({ value, onChange, registerApi, links, docPath = null }: Props) {
  // Pictures are drawn as the editor is built, so the note's location is set first.
  setImageDocument(docPath);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const ready = useRef(false);
  // Last serialisation of the editor's own doc; changes equal to this are not user edits.
  const baseline = useRef<string | null>(null);
  // Last text we handed to the editor (or received from it).
  const known = useRef(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const latest = useRef(value);
  latest.current = value;
  const loaded = useRef<Loaded>({ math: null, code: null, diagram: null });
  const loading = useRef(false);
  // Bumped to rebuild the editor (after loading an extra, or when the theme changes).
  const [gen, setGen] = useState(0);

  const load = async (needs: ReturnType<typeof detectNeeds>) => {
    const L = loaded.current;
    if (needs.math && !L.math) L.math = (await import("./math")).plugins;
    if (needs.code && !L.code) L.code = (await import("./codeHighlight")).plugins;
    if (needs.diagram && !L.diagram) {
      const d = await import("./diagram");
      L.diagram = { plugins: d.plugins };
    }
  };

  useEffect(() => {
    let cancelled = false;
    let built: Editor | null = null;

    (async () => {
      await load(detectNeeds(latest.current));
      if (cancelled) return;
      const L = loaded.current;
      // The text the editor starts with; it may change while the editor is being built.
      let started = latest.current;
      let e = Editor.make()
        .config((ctx) => {
          ctx.set(rootCtx, host.current!);
          started = latest.current;
          ctx.set(defaultValueCtx, started);
          configureMarkdownStyle(ctx);
          // Diagrams are drawn by renderDiagram.ts, which configures Mermaid itself (strict).
          ctx.get(listenerCtx).markdownUpdated((_ctx, md) => {
            if (!ready.current || md === baseline.current) return;
            baseline.current = md;
            known.current = md;
            onChangeRef.current(md);
          });
        })
        .use(commonmark)
        .use(gfm)
        .use(history)
        .use(focusCurrent)
        .use(codeBlockExit)
        .use(wikiLinks)
        .use(noteLines)
        .use(noteView)
        .use(imageView)
        .use(findInPage)
        .use(spelling)
        .use(trailing) // always an empty paragraph after a final code block, so there is somewhere to click
        .use(listener);
      if (L.math) e = e.use(L.math);
      if (L.code) e = e.use(L.code);
      if (L.diagram) e = e.use(L.diagram.plugins);
      built = e;
      await e.create();
      if (cancelled) { e.destroy(); return; }
      editor.current = e;
      // A change made during the build was not applied by the effect below, so apply it now.
      if (latest.current !== started) e.action(replaceAll(latest.current));
      baseline.current = e.action(getMarkdown());
      known.current = latest.current;
      ready.current = true;
    })();

    return () => {
      cancelled = true;
      ready.current = false;
      editor.current = null;
      built?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gen]);

  // Hand the app's link opener to the editor, and redraw links when it changes (new file list).
  useEffect(() => {
    setWikiLinkHandlers(links ?? null);
    const e = editor.current;
    if (e && ready.current) refreshWikiLinks(e.action((ctx) => ctx.get(editorViewCtx)));
    return () => setWikiLinkHandlers(null);
  }, [links, gen]);

  // The first time the text needs math or a diagram, fetch it and rebuild once.
  useEffect(() => {
    const needs = detectNeeds(value);
    const L = loaded.current;
    if (loading.current || (!(needs.math && !L.math) && !(needs.code && !L.code) && !(needs.diagram && !L.diagram))) return;
    loading.current = true;
    load(needs).then(() => setGen((g) => g + 1)).catch(() => { /* leave the text as plain blocks */ }).finally(() => { loading.current = false; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Diagrams are drawn for one theme; redraw them when it changes.
  useEffect(() => {
    const mo = new MutationObserver(() => { if (loaded.current.diagram) setGen((g) => g + 1); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-diagram-layout"] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const el = host.current!;
    const pmEl = () => el.querySelector<HTMLElement>(".ProseMirror");
    const blockEls = () => {
      const all = Array.from(pmEl()?.children ?? []) as HTMLElement[];
      const last = all[all.length - 1];
      // the empty paragraph kept after a final code block is not a block of the document
      return last && last.tagName === "P" && !last.textContent && all.length > 1 && all[all.length - 2].tagName === "PRE" ? all.slice(0, -1) : all;
    };
    const base = () => el.getBoundingClientRect().top - el.scrollTop;

    // Soft tint behind one line of the page: the paragraph, list item or heading the cursor is
    // in, or its twin for the cursor's line in the source pane.
    const band = document.createElement("div");
    band.className = "block-hl";
    band.hidden = true;
    el.prepend(band);
    let target: LineTarget | null = null;
    let leaf: Element | null = null;
    const resolve = () => {
      const pm = pmEl();
      leaf = target && pm ? findLeaf(pm, target.text, target.pos) : null;
    };
    const paint = () => {
      if (!leaf || !leaf.isConnected) resolve();
      if (!leaf) { band.hidden = true; return; }
      const r = leaf.getBoundingClientRect();
      const host = el.getBoundingClientRect();
      band.style.top = `${r.top - base() - 3}px`;
      band.style.height = `${r.height + 6}px`;
      band.style.left = `${Math.max(4, r.left - host.left - 8)}px`;
      band.style.width = `${r.width + 16}px`;
      band.style.right = "auto";
      band.hidden = false;
    };
    // Typing elsewhere (or a rebuild, or a diagram finishing) reflows the page; keep the tint on its line.
    const mo = new MutationObserver(() => requestAnimationFrame(paint));
    mo.observe(el, { childList: true, subtree: true, characterData: true });

    const subs = new Set<(t: LineTarget | null) => void>();
    // null: this pane has no cursor (it lost focus). undefined: it has focus but the cursor's
    // line cannot be worked out right now (mid-drag), so leave the tint as it is.
    const cursorTarget = (): LineTarget | null | undefined => {
      const pm = pmEl();
      const sel = window.getSelection();
      if (!pm || !pm.contains(document.activeElement)) return null;
      if (!sel) return undefined;
      for (const node of [sel.anchorNode, sel.focusNode]) {
        if (!node || !pm.contains(node)) continue;
        let n: Node | null = node;
        while (n && n.parentNode !== pm) n = n.parentNode;
        const index = n ? blockEls().indexOf(n as HTMLElement) : -1;
        const start = node instanceof Element ? node : node.parentElement;
        const leaf = start?.closest(LEAF);
        if (index < 0 || !leaf || !pm.contains(leaf)) continue;
        const text = domPlain(leaf).plain;
        if (text) return { index, text, pos: (leaf.getBoundingClientRect().top - base()) / Math.max(1, el.scrollHeight) };
      }
      return undefined;
    };
    const emit = () => {
      const t = cursorTarget();
      if (t !== undefined) subs.forEach((cb) => cb(t));
    };

    const selSubs = new Set<() => void>();
    const selection = (): SelItem[] | null => {
      const pm = pmEl();
      const sel = window.getSelection();
      if (!pm || !sel || sel.isCollapsed || !sel.rangeCount || !pm.contains(document.activeElement)) return null;
      const r = sel.getRangeAt(0);
      if (!pm.contains(r.commonAncestorContainer)) return null;
      const items: SelItem[] = [];
      blockEls().forEach((el, index) => {
        if (!r.intersectsNode(el)) return;
        const { plain, nodes } = domPlain(el);
        let first = -1, last = -1;
        nodes.forEach((p, i) => {
          if (r.isPointInRange(p.node, p.offset) && r.isPointInRange(p.node, p.offset + 1)) {
            if (first < 0) first = i;
            last = i;
          }
        });
        if (first < 0) return;
        const top = nodes[first].node.parentElement?.getBoundingClientRect().top ?? 0;
        items.push({ index, text: plain.slice(first, last + 1), rel: first / Math.max(1, plain.length), pos: Math.max(0, (top - base()) / Math.max(1, el.scrollHeight)), whole: first === 0 && last === plain.length - 1 });
      });
      return items.length ? items : null;
    };

    // Highlight the text selected in the source pane, using the browser's highlight registry
    // (no change to the document). Where that is missing, tint the whole block instead.
    const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    const HighlightCtor = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    const mirror = (items: SelItem[] | null) => {
      if (registry && HighlightCtor) {
        registry.delete("mf-mirror");
        if (!items) return;
        const ranges: Range[] = [];
        const blocks = blockEls();
        for (const it of items) {
          for (const i of outward(it.index, blocks.length)) {
            const block = blocks[i];
            const range = document.createRange();
            if (it.whole && i === it.index) { range.selectNodeContents(block); ranges.push(range); break; }
            const { plain, nodes } = domPlain(block);
            const at = findNear(plain, it.text, it.rel);
            if (at < 0 || !nodes[at] || !nodes[at + it.text.length - 1]) continue;
            const end = nodes[at + it.text.length - 1];
            range.setStart(nodes[at].node, nodes[at].offset);
            range.setEnd(end.node, end.offset + 1);
            ranges.push(range);
            break;
          }
        }
        if (ranges.length) registry.set("mf-mirror", new HighlightCtor(...ranges));
      } else {
        target = items ? { index: items[0].index, text: items[0].text, pos: items[0].pos } : null; leaf = null;
        paint();
      }
    };
    const onSel = () => { emit(); selSubs.forEach((cb) => cb()); };
    const onFocusOut = () => window.setTimeout(emit, 0);
    document.addEventListener("selectionchange", onSel);
    el.addEventListener("focusout", onFocusOut);
    // When the text zoom changes, the paragraph (or heading, list item, table row) at the top
    // stays at the top.
    const unregisterZoom = onZoomChange(() => keepScrollPlace(el, () => el.querySelectorAll(`.ProseMirror > *, .ProseMirror :is(${LEAF}, tr)`)));

    registerApi?.({
      scroller: el,
      tops: () => blockEls().map((c) => c.getBoundingClientRect().top - base()),
      blockCount: () => blockEls().length,
      setHighlight: (t) => { target = t; leaf = null; paint(); },
      selection,
      mirror,
      subscribeSelection: (cb) => { selSubs.add(cb); return () => selSubs.delete(cb); },
      reveal: ({ index, note, keepFocus }) => {
        if (note) {
          const bubbles = Array.from(pmEl()?.querySelectorAll<HTMLElement>(".mf-note") ?? []);
          const mark = bubbles.filter((b) => b.title === (note.text || "Empty note"))[note.nth];
          if (!mark) return;
          el.scrollTop = Math.max(0, mark.getBoundingClientRect().top - base() - 80);
          mark.classList.add("flash");
          window.setTimeout(() => mark.classList.remove("flash"), 1600);
          // After the scroll has been reported, as scrolling puts an open note away.
          window.setTimeout(() => {
            const v = editor.current && ready.current ? editor.current.action((ctx) => ctx.get(editorViewCtx)) : null;
            if (v && mark.isConnected) showNote(v, mark, { focus: !keepFocus });
          }, 80);
          return;
        }
        const h = pmEl()?.querySelectorAll("h1,h2,h3,h4,h5,h6")[index];
        if (h) el.scrollTop = h.getBoundingClientRect().top - base() - 12;
      },
      subscribe: (cb) => { subs.add(cb); return () => subs.delete(cb); },
    });
    return () => {
      registerApi?.(null);
      mo.disconnect();
      document.removeEventListener("selectionchange", onSel);
      el.removeEventListener("focusout", onFocusOut);
      unregisterZoom();
      band.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getView = useCallback(
    () => (editor.current && ready.current ? editor.current.action((ctx) => ctx.get(editorViewCtx)) : null),
    [],
  );

  useEffect(() => registerFindTarget(visualFindTarget(getView, () => host.current)), [getView]);

  // Text changed from outside (source pane typing, file open): reload without echoing back.
  useEffect(() => {
    const e = editor.current;
    if (!e || !ready.current) return;
    if (value === known.current) return;
    known.current = value;
    e.action(replaceAll(value));
    baseline.current = e.action(getMarkdown());
  }, [value]);

  return (
    <>
      <div className="visual-host" ref={host} />
      <FloatingToolbar getView={getView} />
      <InsertMenu
        variant="visual"
        host={host}
        hasSelection={() => !(getView()?.state.selection.empty ?? true) && !window.getSelection()?.isCollapsed}
        at={(x, y) => {
          const v = getView();
          if (!v) return null;
          const pos = insertPosAt(v, x, y);
          return (what, diagram) => {
            if (what === "note") insertNote(v, pos);
            else { insertBlock(v, what, pos, diagram?.code); v.focus(); }
          };
        }}
        spellingAt={(underline) => {
          const v = getView();
          return v && visualHitAt(v, v.posAtDOM(underline, 0));
        }}
        spellingAtCursor={() => {
          const v = getView();
          const hit = v && visualWordAtCursor(v);
          if (!v || !hit) return null;
          const box = v.coordsAtPos(hit.from);
          return { hit, x: box.left, y: box.bottom };
        }}
      />
    </>
  );
}
