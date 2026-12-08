// Bello Book's Markdown editor: CodeMirror 6, loaded only when someone edits
// a note. It shows Markdown with light styling (bigger headings, bold, links,
// highlights and the note's own text colors) while the file stays plain text.
// The toolbar talks to it through EditorApi, using the pure edits in mdEdit.ts.

import { useEffect, useRef } from "react";
import { Annotation, EditorState, Transaction } from "@codemirror/state";
import type { Extension, Range } from "@codemirror/state";
import { Decoration, EditorView, MatchDecorator, ViewPlugin, keymap, placeholder } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, redo, undo } from "@codemirror/commands";
import { HighlightStyle, Language, LanguageSupport, defineLanguageFacet, syntaxHighlighting } from "@codemirror/language";
import { GFM, parser as markdownParser } from "@lezer/markdown";
import { tags as t } from "@lezer/highlight";
import { HEX_COLOR, continueMarkup, diffText, indentLines, insertLink, listKind, moveCell, toggleMark } from "../../lib/mdEdit.js";
import type { EditState } from "../../lib/mdEdit.js";

export interface EditorApi {
  getState(): EditState;
  /** Applies a toolbar edit as one undoable change, and puts the cursor where the edit says. */
  apply(next: EditState): void;
  focus(): void;
  undo(): void;
  redo(): void;
  /** Replaces the whole text from outside (a newer copy arrived): not undoable, and not a change to save. */
  replaceAll(text: string): void;
}

// Markdown with GitHub's extras (tables, task lists, strikethrough), straight from the Lezer parser.
// (CodeMirror's own Markdown package brings HTML, CSS and JavaScript highlighters along, three times the size.)
const markdownSupport = new LanguageSupport(new Language(defineLanguageFacet({ commentTokens: { block: { open: "<!--", close: "-->" } } }), markdownParser.configure(GFM), [], "markdown"));

/** Marks a change that came from outside, so it isn't sent back to be saved. */
const external = Annotation.define<boolean>();

const style = HighlightStyle.define([
  { tag: t.heading1, fontSize: "1.55em", fontWeight: "700", lineHeight: "1.35" },
  { tag: t.heading2, fontSize: "1.3em", fontWeight: "700" },
  { tag: t.heading3, fontSize: "1.14em", fontWeight: "700" },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--bello-link)" },
  { tag: t.monospace, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "0.9em", backgroundColor: "var(--bello-code-bg)", borderRadius: "4px" },
  { tag: t.quote, color: "var(--muted-ink)", fontStyle: "italic" },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: "var(--bello-marker)" },
]);

// Obsidian's extras, which CodeMirror's Markdown doesn't know: ==highlights==, [[links]], #tags, and color tags.
const extras = new MatchDecorator({
  regexp: /==(?=\S)[^=\n]+?==|!?\[\[[^\]\n]+\]\]|(?<=^|\s)#[\p{L}_][\p{L}\p{N}_/-]*|<span style="color: ?(#[0-9a-fA-F]{3,8});?">([^<\n]*)<\/span>|<mark style="background(?:-color)?: ?(#[0-9a-fA-F]{3,8});?">([^<\n]*)<\/mark>/gu,
  decorate: (add, from, to, m) => {
    const whole = m[0];
    if (whole.startsWith("==")) return add(from, to, Decoration.mark({ class: "cm-bello-hl" }));
    if (whole.includes("[[")) return add(from, to, Decoration.mark({ class: "cm-bello-wikilink" }));
    if (whole.startsWith("#")) return add(from, to, Decoration.mark({ class: "cm-bello-tag" }));
    const hex = m[1] ?? m[3];
    const inner = m[2] ?? m[4] ?? "";
    if (!hex || !HEX_COLOR.test(hex)) return;
    const innerFrom = from + whole.indexOf(">") + 1;
    const innerTo = innerFrom + inner.length;
    // The tags fade back; the words between show the color they'll have when read.
    add(from, innerFrom, Decoration.mark({ class: "cm-bello-htmltag" }));
    if (innerTo > innerFrom) add(innerFrom, innerTo, Decoration.mark({ attributes: { style: m[1] ? `color: ${hex}` : `background: ${hex}; color: #3a322b; border-radius: 3px` } }));
    add(innerTo, to, Decoration.mark({ class: "cm-bello-htmltag" }));
  },
});

const extrasPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = extras.createDeco(view);
    }
    update(u: ViewUpdate) {
      this.decorations = extras.updateDeco(u, this.decorations);
    }
  },
  { decorations: (v) => v.decorations },
);

// Each "> [!type]" line takes its callout's pastel, so callouts read as boxes while writing too.
const calloutLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view);
    }
    build(view: EditorView): DecorationSet {
      const out: Range<Decoration>[] = [];
      // The properties block at the top (--- ... ---): CodeMirror's Markdown reads it as a heading, so it's styled as properties instead.
      const doc = view.state.doc;
      let frontEnd = 0;
      if (doc.lines > 1 && doc.line(1).text === "---") {
        for (let n = 2; n <= Math.min(doc.lines, 200); n++) {
          if (doc.line(n).text === "---") {
            frontEnd = n;
            break;
          }
        }
      }
      for (const { from, to } of view.visibleRanges) {
        for (let pos = from; pos <= to; ) {
          const line = view.state.doc.lineAt(pos);
          if (line.number <= frontEnd) out.push(Decoration.line({ class: "cm-bello-front" }).range(line.from));
          else if (/^>\s*\[![\w-]+\]/.test(line.text)) out.push(Decoration.line({ class: "cm-bello-callout" }).range(line.from));
          else if (line.text.startsWith(">")) out.push(Decoration.line({ class: "cm-bello-quote" }).range(line.from));
          // Table rows in a fixed-width font, so the tidied columns line up while writing.
          else if (/^\s*\|/.test(line.text)) out.push(Decoration.line({ class: "cm-bello-table" }).range(line.from));
          pos = line.to + 1;
        }
      }
      return Decoration.set(out);
    }
  },
  { decorations: (v) => v.decorations },
);

const theme = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "var(--page-ink)", fontSize: "var(--bello-size, 17px)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-body)", lineHeight: "1.75", overflow: "visible" },
  ".cm-content": { padding: "12px 4px 40vh", caretColor: "var(--page-ink)", maxWidth: "70ch", margin: "0 auto" },
  ".cm-line": { padding: "0 2px" },
  ".cm-cursor": { borderLeftColor: "var(--page-ink)", borderLeftWidth: "2px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--bello-selection) !important" },
  ".cm-placeholder": { color: "var(--muted-ink)", fontStyle: "italic" },
  ".cm-bello-hl": { backgroundColor: "var(--bello-hl)", borderRadius: "3px" },
  ".cm-bello-wikilink": { color: "var(--bello-link)", textDecoration: "underline dotted", textUnderlineOffset: "3px" },
  ".cm-bello-tag": { color: "var(--bello-tag-ink)", backgroundColor: "var(--bello-tag-bg)", borderRadius: "999px", padding: "0 0.3em" },
  ".cm-bello-htmltag": { color: "var(--bello-marker)", fontSize: "0.78em" },
  ".cm-bello-callout": { backgroundColor: "var(--bello-callout-bg)", borderRadius: "10px 10px 0 0", fontWeight: "600" },
  ".cm-bello-quote": { backgroundColor: "var(--bello-quote-bg)" },
  ".cm-bello-front": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "0.82em", backgroundColor: "var(--bello-code-bg)" },
  ".cm-bello-front, .cm-bello-front *": { fontWeight: "400 !important", color: "var(--muted-ink) !important", textDecoration: "none !important" },
  ".cm-bello-front span": { fontSize: "inherit !important" },
  ".cm-bello-table": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "0.86em" },
});

interface Props {
  initialText: string;
  apiRef: React.RefObject<EditorApi | null>;
  onChange(text: string): void;
  onSelection(state: EditState): void;
  label: string;
  readOnly?: boolean;
}

export function BelloEditor({ initialText, apiRef, onChange, onSelection, label, readOnly = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onChange, onSelection });
  handlers.current = { onChange, onSelection };

  useEffect(() => {
    const read = (s: EditorState): EditState => ({ text: s.doc.toString(), from: s.selection.main.from, to: s.selection.main.to });
    const applyTo = (view: EditorView, next: EditState, annotations?: Annotation<unknown>[]) => {
      const cur = view.state.doc.toString();
      const change = diffText(cur, next.text);
      view.dispatch({
        changes: change.from === change.to && !change.insert ? undefined : change,
        selection: { anchor: Math.min(next.from, next.text.length), head: Math.min(next.to, next.text.length) },
        scrollIntoView: true,
        annotations,
        userEvent: "input.bello",
      });
    };
    // Keys for the most-used tools, like a document editor.
    const run = (fn: (s: EditState) => EditState | null) => (view: EditorView) => {
      const next = fn(read(view.state));
      if (!next) return false;
      applyTo(view, next);
      return true;
    };
    const belloKeys = keymap.of([
      { key: "Mod-b", run: run((s) => toggleMark(s, "bold")) },
      { key: "Mod-i", run: run((s) => toggleMark(s, "italic")) },
      { key: "Mod-k", run: run(insertLink) },
      { key: "Mod-Shift-h", run: run((s) => toggleMark(s, "highlight")) },
      { key: "Enter", run: run(continueMarkup) },
      // Tab moves between table cells and indents list items; elsewhere it leaves the editor, so keyboards aren't trapped.
      { key: "Tab", run: run((s) => moveCell(s, 1) ?? (listKind(s) ? indentLines(s, 1) : null)) },
      { key: "Shift-Tab", run: run((s) => moveCell(s, -1) ?? (listKind(s) ? indentLines(s, -1) : null)) },
    ]);
    const extensions: Extension[] = [
      history(),
      belloKeys,
      keymap.of([...defaultKeymap, ...historyKeymap]),
      markdownSupport,
      syntaxHighlighting(style),
      extrasPlugin,
      calloutLines,
      EditorView.lineWrapping,
      placeholder("Start writing… # for a heading, - for a list, [[ to link a note"),
      theme,
      EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "true", autocapitalize: "sentences" }),
      EditorState.readOnly.of(readOnly),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && !u.transactions.some((tr) => tr.annotation(external))) handlers.current.onChange(u.state.doc.toString());
        if (u.docChanged || u.selectionSet) handlers.current.onSelection(read(u.state));
      }),
    ];
    const view = new EditorView({ state: EditorState.create({ doc: initialText, extensions }), parent: host.current! });
    apiRef.current = {
      getState: () => read(view.state),
      apply: (next) => {
        applyTo(view, next);
        view.focus();
      },
      focus: () => view.focus(),
      undo: () => {
        undo(view);
        view.focus();
      },
      redo: () => {
        redo(view);
        view.focus();
      },
      replaceAll: (text) => {
        if (text === view.state.doc.toString()) return;
        const head = Math.min(view.state.selection.main.head, text.length);
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: head }, annotations: [external.of(true), Transaction.addToHistory.of(false)] });
      },
    };
    handlers.current.onSelection(read(view.state));
    return () => {
      apiRef.current = null;
      view.destroy();
    };
    // The editor is made once per note; later text arrives through replaceAll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={host} className="bello-editor min-h-[50dvh]" />;
}
