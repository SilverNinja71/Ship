// Bello Book's optional toolbar, laid out like a document editor's. Every
// button is a plain-Markdown edit from mdEdit.ts. A second row changes with the
// cursor: table tools in a table (like a spreadsheet), list tools in a list,
// and the callout's type in a callout.

import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  CALLOUT_TYPES,
  HIGHLIGHT_COLORS,
  TEXT_COLORS,
  indentLines,
  insertLink,
  insertRule,
  insertTable,
  insertWikilink,
  setCallout,
  setColor,
  setHeading,
  tableOp,
  toggleList,
  toggleMark,
  toggleQuote,
} from "../../lib/mdEdit.js";
import type { EditContext, EditState, TableOp } from "../../lib/mdEdit.js";
import { cx } from "../ui.js";

type Run = (fn: (s: EditState) => EditState) => void;

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const Svg = ({ children }: { children: ReactNode }) => (
  <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" {...P}>
    {children}
  </svg>
);

const I = {
  undo: <Svg><path d="M7 5 3.5 8.5 7 12" /><path d="M4 8.5h7.5a4.5 4.5 0 0 1 0 9H9" /></Svg>,
  redo: <Svg><path d="M13 5l3.5 3.5L13 12" /><path d="M16 8.5H8.5a4.5 4.5 0 0 0 0 9H11" /></Svg>,
  bullets: <Svg><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="10" r="1" /><circle cx="4.5" cy="14" r="1" /><path d="M8 6h8M8 10h8M8 14h8" /></Svg>,
  numbers: <Svg><path d="M3.5 4.5h1.2v3.5M3.5 8h2.4M3.4 12.2c.3-.6 1.9-.8 2 .2.1.9-2 1.6-2 2.6h2.2" /><path d="M8.5 6h8M8.5 10h8M8.5 14h8" /></Svg>,
  task: <Svg><rect x="3" y="4" width="5" height="5" rx="1.3" /><path d="m3.9 6.5 1.2 1.2 2-2.2" /><rect x="3" y="11.5" width="5" height="5" rx="1.3" /><path d="M10.5 6.5h6M10.5 14h6" /></Svg>,
  indent: <Svg><path d="M9 5h8M9 10h8M9 15h8M3 7.5 5.8 10 3 12.5" /></Svg>,
  outdent: <Svg><path d="M9 5h8M9 10h8M9 15h8M6 7.5 3.2 10 6 12.5" /></Svg>,
  quote: <Svg><path d="M5 6v8M8.5 7h8M8.5 10h8M8.5 13h5" /></Svg>,
  callout: <Svg><rect x="3" y="4" width="14" height="12" rx="3" /><path d="M6.5 8h7M6.5 11.5h4.5" /></Svg>,
  link: <Svg><path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9" /><path d="M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9" /></Svg>,
  wikilink: <Svg><path d="M6 4H4v12h2M14 4h2v12h-2M8 4H7v12h1M12 4h1v12h-1" /></Svg>,
  code: <Svg><path d="M7 6 3 10l4 4M13 6l4 4-4 4" /></Svg>,
  table: <Svg><rect x="3" y="4" width="14" height="12" rx="2" /><path d="M3 8h14M3 12h14M8 4v12M12.5 4v12" /></Svg>,
  rule: <Svg><path d="M3 10h14" /><path d="M6 6.5h8M6 13.5h8" strokeOpacity="0.35" /></Svg>,
  rowAbove: <Svg><rect x="3" y="9" width="14" height="8" rx="1.5" /><path d="M10 2.5v5M7.5 5h5" /></Svg>,
  rowBelow: <Svg><rect x="3" y="3" width="14" height="8" rx="1.5" /><path d="M10 12.5v5M7.5 15h5" /></Svg>,
  colLeft: <Svg><rect x="9" y="3" width="8" height="14" rx="1.5" /><path d="M2.5 10h5M5 7.5v5" /></Svg>,
  colRight: <Svg><rect x="3" y="3" width="8" height="14" rx="1.5" /><path d="M12.5 10h5M15 7.5v5" /></Svg>,
  delRow: <Svg><rect x="3" y="6.5" width="14" height="7" rx="1.5" /><path d="m8 8.5 4 3M12 8.5l-4 3" /></Svg>,
  delCol: <Svg><rect x="6.5" y="3" width="7" height="14" rx="1.5" /><path d="m8.5 8 3 4M11.5 8l-3 4" /></Svg>,
  alignL: <Svg><path d="M3 5h14M3 9h9M3 13h14M3 17h9" /></Svg>,
  alignC: <Svg><path d="M3 5h14M5.5 9h9M3 13h14M5.5 17h9" /></Svg>,
  alignR: <Svg><path d="M3 5h14M8 9h9M3 13h14M8 17h9" /></Svg>,
  sortAZ: <Svg><path d="M3 15l2.2-6 2.2 6M3.8 13h2.8M10.5 9h4l-4 6h4" /><path d="M17 4v4" strokeOpacity="0.5" /></Svg>,
  sortZA: <Svg><path d="M3 9h4l-4 6h4M10.5 15l2.2-6 2.2 6M11.3 13h2.8" /></Svg>,
  chevron: (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" {...P}>
      <path d="m2.5 4 2.5 2.5L7.5 4" />
    </svg>
  ),
};

function ToolButton({ label, onClick, active, children, wide }: { label: string; onClick: () => void; active?: boolean; children: ReactNode; wide?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      // Keep the editor's selection: the button never takes the focus on mouse down.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cx(
        "grid h-8 shrink-0 place-items-center rounded-[10px] text-[var(--page-ink)] transition-[background-color] duration-150 hover:bg-[var(--bello-btn-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]",
        wide ? "px-2 text-sm" : "w-8",
        active && "bg-[var(--bello-btn-on)] text-[var(--bello-btn-on-ink)]",
      )}
    >
      {children}
    </button>
  );
}

const Dot = () => <span aria-hidden="true" className="mx-0.5 size-1 shrink-0 rounded-full bg-[var(--border-subtle)]" />;

/** A toolbar button that opens a small palette below it. */
function PopButton({ label, face, children }: { label: string; face: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Only the palette closes, not the whole panel.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      ref.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
        className="flex h-8 items-center gap-0.5 rounded-[10px] px-1.5 text-[var(--page-ink)] hover:bg-[var(--bello-btn-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
      >
        {face}
        {I.chevron}
      </button>
      {open && (
        <div id={id} role="group" aria-label={label} className="popover-enter fixed z-50 mt-1 max-w-[18rem] min-w-44 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2 shadow-[0_10px_30px_-10px_rgb(0_0_0_/_0.25)]">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function Swatches({ colors, current, onPick, kind }: { colors: readonly { name: string; hex: string }[]; current: string | null; onPick: (hex: string | "default" | null) => void; kind: "color" | "highlight" }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {kind === "highlight" && (
          <Swatch label="Yellow (Obsidian's own ==highlight==)" on={current === "default"} onClick={() => onPick("default")} fill="#FFF3A3" />
        )}
        {colors.map((c) => (
          <Swatch key={c.hex} label={c.name} on={current?.toLowerCase() === c.hex.toLowerCase()} onClick={() => onPick(c.hex)} fill={c.hex} text={kind === "color"} />
        ))}
      </div>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(null)} className="text-xs text-[var(--muted-ink)] underline-offset-4 hover:underline">
        {kind === "color" ? "No color" : "No highlight"}
      </button>
    </div>
  );
}

function Swatch({ label, on, onClick, fill, text }: { label: string; on: boolean; onClick: () => void; fill: string; text?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cx("grid size-8 place-items-center rounded-full border-2 font-display text-base font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]", on ? "border-[var(--page-ink)]" : "border-transparent")}
      style={text ? { color: fill, background: "var(--surface-2)" } : { background: fill }}
    >
      {text ? "A" : on ? <span className="text-xs text-[#4a4038]">✓</span> : null}
    </button>
  );
}

const CALLOUT_LABEL: Record<string, string> = { note: "Note", tip: "Tip", info: "Info", important: "Important", question: "Question", example: "Example", success: "Success", warning: "Warning", danger: "Danger", quote: "Quote" };
const CALLOUT_HUE: Record<string, number> = { note: 250, tip: 175, info: 230, important: 175, question: 300, example: 285, success: 145, warning: 70, danger: 20, quote: 80 };

function CalloutChips({ current, onPick }: { current: string | null; onPick: (type: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {CALLOUT_TYPES.map((type) => (
        <button
          key={type}
          type="button"
          aria-pressed={current === type}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(type)}
          className={cx("rounded-full border px-2.5 py-0.5 text-xs text-[#4a4038] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]", current === type ? "border-[#4a4038]" : "border-transparent")}
          style={{ background: `oklch(0.93 0.05 ${CALLOUT_HUE[type]})` }}
        >
          {CALLOUT_LABEL[type]}
        </button>
      ))}
    </div>
  );
}

export function BelloToolbar({ ctx, run, onUndo, onRedo }: { ctx: EditContext | null; run: Run; onUndo: () => void; onRedo: () => void }) {
  const t = (op: TableOp) => run((s) => tableOp(s, op));
  return (
    <div className="space-y-1">
      <div role="toolbar" aria-label="Formatting" className="flex items-center gap-0.5 overflow-x-auto overscroll-x-contain rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 py-1 [scrollbar-width:thin]">
        <ToolButton label="Undo (Ctrl+Z)" onClick={onUndo}>{I.undo}</ToolButton>
        <ToolButton label="Redo (Ctrl+Shift+Z)" onClick={onRedo}>{I.redo}</ToolButton>
        <Dot />
        <label className="sr-only" htmlFor="bello-style">Text style</label>
        <select
          id="bello-style"
          value={Math.min(ctx?.heading ?? 0, 3)}
          onChange={(e) => run((s) => setHeading(s, Number(e.target.value)))}
          className="h-8 shrink-0 cursor-pointer rounded-[10px] border-0 bg-transparent px-1.5 font-serif text-sm text-[var(--page-ink)] hover:bg-[var(--bello-btn-hover)] focus-visible:outline-2 focus-visible:outline-[var(--page-ink)]"
        >
          <option value={0}>Normal text</option>
          <option value={1}>Heading 1</option>
          <option value={2}>Heading 2</option>
          <option value={3}>Heading 3</option>
        </select>
        <Dot />
        <ToolButton label="Bold (Ctrl+B)" active={ctx?.marks.has("bold") ?? false} onClick={() => run((s) => toggleMark(s, "bold"))}>
          <b className="font-display text-[15px]">B</b>
        </ToolButton>
        <ToolButton label="Italic (Ctrl+I)" active={ctx?.marks.has("italic") ?? false} onClick={() => run((s) => toggleMark(s, "italic"))}>
          <i className="font-display text-[15px]">I</i>
        </ToolButton>
        <ToolButton label="Strikethrough" active={ctx?.marks.has("strike") ?? false} onClick={() => run((s) => toggleMark(s, "strike"))}>
          <s className="font-display text-[15px]">S</s>
        </ToolButton>
        <PopButton
          label="Highlight color"
          face={
            <span className="grid size-6 place-items-center rounded-md font-display text-[13px] font-bold" style={{ background: ctx?.highlight && ctx.highlight !== "default" ? ctx.highlight : "#FFF3A3", color: "#4a4038" }}>
              H
            </span>
          }
        >
          {(close) => (
            <Swatches
              kind="highlight"
              colors={HIGHLIGHT_COLORS}
              current={ctx?.highlight ?? null}
              onPick={(hex) => {
                run((s) => setColor(s, "highlight", hex));
                close();
              }}
            />
          )}
        </PopButton>
        <PopButton
          label="Text color"
          face={
            <span className="flex flex-col items-center leading-none">
              <span className="font-display text-[14px] font-bold">A</span>
              <span className="mt-0.5 h-1 w-4 rounded-full" style={{ background: ctx?.color ?? "#C2557A" }} />
            </span>
          }
        >
          {(close) => (
            <Swatches
              kind="color"
              colors={TEXT_COLORS}
              current={ctx?.color ?? null}
              onPick={(hex) => {
                run((s) => setColor(s, "color", hex === "default" ? null : hex));
                close();
              }}
            />
          )}
        </PopButton>
        <Dot />
        <ToolButton label="Bulleted list" active={ctx?.list === "bullet"} onClick={() => run((s) => toggleList(s, "bullet"))}>{I.bullets}</ToolButton>
        <ToolButton label="Numbered list" active={ctx?.list === "number"} onClick={() => run((s) => toggleList(s, "number"))}>{I.numbers}</ToolButton>
        <ToolButton label="Checklist" active={ctx?.list === "task"} onClick={() => run((s) => toggleList(s, "task"))}>{I.task}</ToolButton>
        <ToolButton label="Outdent (Shift+Tab)" onClick={() => run((s) => indentLines(s, -1))}>{I.outdent}</ToolButton>
        <ToolButton label="Indent (Tab)" onClick={() => run((s) => indentLines(s, 1))}>{I.indent}</ToolButton>
        <Dot />
        <ToolButton label="Quote" onClick={() => run(toggleQuote)}>{I.quote}</ToolButton>
        <PopButton label="Callout" face={I.callout}>
          {(close) => (
            <CalloutChips
              current={ctx?.callout ?? null}
              onPick={(type) => {
                run((s) => setCallout(s, type));
                close();
              }}
            />
          )}
        </PopButton>
        <Dot />
        <ToolButton label="Link (Ctrl+K)" onClick={() => run(insertLink)}>{I.link}</ToolButton>
        <ToolButton label="Link to a note [[ ]]" onClick={() => run(insertWikilink)}>{I.wikilink}</ToolButton>
        <ToolButton label="Code" active={ctx?.marks.has("code") ?? false} onClick={() => run((s) => toggleMark(s, "code"))}>{I.code}</ToolButton>
        <ToolButton label="Insert table" onClick={() => run((s) => insertTable(s))}>{I.table}</ToolButton>
        <ToolButton label="Divider line" onClick={() => run(insertRule)}>{I.rule}</ToolButton>
      </div>

      {ctx?.table ? (
        <ContextRow label="Table">
          <ToolButton label="Add a row above" onClick={() => t({ op: "addRow", where: "above" })}>{I.rowAbove}</ToolButton>
          <ToolButton label="Add a row below" onClick={() => t({ op: "addRow", where: "below" })}>{I.rowBelow}</ToolButton>
          <ToolButton label="Add a column to the left" onClick={() => t({ op: "addCol", where: "left" })}>{I.colLeft}</ToolButton>
          <ToolButton label="Add a column to the right" onClick={() => t({ op: "addCol", where: "right" })}>{I.colRight}</ToolButton>
          <ToolButton label="Delete this row" onClick={() => t({ op: "deleteRow" })}>{I.delRow}</ToolButton>
          <ToolButton label="Delete this column" onClick={() => t({ op: "deleteCol" })}>{I.delCol}</ToolButton>
          <Dot />
          <ToolButton label="Align column left" active={ctx.table.aligns[ctx.table.col] === "left"} onClick={() => t({ op: "align", align: "left" })}>{I.alignL}</ToolButton>
          <ToolButton label="Center column" active={ctx.table.aligns[ctx.table.col] === "center"} onClick={() => t({ op: "align", align: "center" })}>{I.alignC}</ToolButton>
          <ToolButton label="Align column right" active={ctx.table.aligns[ctx.table.col] === "right"} onClick={() => t({ op: "align", align: "right" })}>{I.alignR}</ToolButton>
          <Dot />
          <ToolButton label="Sort by this column, A to Z" onClick={() => t({ op: "sort", dir: "asc" })}>{I.sortAZ}</ToolButton>
          <ToolButton label="Sort by this column, Z to A" onClick={() => t({ op: "sort", dir: "desc" })}>{I.sortZA}</ToolButton>
          <ToolButton label="Tidy the table's columns" wide onClick={() => t({ op: "format" })}>Tidy</ToolButton>
        </ContextRow>
      ) : ctx?.callout ? (
        <ContextRow label="Callout">
          <CalloutChips current={ctx.callout} onPick={(type) => run((s) => setCallout(s, type))} />
        </ContextRow>
      ) : ctx?.list ? (
        <ContextRow label="List">
          <ToolButton label="Bulleted" wide active={ctx.list === "bullet"} onClick={() => run((s) => toggleList(s, "bullet"))}>Bullets</ToolButton>
          <ToolButton label="Numbered" wide active={ctx.list === "number"} onClick={() => run((s) => toggleList(s, "number"))}>Numbers</ToolButton>
          <ToolButton label="Checklist" wide active={ctx.list === "task"} onClick={() => run((s) => toggleList(s, "task"))}>Checklist</ToolButton>
          <Dot />
          <ToolButton label="Outdent" onClick={() => run((s) => indentLines(s, -1))}>{I.outdent}</ToolButton>
          <ToolButton label="Indent" onClick={() => run((s) => indentLines(s, 1))}>{I.indent}</ToolButton>
        </ContextRow>
      ) : null}
    </div>
  );
}

function ContextRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="toolbar" aria-label={`${label} tools`} className="flex items-center gap-0.5 overflow-x-auto rounded-2xl bg-[var(--bello-context-bg)] px-2 py-1 [scrollbar-width:thin]">
      <span className="mr-1 shrink-0 font-display text-xs font-semibold tracking-wide text-[var(--bello-context-ink)]">{label}</span>
      {children}
    </div>
  );
}
