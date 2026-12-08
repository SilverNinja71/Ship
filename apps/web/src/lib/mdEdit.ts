// Bello Book's toolbar, as plain text edits: every button takes the note's
// Markdown and the selection, and gives back new Markdown and a new selection.
// Nothing here knows about the editor, so it's all unit-tested, and a note
// stays plain Markdown that Obsidian opens (colors use the inline HTML that
// Obsidian and its Highlightr plugin write).

/** The note's text and the selection in it (from <= to; equal for a cursor). */
export interface EditState {
  text: string;
  from: number;
  to: number;
}

export type ListKind = "bullet" | "number" | "task";
export type Align = "left" | "center" | "right" | null;

/** Text colors and highlighters that suit the Ink & Paper pastels and stay readable on dark themes. */
export const TEXT_COLORS: readonly { name: string; hex: string }[] = [
  { name: "Berry", hex: "#C2557A" },
  { name: "Tangerine", hex: "#C46A2B" },
  { name: "Honey", hex: "#9C7A12" },
  { name: "Matcha", hex: "#3F8A55" },
  { name: "Sky", hex: "#3A82B5" },
  { name: "Lavender", hex: "#8460C2" },
];

/** Highlightr's own pastel set (8-digit hex: the last two are the see-through part). */
export const HIGHLIGHT_COLORS: readonly { name: string; hex: string }[] = [
  { name: "Pink", hex: "#FFB8EBA6" },
  { name: "Peach", hex: "#FFCFA3A6" },
  { name: "Mint", hex: "#BBFABBA6" },
  { name: "Sky", hex: "#ADCCFFA6" },
  { name: "Lilac", hex: "#D2B3FFA6" },
];

export const HEX_COLOR = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const clampState = (s: EditState): EditState => {
  const from = Math.max(0, Math.min(s.from, s.to, s.text.length));
  const to = Math.min(s.text.length, Math.max(s.from, s.to, from));
  return { text: s.text, from, to };
};

/** Replaces text[a, b) and returns the new text. */
const splice = (text: string, a: number, b: number, insert: string) => text.slice(0, a) + insert + text.slice(b);

export const lineStart = (text: string, pos: number) => text.lastIndexOf("\n", pos - 1) + 1;
export function lineEnd(text: string, pos: number): number {
  const i = text.indexOf("\n", pos);
  return i < 0 ? text.length : i;
}

// ---- Inline marks: **bold**, *italic*, ~~strike~~, ==highlight==, `code` ----------------------------

export type Mark = "bold" | "italic" | "strike" | "highlight" | "code";

const MARKERS: Record<Mark, string> = { bold: "**", italic: "*", strike: "~~", highlight: "==", code: "`" };

const runBefore = (text: string, pos: number, ch: string) => {
  let n = 0;
  while (pos - n - 1 >= 0 && text[pos - n - 1] === ch) n++;
  return n;
};
const runAfter = (text: string, pos: number, ch: string) => {
  let n = 0;
  while (pos + n < text.length && text[pos + n] === ch) n++;
  return n;
};

/** Whether runs of a mark's character on both sides hold that mark (a run of 3 stars is bold and italic). */
function runsHold(mark: Mark, before: number, after: number): boolean {
  if (mark === "italic") return before % 2 === 1 && after % 2 === 1;
  const n = MARKERS[mark].length;
  return before >= n && after >= n;
}

/** Turns a mark on or off for the selection, like Ctrl+B in a document editor. */
export function toggleMark(state: EditState, mark: Mark): EditState {
  const s = clampState(state);
  const m = MARKERS[mark];
  const ch = m[0]!;
  const sel = s.text.slice(s.from, s.to);
  if (mark === "code" && sel.includes("\n")) return toggleCodeBlock(s);

  // Already marked just outside the selection: take the marks away.
  if (runsHold(mark, runBefore(s.text, s.from, ch), runAfter(s.text, s.to, ch))) {
    const text = splice(splice(s.text, s.to, s.to + m.length, ""), s.from - m.length, s.from, "");
    return { text, from: s.from - m.length, to: s.to - m.length };
  }
  // Or the selection includes them.
  if (sel.length >= m.length * 2 && runsHold(mark, runAfter(sel, 0, ch), runBefore(sel, sel.length, ch))) {
    const inner = sel.slice(m.length, sel.length - m.length);
    return { text: splice(s.text, s.from, s.to, inner), from: s.from, to: s.from + inner.length };
  }
  // A cursor inside marked text: unmark the whole run on this line.
  if (s.from === s.to) {
    const span = markSpanAt(s.text, s.from, mark);
    if (span) {
      const inner = s.text.slice(span.start + m.length, span.end - m.length);
      return { text: splice(s.text, span.start, span.end, inner), from: s.from - m.length, to: s.from - m.length };
    }
    return { text: splice(s.text, s.from, s.from, m + m), from: s.from + m.length, to: s.from + m.length };
  }
  // Markdown ignores "** bold **", so spaces at the edges stay outside the marks.
  const lead = sel.length - sel.trimStart().length;
  const trail = sel.length - sel.trimEnd().length;
  const a = s.from + lead;
  const b = s.to - trail;
  if (a >= b) return s;
  const text = splice(splice(s.text, b, b, m), a, a, m);
  return { text, from: a + m.length, to: b + m.length };
}

const MARK_PATTERNS: Record<Mark, RegExp> = {
  bold: /\*\*(?=\S)(.+?)\*\*/g,
  italic: /(?<!\*)\*(?!\*)(?=\S)(.+?)(?<!\*)\*(?!\*)|(?<!\*)\*\*\*(?=\S)(.+?)\*\*\*(?!\*)/g,
  strike: /~~(?=\S)(.+?)~~/g,
  highlight: /==(?=\S)(.+?)==/g,
  code: /`[^`\n]+`/g,
};

/** The marked run around a position on its line, markers included. */
function markSpanAt(text: string, pos: number, mark: Mark): { start: number; end: number } | null {
  const ls = lineStart(text, pos);
  const line = text.slice(ls, lineEnd(text, pos));
  const re = new RegExp(MARK_PATTERNS[mark].source, "g");
  for (const match of line.matchAll(re)) {
    const start = ls + match.index;
    const end = start + match[0].length;
    if (pos > start && pos < end) return { start, end };
  }
  return null;
}

/** Which marks the cursor (or the selection's start) sits in, so toolbar buttons can show as pressed. */
export function activeMarks(state: EditState): Set<Mark> {
  const s = clampState(state);
  const out = new Set<Mark>();
  for (const mark of Object.keys(MARKERS) as Mark[]) {
    const ch = MARKERS[mark][0]!;
    if (s.from !== s.to && runsHold(mark, runBefore(s.text, s.from, ch), runAfter(s.text, s.to, ch))) out.add(mark);
    else if (markSpanAt(s.text, s.from, mark) || (s.from !== s.to && markSpanAt(s.text, s.from + 1, mark))) out.add(mark);
  }
  return out;
}

function toggleCodeBlock(s: EditState): EditState {
  let a = lineStart(s.text, s.from);
  let b = lineEnd(s.text, s.to);
  // The selection may be just the code, with the fences on the lines around it.
  const above = a > 0 ? lineStart(s.text, a - 1) : -1;
  if (above >= 0 && b < s.text.length && /^```/.test(s.text.slice(above, a - 1)) && s.text.slice(b + 1, lineEnd(s.text, b + 1)) === "```") {
    a = above;
    b = lineEnd(s.text, b + 1);
  }
  const block = s.text.slice(a, b);
  const fenced = /^```[^\n]*\n([\s\S]*)\n```$/.exec(block);
  if (fenced) {
    const inner = fenced[1]!;
    return { text: splice(s.text, a, b, inner), from: a, to: a + inner.length };
  }
  const wrapped = "```\n" + block + "\n```";
  return { text: splice(s.text, a, b, wrapped), from: a + 4, to: a + 4 + block.length };
}

// ---- Colors: <span style="color: #hex"> and <mark style="background: #hex"> ---------------------------

export type ColorKind = "color" | "highlight";

const OPEN_TAG: Record<ColorKind, RegExp> = {
  color: /<span style="color: ?#[0-9a-fA-F]{3,8};?">/,
  highlight: /<mark style="background(?:-color)?: ?#[0-9a-fA-F]{3,8};?">/,
};
const CLOSE_TAG: Record<ColorKind, string> = { color: "</span>", highlight: "</mark>" };

export const openTagFor = (kind: ColorKind, hex: string) => (kind === "color" ? `<span style="color: ${hex}">` : `<mark style="background: ${hex}">`);

/** The colored run (opening tag to closing tag) that holds the selection, if any. */
function colorSpan(s: EditState, kind: ColorKind): { start: number; openEnd: number; closeStart: number; end: number } | null {
  const ls = lineStart(s.text, s.from);
  const line = s.text.slice(ls, lineEnd(s.text, s.to));
  const close = CLOSE_TAG[kind];
  const re = new RegExp(OPEN_TAG[kind].source, "g");
  for (const m of line.matchAll(re)) {
    const start = ls + m.index;
    const openEnd = start + m[0].length;
    const closeStart = s.text.indexOf(close, openEnd);
    if (closeStart < 0) continue;
    const end = closeStart + close.length;
    if (s.from >= start && s.to <= end && (s.from >= openEnd || s.from === start) && (s.to <= closeStart || s.to === end)) return { start, openEnd, closeStart, end };
  }
  return null;
}

/** The color the selection already has, for the palette's tick. */
export function activeColor(state: EditState, kind: ColorKind): string | null {
  const s = clampState(state);
  const span = colorSpan(s, kind);
  if (!span) return kind === "highlight" && activeMarks(s).has("highlight") ? "default" : null;
  return /#[0-9a-fA-F]{3,8}/.exec(s.text.slice(span.start, span.openEnd))?.[0] ?? null;
}

/**
 * Colors the selection's text (kind "color") or highlights it ("highlight"). `hex` null takes the
 * color off; for highlights, "default" is Obsidian's own ==highlight==.
 */
export function setColor(state: EditState, kind: ColorKind, hex: string | "default" | null): EditState {
  let s = clampState(state);
  if (hex !== null && hex !== "default" && !HEX_COLOR.test(hex)) return s;
  // A highlight has one color at a time: switching drops the other kind of highlight first.
  if (kind === "highlight" && hex !== "default" && activeMarks(s).has("highlight")) s = unmarkHighlight(s);
  const span = colorSpan(s, kind);
  if (span) {
    const inner = s.text.slice(span.openEnd, span.closeStart);
    if (hex === null || hex === "default") {
      const text = splice(s.text, span.start, span.end, inner);
      const out = { text, from: span.start, to: span.start + inner.length };
      return kind === "highlight" && hex === "default" ? toggleMark(out, "highlight") : out;
    }
    const open = openTagFor(kind, hex);
    const text = splice(s.text, span.start, span.openEnd, open);
    return { text, from: span.start + open.length, to: span.start + open.length + inner.length };
  }
  if (hex === null) return kind === "highlight" && activeMarks(s).has("highlight") ? unmarkHighlight(s) : s;
  if (kind === "highlight" && hex === "default") return activeMarks(s).has("highlight") ? s : toggleMark(s, "highlight");
  const open = openTagFor(kind, hex);
  const close = CLOSE_TAG[kind];
  if (s.from === s.to) return { text: splice(s.text, s.from, s.from, open + close), from: s.from + open.length, to: s.from + open.length };
  const text = splice(splice(s.text, s.to, s.to, close), s.from, s.from, open);
  return { text, from: s.from + open.length, to: s.to + open.length };
}

function unmarkHighlight(s: EditState): EditState {
  const before = runBefore(s.text, s.from, "=");
  const after = runAfter(s.text, s.to, "=");
  if (before >= 2 && after >= 2) return toggleMark(s, "highlight");
  const span = markSpanAt(s.text, s.from === s.to ? s.from : s.from + 1, "highlight");
  if (!span) return s;
  const inner = s.text.slice(span.start + 2, span.end - 2);
  const shift = s.from > span.start ? 2 : 0;
  return { text: splice(s.text, span.start, span.end, inner), from: s.from - shift, to: Math.min(span.start + inner.length, s.to - shift) };
}

// ---- Whole lines: headings, lists, quotes, indents ------------------------------------------------

/** Changes each selected line's start, and moves the selection with the text. */
function mapLines(state: EditState, fn: (line: string, index: number, lines: string[]) => string): EditState {
  const s = clampState(state);
  const a = lineStart(s.text, s.from);
  const b = lineEnd(s.text, s.to);
  const lines = s.text.slice(a, b).split("\n");
  const out = lines.map((l, i) => fn(l, i, lines));
  // A position keeps its place in its line's text, shifted by however much the line's start changed.
  const mapPos = (pos: number) => {
    let oldStart = a;
    let newStart = a;
    for (let i = 0; i < lines.length; i++) {
      const oldLen = lines[i]!.length;
      if (pos <= oldStart + oldLen || i === lines.length - 1) {
        const delta = out[i]!.length - oldLen;
        return newStart + Math.max(0, Math.min(out[i]!.length, pos - oldStart + delta));
      }
      oldStart += oldLen + 1;
      newStart += out[i]!.length + 1;
    }
    return pos;
  };
  const text = splice(s.text, a, b, out.join("\n"));
  if (s.from === s.to) {
    const p = mapPos(s.from);
    return { text, from: p, to: p };
  }
  return { text, from: mapPos(s.from), to: mapPos(s.to) };
}

const HEADING = /^(#{1,6})[ \t]+/;

/** The heading level (1–6) of the cursor's line, or 0 for normal text. */
export function headingLevel(state: EditState): number {
  const s = clampState(state);
  const line = s.text.slice(lineStart(s.text, s.from), lineEnd(s.text, s.from));
  return HEADING.exec(line)?.[1]!.length ?? 0;
}

/** Normal text (0) or a heading (1–6) for every selected line. */
export function setHeading(state: EditState, level: number): EditState {
  return mapLines(state, (line) => {
    const bare = line.replace(HEADING, "");
    return level > 0 && (bare.trim() || line === bare) ? `${"#".repeat(Math.min(6, level))} ${bare}` : bare;
  });
}

const LIST = /^(\s*)([-*+][ \t]+\[[ xX/-]\][ \t]+|[-*+][ \t]+|\d+[.)][ \t]+)?(.*)$/;

const listKindOf = (marker: string | undefined): ListKind | null =>
  !marker ? null : /\[[ xX/-]\]/.test(marker) ? "task" : /^\d/.test(marker) ? "number" : "bullet";

/** The kind of list the cursor's line is in, if any. */
export function listKind(state: EditState): ListKind | null {
  const s = clampState(state);
  return listKindOf(LIST.exec(s.text.slice(lineStart(s.text, s.from), lineEnd(s.text, s.from)))?.[2]);
}

/** Turns the selected lines into a list of this kind, or back into plain lines if they already are one. */
export function toggleList(state: EditState, kind: ListKind): EditState {
  const s = clampState(state);
  const lines = s.text.slice(lineStart(s.text, s.from), lineEnd(s.text, s.to)).split("\n");
  const filled = lines.filter((l) => l.trim());
  const all = filled.length > 0 && filled.every((l) => listKindOf(LIST.exec(l)?.[2]) === kind);
  let n = 0;
  return mapLines(s, (line) => {
    const m = LIST.exec(line)!;
    const [, indent = "", , rest = ""] = m;
    if (all) return indent + rest;
    if (!line.trim() && lines.length > 1) return line;
    n++;
    const marker = kind === "bullet" ? "- " : kind === "task" ? "- [ ] " : `${n}. `;
    return indent + marker + rest;
  });
}

/**
 * Enter in a list or a quote carries it on to the next line ("- ", "2. ", "- [ ] ", "> "), and
 * Enter on an empty item ends the list, the way document editors and Obsidian do. Null means a plain Enter.
 */
export function continueMarkup(state: EditState): EditState | null {
  const s = clampState(state);
  if (s.from !== s.to) return null;
  const ls = lineStart(s.text, s.from);
  const line = s.text.slice(ls, lineEnd(s.text, s.from));
  const quote = /^((?:> ?)+)(.*)$/.exec(line);
  const m = LIST.exec(quote ? quote[2]! : line);
  const prefix = quote ? quote[1]! : "";
  const indent = m?.[1] ?? "";
  const marker = m?.[2];
  if (!marker && !quote) return null;
  const markerEnd = ls + prefix.length + indent.length + (marker?.length ?? 0);
  if (s.from < markerEnd) return null;
  const rest = (m?.[3] ?? "").trim();
  // An empty item: Enter takes the marker away instead.
  if (!rest && s.from === ls + line.length) {
    const kept = marker ? prefix + indent : "";
    return { text: splice(s.text, ls, ls + line.length, kept), from: ls + kept.length, to: ls + kept.length };
  }
  let next = "";
  if (marker) {
    const num = /^(\d+)([.)])/.exec(marker);
    next = num ? `${Number(num[1]) + 1}${num[2]} ` : /\[[ xX/-]\]/.test(marker) ? `${marker.trim()[0]} [ ] ` : `${marker.trim()[0]} `;
  }
  const insert = `\n${prefix}${indent}${next}`;
  return { text: splice(s.text, s.from, s.from, insert), from: s.from + insert.length, to: s.from + insert.length };
}

/** Indents (dir 1) or outdents (-1) the selected lines, with a tab like Obsidian. */
export function indentLines(state: EditState, dir: 1 | -1): EditState {
  return mapLines(state, (line) => (dir > 0 ? (line ? `\t${line}` : line) : line.replace(/^(\t| {1,4})/, "")));
}

/** Adds "> " to the selected lines, or takes it off if they're all quoted. */
export function toggleQuote(state: EditState): EditState {
  const s = clampState(state);
  const lines = s.text.slice(lineStart(s.text, s.from), lineEnd(s.text, s.to)).split("\n");
  const all = lines.every((l) => /^>/.test(l) || !l.trim());
  return mapLines(s, (line) => (all ? line.replace(/^> ?/, "") : `> ${line}`));
}

// ---- Callouts -----------------------------------------------------------------------------------

export const CALLOUT_TYPES = ["note", "tip", "info", "important", "question", "example", "success", "warning", "danger", "quote"] as const;

/** The callout around the cursor: its type and where its "[!type]" sits. */
export function calloutAt(state: EditState): { type: string; typeStart: number; typeEnd: number } | null {
  const s = clampState(state);
  let ls = lineStart(s.text, s.from);
  if (!s.text.slice(ls).startsWith(">")) return null;
  for (;;) {
    const line = s.text.slice(ls, lineEnd(s.text, ls));
    const m = /^>\s*\[!([\w-]+)\]/.exec(line);
    if (m) {
      const typeStart = ls + m[0].indexOf("[!") + 2;
      return { type: m[1]!.toLowerCase(), typeStart, typeEnd: typeStart + m[1]!.length };
    }
    if (ls === 0) return null;
    const prev = lineStart(s.text, ls - 1);
    if (!s.text.slice(prev).startsWith(">")) return null;
    ls = prev;
  }
}

/** Changes the callout's type when the cursor is in one; otherwise makes a callout from the selected lines. */
export function setCallout(state: EditState, type: string): EditState {
  const s = clampState(state);
  const t = type.toLowerCase().replace(/[^\w-]/g, "") || "note";
  const here = calloutAt(s);
  if (here) {
    const text = splice(s.text, here.typeStart, here.typeEnd, t);
    const shift = (p: number) => (p > here.typeStart ? p + t.length - (here.typeEnd - here.typeStart) : p);
    return { text, from: shift(s.from), to: shift(s.to) };
  }
  const a = lineStart(s.text, s.from);
  const b = lineEnd(s.text, s.to);
  const body = s.text.slice(a, b);
  if (!body.trim()) {
    const insert = `> [!${t}] `;
    const tail = "\n> ";
    const text = splice(s.text, a, b, insert + tail);
    return { text, from: a + insert.length, to: a + insert.length };
  }
  const head = `> [!${t}]\n`;
  const quoted = body
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
  const text = splice(s.text, a, b, head + quoted);
  return { text, from: a + head.length, to: a + head.length + quoted.length };
}

// ---- Insertions ----------------------------------------------------------------------------------

/** [text](https://), with the address selected so it can be typed over. A selected address becomes the link. */
export function insertLink(state: EditState): EditState {
  const s = clampState(state);
  const sel = s.text.slice(s.from, s.to);
  if (/^https?:\/\/\S+$/.test(sel)) {
    const text = splice(s.text, s.from, s.to, `[](${sel})`);
    return { text, from: s.from + 1, to: s.from + 1 };
  }
  const label = sel || "link text";
  const insert = `[${label}](https://)`;
  const urlStart = s.from + label.length + 3;
  return { text: splice(s.text, s.from, s.to, insert), from: urlStart, to: urlStart + 8 };
}

/** [[selection]], or [[]] with the cursor inside. */
export function insertWikilink(state: EditState): EditState {
  const s = clampState(state);
  const sel = s.text.slice(s.from, s.to).replace(/\n/g, " ");
  return { text: splice(s.text, s.from, s.to, `[[${sel}]]`), from: s.from + 2, to: s.from + 2 + sel.length };
}

/** Puts a block on lines of its own, with a blank line before and after. */
function insertBlock(s: EditState, block: string, selectFrom: number, selectTo: number): EditState {
  const before = s.text.slice(0, s.from);
  const after = s.text.slice(s.to);
  const pre = before === "" ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const post = after === "" ? "\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const at = s.from + pre.length;
  return { text: before + pre + block + post + after, from: at + selectFrom, to: at + selectTo };
}

/** A horizontal rule (---). */
export function insertRule(state: EditState): EditState {
  const s = clampState(state);
  const r = insertBlock({ ...s, from: s.to }, "---", 3, 3);
  const p = r.to + 2 <= r.text.length ? r.to + 2 : r.to;
  return { text: r.text, from: p, to: p };
}

/** A new table with a header row; the first header is selected to type over. */
export function insertTable(state: EditState, rows = 2, cols = 3): EditState {
  const s = clampState(state);
  const table: Table = {
    header: Array.from({ length: cols }, (_, i) => `Column ${i + 1}`),
    aligns: Array.from({ length: cols }, () => null),
    rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => "")),
  };
  const text = formatTable(table);
  return insertBlock({ ...s, from: s.to }, text, 2, 2 + "Column 1".length);
}

// ---- Tables ---------------------------------------------------------------------------------------

export interface Table {
  header: string[];
  aligns: Align[];
  rows: string[][];
}

export interface TableAt extends Table {
  /** Where the table's text starts and ends (end of its last line). */
  start: number;
  end: number;
  /** -1 for the header (and the line under it), else the body row. */
  row: number;
  col: number;
}

/** A table row's cells: pipes inside `code` or written \| don't split cells. */
export function splitRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  let code = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (c === "\\" && t[i + 1] === "|") {
      cur += "\\|";
      i++;
    } else if (c === "`") {
      code = !code;
      cur += c;
    } else if (c === "|" && !code) {
      cells.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

const isSeparatorRow = (cells: string[]) => cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c.replace(/\s/g, "")));

const alignOf = (cell: string): Align => {
  const c = cell.replace(/\s/g, "");
  return c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : null;
};

/** Which cell of a row a column (offset in the line) falls in. */
function cellIndex(line: string, offset: number): number {
  const lead = line.length - line.trimStart().length;
  let i = line.trimStart().startsWith("|") ? lead + 1 : 0;
  let n = 0;
  let code = false;
  for (; i < Math.min(offset, line.length); i++) {
    const c = line[i];
    if (c === "\\") i++;
    else if (c === "`") code = !code;
    else if (c === "|" && !code) n++;
  }
  return n;
}

/** The Markdown table around the cursor, read into rows and cells. */
export function tableAt(state: EditState): TableAt | null {
  const s = clampState(state);
  const lines = s.text.split("\n");
  let offset = 0;
  let li = 0;
  for (; li < lines.length; li++) {
    if (s.from <= offset + lines[li]!.length) break;
    offset += lines[li]!.length + 1;
  }
  const isRow = (l: string | undefined) => l !== undefined && l.includes("|") && l.trim() !== "";
  if (!isRow(lines[li])) return null;
  let first = li;
  while (first > 0 && isRow(lines[first - 1])) first--;
  let last = li;
  while (last < lines.length - 1 && isRow(lines[last + 1])) last++;
  if (last - first < 1) return null;
  const header = splitRow(lines[first]!);
  const sep = splitRow(lines[first + 1]!);
  if (!isSeparatorRow(sep) || sep.length !== header.length) return null;
  const width = header.length;
  const fit = (cells: string[]) => [...cells.slice(0, width), ...Array.from({ length: Math.max(0, width - cells.length) }, () => "")];
  let start = 0;
  for (let i = 0; i < first; i++) start += lines[i]!.length + 1;
  let end = start;
  for (let i = first; i <= last; i++) end += lines[i]!.length + (i < last ? 1 : 0);
  return {
    header,
    aligns: sep.map(alignOf),
    rows: lines.slice(first + 2, last + 1).map((l) => fit(splitRow(l))),
    start,
    end,
    row: li - first < 2 ? -1 : li - first - 2,
    col: Math.min(width - 1, cellIndex(lines[li]!, s.from - offset)),
  };
}

/** A table as tidy Markdown, columns padded to line up (as Obsidian's table editor does). */
export function formatTable(table: Table): string {
  const width = table.header.length;
  const widths = Array.from({ length: width }, (_, c) => Math.max(3, ...[table.header, ...table.rows].map((r) => [...(r[c] ?? "")].length)));
  const pad = (cell: string, c: number) => {
    const fill = " ".repeat(widths[c]! - [...cell].length);
    return table.aligns[c] === "right" ? fill + cell : table.aligns[c] === "center" ? fill.slice(0, fill.length >> 1) + cell + fill.slice(fill.length >> 1) : cell + fill;
  };
  const row = (cells: string[]) => `| ${cells.map((cell, c) => pad(cell ?? "", c)).join(" | ")} |`;
  const sep = `| ${table.aligns
    .map((a, c) => {
      const w = widths[c]!;
      if (a === "center") return `:${"-".repeat(w - 2)}:`;
      if (a === "right") return `${"-".repeat(w - 1)}:`;
      if (a === "left") return `:${"-".repeat(w - 1)}`;
      return "-".repeat(w);
    })
    .join(" | ")} |`;
  return [row(table.header), sep, ...table.rows.map(row)].join("\n");
}

/** Where a cell's text starts in formatted table text (row -1 is the header). */
function cellOffset(formatted: string, row: number, col: number): number {
  const lines = formatted.split("\n");
  const li = row < 0 ? 0 : row + 2;
  let offset = 0;
  for (let i = 0; i < li && i < lines.length; i++) offset += lines[i]!.length + 1;
  const line = lines[Math.min(li, lines.length - 1)] ?? "";
  let pipes = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") i++;
    else if (line[i] === "|" && pipes++ === col) {
      let j = i + 1;
      while (line[j] === " ") j++;
      // An empty cell: stand just after the pipe's space.
      if (line[j] === "|" || j >= line.length) j = i + 2;
      return offset + j;
    }
  }
  return offset;
}

export type TableOp =
  | { op: "addRow"; where: "above" | "below" }
  | { op: "addCol"; where: "left" | "right" }
  | { op: "deleteRow" }
  | { op: "deleteCol" }
  | { op: "align"; align: Align }
  | { op: "sort"; dir: "asc" | "desc" }
  | { op: "format" };

/** Sheets-style tools for the table around the cursor: rows, columns, alignment and sorting. */
export function tableOp(state: EditState, op: TableOp): EditState {
  const s = clampState(state);
  const t = tableAt(s);
  if (!t) return s;
  const width = t.header.length;
  let header = [...t.header];
  let aligns = [...t.aligns];
  let rows = t.rows.map((r) => [...r]);
  let row = t.row;
  let col = t.col;
  const blank = () => Array.from({ length: header.length }, () => "");
  switch (op.op) {
    case "addRow": {
      // Nothing goes above the header, so "above" there adds the first body row.
      const at = op.where === "above" ? Math.max(0, row) : row + 1;
      rows.splice(at, 0, blank());
      row = at;
      break;
    }
    case "addCol": {
      const at = op.where === "left" ? col : col + 1;
      header.splice(at, 0, `Column ${width + 1}`);
      aligns.splice(at, 0, null);
      rows = rows.map((r) => [...r.slice(0, at), "", ...r.slice(at)]);
      col = at;
      break;
    }
    case "deleteRow": {
      if (row < 0) return s;
      rows.splice(row, 1);
      row = rows.length ? Math.min(row, rows.length - 1) : -1;
      break;
    }
    case "deleteCol": {
      if (width <= 1) return s;
      header = header.filter((_, i) => i !== col);
      aligns = aligns.filter((_, i) => i !== col);
      rows = rows.map((r) => r.filter((_, i) => i !== col));
      col = Math.min(col, header.length - 1);
      break;
    }
    case "align":
      aligns[col] = op.align;
      break;
    case "sort": {
      const c = col;
      const sign = op.dir === "asc" ? 1 : -1;
      // Empty cells go last either way; "Lecture 2" comes before "Lecture 10".
      rows = [...rows].sort((a, b) => {
        const x = (a[c] ?? "").trim();
        const y = (b[c] ?? "").trim();
        if (!x || !y) return x ? -1 : y ? 1 : 0;
        return sign * x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
      });
      break;
    }
    case "format":
      break;
  }
  const formatted = formatTable({ header, aligns, rows });
  const text = splice(s.text, t.start, t.end, formatted);
  const p = t.start + cellOffset(formatted, row, col);
  return { text, from: p, to: p };
}

/** The end of a cell's text, given where it starts in formatted table text (so moving to a cell can select it). */
function cellEnd(formatted: string, start: number): number {
  let i = start;
  while (i < formatted.length && formatted[i] !== "\n" && !(formatted[i] === "|" && formatted[i - 1] !== "\\")) i++;
  while (i > start && formatted[i - 1] === " ") i--;
  return i;
}

/** Tab and Shift+Tab in a table move between cells, selecting the next cell's text to type over, as in a spreadsheet. */
export function moveCell(state: EditState, dir: 1 | -1): EditState | null {
  const s = clampState(state);
  const t = tableAt(s);
  if (!t) return null;
  const width = t.header.length;
  let row = t.row;
  let col = t.col + dir;
  let rows = t.rows;
  if (col >= width) {
    col = 0;
    row++;
    // Past the last cell: a new row, as in a spreadsheet.
    if (row >= rows.length) rows = [...rows, Array.from({ length: width }, () => "")];
  } else if (col < 0) {
    if (row < 0) return { ...s };
    col = width - 1;
    row--;
  }
  const formatted = formatTable({ header: t.header, aligns: t.aligns, rows });
  const text = splice(s.text, t.start, t.end, formatted);
  const at = cellOffset(formatted, row, col);
  return { text, from: t.start + at, to: t.start + Math.max(at, cellEnd(formatted, at)) };
}

// ---- What the toolbar should offer here -----------------------------------------------------------

export interface EditContext {
  table: TableAt | null;
  list: ListKind | null;
  callout: string | null;
  heading: number;
  marks: Set<Mark>;
  color: string | null;
  highlight: string | null;
}

export function contextAt(state: EditState): EditContext {
  return {
    table: tableAt(state),
    list: listKind(state),
    callout: calloutAt(state)?.type ?? null,
    heading: headingLevel(state),
    marks: activeMarks(state),
    color: activeColor(state, "color"),
    highlight: activeColor(state, "highlight"),
  };
}

/** The smallest single change that turns `a` into `b`, for editors that apply edits as changes. */
export function diffText(a: string, b: string): { from: number; to: number; insert: string } {
  let start = 0;
  const max = Math.min(a.length, b.length);
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--;
    endB--;
  }
  return { from: start, to: endA, insert: b.slice(start, endB) };
}
