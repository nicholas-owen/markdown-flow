import { useEffect, useRef } from "react";
import { splitFrontMatter } from "../properties/frontMatter";
import { EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from "@codemirror/commands";
import { registerFindTarget } from "../find/find";
import { sourceFindField, sourceFindTarget } from "../find/sourceFind";
import { formatKeymap } from "./sourceFormat";
import { insertMarkdown } from "./sourceInsert";
import InsertMenu from "./InsertMenu";
import { noteTint } from "./sourceNotes";
import { sourceHitAt, sourceSpelling, sourceWordAtCursor } from "../spelling/sourceSpelling";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, ensureSyntaxTree, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { languages } from "@codemirror/language-data";
import type { PaneApi } from "./scrollSync";
import { findNear, outward, plainWithMap, type LineTarget, type SelItem } from "./selectionMirror";
import { onZoomChange } from "./textZoom";

// Text mirrored from a selection made in the visual pane.
const setMirror = StateEffect.define<{ from: number; to: number }[]>();
const mirrorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setMirror)) {
        return Decoration.set(
          e.value.filter((r) => r.to > r.from).map((r) => Decoration.mark({ class: "cm-mirror" }).range(r.from, r.to)),
          true,
        );
      }
    }
    return tr.docChanged ? Decoration.none : deco; // a stale highlight must not follow edits
  },
  provide: (f) => EditorView.decorations.from(f),
});

// The line that matches the cursor's line in the visual pane.
const setLineMark = StateEffect.define<number | null>();
const lineMarkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setLineMark)) {
        return e.value == null ? Decoration.none : Decoration.set([Decoration.line({ class: "cm-mirror-line" }).range(e.value)]);
      }
    }
    return tr.docChanged ? Decoration.none : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// All colours come from the design tokens, so light/dark switch with no extra work. Text and
// line height follow the text zoom (--z, see textZoom.ts).
const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: "var(--text)", fontSize: "calc(13px * var(--z, 1))" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "calc(24px * var(--z, 1))", overflow: "auto", position: "relative", isolation: "isolate" },
  ".cm-content": { padding: "16px 0", caretColor: "var(--accent)" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--text-muted)", border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 14px 0 8px" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--accent) 9%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text)" },
  "&.cm-focused": { outline: "none" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--select-bg) !important" },
  // Only the focused pane shows a selection and a current line, so the split view has one at a time.
  "&:not(.cm-focused) .cm-selectionBackground": { backgroundColor: "transparent !important" },
  "&:not(.cm-focused) .cm-activeLine, &:not(.cm-focused) .cm-activeLineGutter": { backgroundColor: "transparent" },
  ".cm-cursor": { borderLeftColor: "var(--accent)" },
  ".cm-note": { backgroundColor: "color-mix(in srgb, var(--accent) 16%, transparent)", borderRadius: "4px", boxDecorationBreak: "clone", padding: "1px 0" },
});

const highlight = HighlightStyle.define([
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], color: "var(--accent-text)", fontWeight: "600" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: "var(--text-muted)" },
  { tag: [t.link, t.url], color: "var(--accent-text)", textDecoration: "underline" },
  { tag: t.monospace, color: "var(--accent-text)" },
  { tag: t.quote, color: "var(--text-muted)" },
  // Code inside fences. Each language pack loads the first time a fence uses it.
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: "var(--tok-keyword)" },
  { tag: [t.string, t.regexp, t.special(t.string), t.docString], color: "var(--tok-string)" },
  { tag: [t.number, t.bool, t.null, t.atom, t.integer, t.float], color: "var(--tok-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--tok-comment)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: "var(--tok-function)" },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: "var(--tok-type)" },
  { tag: [t.propertyName, t.attributeName, t.labelName], color: "var(--tok-attr)" },
  { tag: [t.tagName, t.angleBracket], color: "var(--tok-tag)" },
]);

interface Props {
  value: string;
  onChange: (v: string) => void;
  registerApi?: (api: PaneApi | null) => void;
}

export default function SourceEditor({ value, onChange, registerApi }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const subs = new Set<(t: LineTarget | null) => void>();
    const selSubs = new Set<() => void>();
    let emitSoon = () => {};
    let emitSelSoon = () => {};

    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          drawSelection(),
          history(),
          // Ctrl+Shift+Z redoes on every system, as it does in the Visual editor.
          keymap.of([...formatKeymap, { key: "Mod-Shift-z", run: redo, preventDefault: true }, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          sourceFindField,
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          syntaxHighlighting(highlight),
          EditorView.lineWrapping,
          theme,
          mirrorField,
          lineMarkField,
          noteTint,
          sourceSpelling,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
            if (u.selectionSet || u.docChanged || u.focusChanged) { emitSoon(); emitSelSoon(); }
          }),
        ],
      }),
    });
    view.current = v;
    const unregisterFind = registerFindTarget(sourceFindTarget(v));

    // When the text zoom changes, the line at the top stays at the top. CodeMirror measures the
    // new line height on its next frame, and scrolls there once it has.
    const unregisterZoom = onZoomChange(() => {
      const box = v.scrollDOM.getBoundingClientRect();
      const pos = v.scrollDOM.scrollTop > 0 ? v.posAtCoords({ x: v.contentDOM.getBoundingClientRect().left + 1, y: box.top + 1 }, false) : null;
      return () => {
        v.requestMeasure();
        if (pos !== null) v.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 0 }) });
      };
    });

    // Top-level Markdown blocks (heading, paragraph, list, table, ...) as source ranges.
    const blocks = () => {
      const tree = ensureSyntaxTree(v.state, v.state.doc.length, 50);
      const out: { from: number; to: number }[] = [];
      if (!tree) return out;
      // The visual pane does not show front matter, so it is not a block to line up with.
      const fmEnd = splitFrontMatter(v.state.doc.toString()).raw.length;
      for (let n = tree.topNode.firstChild; n; n = n.nextSibling) {
        if (n.from < fmEnd) continue;
        // Link reference definitions have no rendered block.
        if (n.name === "LinkReference") continue;
        out.push({ from: n.from, to: n.to });
      }
      return out;
    };

    // The cursor's own line, as plain text, with the block it sits in. Blank lines and
    // code fences have no text and are not tracked.
    const cursorTarget = (): LineTarget | null => {
      if (!v.hasFocus) return null;
      const head = v.state.selection.main.head;
      const text = plainWithMap(v.state.doc.lineAt(head).text).plain;
      const index = blocks().findIndex((b) => b.from <= head && head <= b.to);
      return text && index >= 0 ? { index, text, pos: head / Math.max(1, v.state.doc.length) } : null;
    };

    // Tint the single line here that matches `t` (the cursor's line in the other pane). The
    // two panes may count blocks differently, so search outward from where the line should be.
    const markLine = (t: LineTarget | null) => {
      if (!t) { v.dispatch({ effects: setLineMark.of(null) }); return; }
      const doc = v.state.doc;
      const expected = Math.round(t.pos * (doc.lines - 1));
      let exact: number | null = null, loose: number | null = null;
      for (const i of outward(expected, doc.lines)) {
        const line = doc.line(i + 1);
        const plain = plainWithMap(line.text).plain;
        if (!plain) continue;
        if (plain === t.text) { exact = line.from; break; }
        if (loose == null && plain.length >= 8 && (t.text.includes(plain) || plain.includes(t.text))) loose = line.from;
      }
      v.dispatch({ effects: setLineMark.of(exact ?? loose) });
    };

    emitSoon = () => queueMicrotask(() => subs.forEach((cb) => cb(cursorTarget())));
    emitSelSoon = () => queueMicrotask(() => selSubs.forEach((cb) => cb()));

    // The selected text, block by block, as plain text (markers and spaces removed).
    const selection = (): SelItem[] | null => {
      const { from, to } = v.state.selection.main;
      if (!v.hasFocus || from === to) return null;
      const items: SelItem[] = [];
      blocks().forEach((b, index) => {
        const a = Math.max(from, b.from), z = Math.min(to, b.to);
        if (z <= a) return;
        const text = plainWithMap(v.state.sliceDoc(a, z)).plain;
        if (!text) return;
        items.push({ index, text, rel: (a - b.from) / Math.max(1, b.to - b.from), pos: a / Math.max(1, v.state.doc.length), whole: a <= b.from && z >= b.to });
      });
      return items.length ? items : null;
    };

    // Highlight in this pane the text that is selected in the other one. The block number is
    // only a hint: if that block does not hold the text, look at the neighbours.
    const mirror = (items: SelItem[] | null) => {
      const list = blocks();
      const ranges: { from: number; to: number }[] = [];
      for (const it of items ?? []) {
        for (const i of outward(it.index, list.length)) {
          const b = list[i];
          const { plain, map } = plainWithMap(v.state.sliceDoc(b.from, b.to));
          if (it.whole && i === it.index) { ranges.push({ from: b.from, to: b.to }); break; }
          const at = findNear(plain, it.text, it.rel);
          if (at < 0) continue;
          ranges.push({ from: b.from + map[at], to: b.from + map[at + it.text.length - 1] + 1 });
          break;
        }
      }
      v.dispatch({ effects: setMirror.of(ranges) });
    };

    registerApi?.({
      scroller: v.scrollDOM,
      tops: () => blocks().map((b) => v.lineBlockAt(b.from).top + v.documentPadding.top),
      blockCount: () => blocks().length,
      setHighlight: markLine,
      selection,
      mirror,
      subscribeSelection: (cb) => { selSubs.add(cb); return () => selSubs.delete(cb); },
      reveal: ({ line }) => {
        const ln = v.state.doc.line(Math.min(line + 1, v.state.doc.lines));
        v.dispatch({
          selection: { anchor: ln.from },
          effects: EditorView.scrollIntoView(ln.from, { y: "start", yMargin: 12 }),
        });
        v.focus();
      },
      subscribe: (cb) => { subs.add(cb); return () => subs.delete(cb); },
    });
    return () => {
      registerApi?.(null);
      unregisterFind();
      unregisterZoom();
      v.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pull in changes that came from elsewhere (visual editor, file open).
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const current = v.state.doc.toString();
    if (current !== value) {
      v.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    }
  }, [value]);

  return (
    <>
      <div className="cm-host" ref={host} />
      <InsertMenu
        variant="source"
        host={host}
        hasSelection={() => !!view.current && !view.current.state.selection.main.empty}
        at={(x, y) => {
          const v = view.current;
          if (!v) return null;
          const pos = v.posAtCoords({ x, y }, false);
          return (what, diagram) => insertMarkdown(v, what, pos, diagram);
        }}
        spellingAt={(underline) => {
          const v = view.current;
          return v && sourceHitAt(v, v.posAtDOM(underline));
        }}
        spellingAtCursor={() => {
          const v = view.current;
          const hit = v && sourceWordAtCursor(v);
          const box = hit && v.coordsAtPos(hit.from);
          return hit && box ? { hit, x: box.left, y: box.bottom } : null;
        }}
      />
    </>
  );
}
