// Bello Book: every note in Ship (the sailor's own Bello notes, an Obsidian
// vault, clips, uploads and Bottle Bay sources), to read the friendly way and
// to write in plain Markdown that Obsidian opens. Bello notes and vault notes
// are editable; the others offer an editable copy. Reading mode has an
// outline, a reading time and a text size; Edit mode has an optional toolbar;
// Pwedo's helper (Gemini, with the sailor's own key) sits beside the note.

import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, MouseEvent, ReactNode } from "react";
import type { NoteDocument } from "@ship/shared-types";
import { noteTags, pathForNoteId, safeFileName, wikilinks, writeFrontmatter } from "@ship/integrations";
import { editableCopy, isBelloNote, newBelloNote, noteToMarkdown, readingStats, suggestTitle, uniqueTitle, withMarkdown } from "../../lib/belloNotes.js";
import { newId } from "../../lib/ids.js";
import { renderMarkdown } from "../../lib/markdown.js";
import { contextAt } from "../../lib/mdEdit.js";
import type { EditContext, EditState } from "../../lib/mdEdit.js";
import { canOpenVault } from "../../lib/obsidianVault.js";
import type { VaultOptions } from "../../lib/obsidianVault.js";
import { useBello, TEXT_SIZES } from "../../stores/belloStore.js";
import { useFleet } from "../../stores/fleetStore.js";
import { useRecall } from "../../stores/recallStore.js";
import { prefersReducedMotion, useSettings } from "../../stores/settingsStore.js";
import { useUi } from "../../stores/uiStore.js";
import { obsidianOpenUrl, useVault } from "../../stores/vaultStore.js";
import { BelloLogo } from "../BelloBadge.js";
import type { EditorApi } from "../bello/BelloEditor.js";
import { BelloHelper } from "../bello/BelloHelper.js";
import type { HelperTarget } from "../bello/BelloHelper.js";
import { BelloToolbar } from "../bello/BelloToolbar.js";
import { IconChevron, IconRefresh } from "../icons.js";
import { Button, Panel, TextInput, Toggle, cx } from "../ui.js";

/** If the editor's code can't load (offline, or Ship was updated meanwhile), the note stays readable. */
class EditorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="py-8 text-center text-sm text-[var(--muted-ink)]">The editor couldn't load. Check your connection, then reload the page. Your note is safe.</p>
    ) : (
      this.props.children
    );
  }
}

// CodeMirror only loads the first time someone edits.
const BelloEditor = lazy(() => import("../bello/BelloEditor.js").then((m) => ({ default: m.BelloEditor })));

const SOURCE_LABEL: Partial<Record<NoteDocument["source"], string>> = {
  bello: "Bello",
  obsidian: "vault",
  clip: "clip",
  file: "upload",
  bottle: "Bottle Bay",
  "google-drive": "Drive",
  parchment: "Parchment",
};

const SOURCE_TINT: Partial<Record<NoteDocument["source"], string>> = {
  bello: "bg-[oklch(0.94_0.06_95)] text-[oklch(0.4_0.06_80)]",
  obsidian: "bg-[oklch(0.93_0.045_300)] text-[oklch(0.38_0.07_300)]",
  clip: "bg-[oklch(0.94_0.05_20)] text-[oklch(0.42_0.08_20)]",
  file: "bg-[oklch(0.94_0.045_168)] text-[oklch(0.38_0.06_168)]",
  bottle: "bg-[oklch(0.94_0.04_200)] text-[oklch(0.38_0.06_200)]",
};

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const textOf = (note: NoteDocument) => note.pages.map((p) => p.text).join("\n\n");
const UNTITLED = /^Untitled( \d+)?$/;

interface Indexed {
  note: NoteDocument;
  tags: string[];
  haystack: string;
}

/** Tags, search text and links for every note, worked out once per change to the notes. */
function useNoteIndex(notes: readonly NoteDocument[]) {
  return useMemo(() => {
    const byPath = new Map<string, NoteDocument>();
    const byName = new Map<string, NoteDocument>();
    for (const note of notes) {
      const path = pathForNoteId(note.id);
      if (path) byPath.set(path.replace(/\.md$/i, "").toLowerCase(), note);
      if (path) byName.set(path.split("/").pop()!.replace(/\.md$/i, "").toLowerCase(), note);
    }
    for (const note of notes) if (!byName.has(note.title.toLowerCase())) byName.set(note.title.toLowerCase(), note);
    /** Obsidian's rule: a full path wins, then the shortest name that matches. */
    const resolve = (target: string): NoteDocument | null => {
      const want = target.replace(/\.md$/i, "").toLowerCase();
      return byPath.get(want) ?? byName.get(want.split("/").pop()!) ?? null;
    };

    const items: Indexed[] = [];
    const backlinks = new Map<string, Set<string>>();
    const tagCounts = new Map<string, number>();
    for (const note of notes) {
      const text = textOf(note);
      const tags = noteTags((note.properties ? writeFrontmatter(note.properties) : "") + text);
      for (const t of tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      items.push({ note, tags, haystack: `${note.title}\n${note.subject ?? ""}\n${text}`.toLowerCase() });
      for (const link of wikilinks(text)) {
        const target = link.target ? resolve(link.target) : null;
        if (!target || target.id === note.id) continue;
        if (!backlinks.has(target.id)) backlinks.set(target.id, new Set());
        backlinks.get(target.id)!.add(note.id);
      }
    }
    const topTags = [...tagCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 14).map(([t]) => t);
    return { items, resolve, backlinks, topTags };
  }, [notes]);
}

/** Makes a Bello note, saves it and returns it. */
async function createBelloNote(title: string, markdown = ""): Promise<NoteDocument> {
  const notes = useFleet.getState().notes;
  const note = newBelloNote({ id: newId(), title: uniqueTitle(title, notes.map((n) => n.title)), markdown, now: Date.now() });
  await useFleet.getState().saveNote(note);
  return note;
}

export function BelloBookPanel({ onClose }: { onClose: () => void }) {
  const notes = useFleet((s) => s.notes);
  const index = useNoteIndex(notes);
  const [focus, setFocus] = useState(false);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [heading, setHeading] = useState<string | null>(null);
  const [startInEdit, setStartInEdit] = useState(false);
  const toast = useUi((s) => s.toast);

  const selected = notes.find((n) => n.id === selectedId) ?? null;
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return index.items.filter((i) => (!tag || i.tags.some((t) => t === tag || t.startsWith(`${tag}/`))) && words.every((w) => i.haystack.includes(w)));
  }, [index, query, tag]);

  const open = (id: string, h: string | null = null, edit = false) => {
    setSelectedId(id);
    setHeading(h);
    setStartInEdit(edit);
  };

  const makeNew = async (title = "Untitled", markdown = "") => {
    try {
      const note = await createBelloNote(title, markdown);
      open(note.id, null, true);
    } catch {
      toast("The browser wouldn't save a new note here.", "warning");
    }
  };

  return (
    <Panel title="Bello Book" subtitle="Write, read and link your notes, all in plain Markdown" icon={<BelloLogo size={36} aura={false} />} onClose={onClose} xl>
      <div className={cx("grid gap-5", !focus && "sm:grid-cols-[minmax(0,15.5rem)_minmax(0,1fr)]")}>
        {!focus && (
          <aside className={cx("min-w-0 space-y-3 sm:sticky sm:top-0 sm:self-start", selected && "hidden sm:block")}>
            <button
              type="button"
              onClick={() => void makeNew()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[oklch(0.86_0.07_95)] bg-[oklch(0.95_0.07_95)] px-3 py-2.5 font-display text-base text-[oklch(0.36_0.05_80)] shadow-[0_2px_0_0_oklch(0.86_0.07_95)] transition-transform active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M8 3v10M3 8h10" />
              </svg>
              New note
            </button>
            <TextInput type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" aria-label="Search notes" />
            {index.topTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5" aria-label="Filter by tag">
                {index.topTags.map((t) => (
                  <TagChip key={t} tag={t} active={tag === t} onClick={() => setTag(tag === t ? null : t)} />
                ))}
                {tag && !index.topTags.includes(tag) && <TagChip tag={tag} active onClick={() => setTag(null)} />}
              </div>
            )}
            <NoteList items={shown} total={notes.length} selectedId={selectedId} onOpen={(id) => open(id)} />
            <VaultCard />
          </aside>
        )}

        <section className={cx("min-w-0", !selected && !focus && "hidden sm:block", focus && "mx-auto w-full max-w-[78ch]")}>
          {selected ? (
            <NoteView
              key={selected.id}
              note={selected}
              heading={heading}
              startInEdit={startInEdit}
              focus={focus}
              onFocusMode={setFocus}
              backlinks={[...(index.backlinks.get(selected.id) ?? [])].map((id) => notes.find((n) => n.id === id)).filter((n): n is NoteDocument => !!n)}
              resolve={index.resolve}
              onOpen={open}
              onMissingLink={(target) => void makeNew(target, `# ${target}\n\n`)}
              onTag={(t) => {
                setTag(t);
                setSelectedId(null);
                setFocus(false);
              }}
              onBack={() => {
                setSelectedId(null);
                setFocus(false);
              }}
            />
          ) : (
            <Welcome hasNotes={notes.length > 0} onNew={() => void makeNew()} />
          )}
        </section>
      </div>
    </Panel>
  );
}

function TagChip({ tag, active, onClick }: { tag: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        "rounded-full border px-2 py-0.5 text-xs transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]",
        active ? "border-transparent bg-[oklch(0.86_0.07_300)] text-[oklch(0.3_0.06_300)]" : "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--muted-ink)] hover:text-[var(--page-ink)]",
      )}
    >
      #{tag}
      {active && <span aria-hidden="true"> ×</span>}
    </button>
  );
}

const GROUPS: { label: string; test: (n: NoteDocument) => boolean }[] = [
  { label: "My Bello notes", test: (n) => n.source === "bello" },
  { label: "Obsidian vault", test: (n) => n.source === "obsidian" },
  { label: "Clips, uploads & finds", test: (n) => n.source !== "bello" && n.source !== "obsidian" },
];

function NoteList({ items, total, selectedId, onOpen }: { items: Indexed[]; total: number; selectedId: string | null; onOpen: (id: string) => void }) {
  if (total === 0) return null;
  if (items.length === 0) return <p className="text-sm text-[var(--muted-ink)]">No notes match.</p>;
  return (
    <nav aria-label="Notes" className="max-h-[52dvh] space-y-3 overflow-y-auto pr-1 sm:max-h-[50dvh]">
      {GROUPS.map((g) => {
        let group = items.filter((i) => g.test(i.note));
        if (!group.length) return null;
        // Your own notes: the one you wrote in last comes first.
        if (g.label === "My Bello notes") group = [...group].sort((a, b) => (b.note.modified ?? 0) - (a.note.modified ?? 0));
        return (
          <div key={g.label}>
            <p className="mb-1 px-2 font-display text-xs tracking-wide text-[var(--muted-ink)]">
              {g.label} <span className="opacity-70">· {group.length}</span>
            </p>
            <ul className="space-y-0.5">
              {group.map(({ note }) => (
                <li key={note.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(note.id)}
                    aria-current={note.id === selectedId}
                    className={cx(
                      "flex w-full items-start gap-2 rounded-xl px-2 py-1.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]",
                      note.id === selectedId ? "bg-[var(--surface-3)]" : "hover:bg-[var(--surface-2)]",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] leading-snug">{note.title}</span>
                      {note.subject && <span className="block truncate text-xs text-[var(--muted-ink)]">{note.subject}</span>}
                    </span>
                    {note.source !== "bello" && note.source !== "obsidian" && (
                      <span className={cx("mt-0.5 shrink-0 rounded-full px-1.5 text-[11px]", SOURCE_TINT[note.source] ?? "bg-[var(--surface-3)] text-[var(--muted-ink)]")}>{SOURCE_LABEL[note.source] ?? note.source}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function Welcome({ hasNotes, onNew }: { hasNotes: boolean; onNew: () => void }) {
  return (
    <div className="grid place-items-center gap-4 rounded-[2rem] border border-dashed border-[var(--border-subtle)] bg-[var(--bello-paper)] px-6 py-10 text-center">
      <BelloLogo size={112} />
      <div>
        <p className="font-display text-2xl">{hasNotes ? "Pick a note, or start a new one" : "Welcome to Bello Book"}</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--muted-ink)]">Pwedo keeps every note here as plain Markdown, so Obsidian and any other notes app can open it too.</p>
      </div>
      <div className="grid w-full max-w-2xl gap-3 text-left sm:grid-cols-3">
        <Tip title="Write" hue={95}>
          <button type="button" onClick={onNew} className="font-semibold underline underline-offset-4">
            New note
          </button>{" "}
          opens a page. Turn on the toolbar for bold, colors, lists and tables.
        </Tip>
        <Tip title="Link" hue={300}>
          Type <code>[[</code> and a note's name to link it. Linked notes show each other under "Linked from".
        </Tip>
        <Tip title="Study" hue={168}>
          Blurt any note in Study Sheets, or ask Pwedo to summarize it, quiz you or make flashcards.
        </Tip>
      </div>
    </div>
  );
}

function Tip({ title, hue, children }: { title: string; hue: number; children: ReactNode }) {
  return (
    <div className="rounded-2xl p-3 text-sm leading-snug text-[oklch(0.35_0.03_70)]" style={{ background: `oklch(0.95 0.045 ${hue})` }}>
      <p className="mb-0.5 font-display text-base" style={{ color: `oklch(0.38 0.08 ${hue})` }}>
        {title}
      </p>
      {children}
    </div>
  );
}

// ---- One note: reading and editing ----------------------------------------------------------------

type SaveStatus = "idle" | "saving" | "saved" | "error" | "conflict";

interface Conflict {
  theirs: string | null;
  theirsModified: number | null;
}

function NoteView({
  note,
  heading,
  startInEdit,
  focus,
  onFocusMode,
  backlinks,
  resolve,
  onOpen,
  onMissingLink,
  onTag,
  onBack,
}: {
  note: NoteDocument;
  heading: string | null;
  startInEdit: boolean;
  focus: boolean;
  onFocusMode: (on: boolean) => void;
  backlinks: NoteDocument[];
  resolve: (target: string) => NoteDocument | null;
  onOpen: (id: string, heading?: string | null, edit?: boolean) => void;
  onMissingLink: (target: string) => void;
  onTag: (tag: string) => void;
  onBack: () => void;
}) {
  const prefs = useBello();
  const toast = useUi((s) => s.toast);
  const vault = useVault();
  const path = pathForNoteId(note.id);
  const bello = isBelloNote(note);
  const vaultEditable = note.source === "obsidian" && vault.mode === "folder" && vault.permission === "granted";
  const editable = bello || vaultEditable;

  const [text, setTextState] = useState(() => noteToMarkdown(note));
  const textRef = useRef(text);
  const noteRef = useRef(note);
  noteRef.current = note;
  const [loaded, setLoaded] = useState(!vaultEditable);
  const [mode, setMode] = useState<"read" | "edit">(() => (editable && (startInEdit || prefs.mode === "edit") ? "edit" : "read"));
  const [editorMounted, setEditorMounted] = useState(mode === "edit");
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [ctx, setCtx] = useState<EditContext | null>(null);
  const [helperOpen, setHelperOpen] = useState(prefs.helper);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const apiRef = useRef<EditorApi | null>(null);
  const readRef = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const saving = useRef(false);
  const again = useRef(false);
  const base = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const conflictRef = useRef<Conflict | null>(null);
  conflictRef.current = conflict;

  // A vault note is edited from the file itself, so the text (and its modified time) come fresh from disk.
  useEffect(() => {
    if (!vaultEditable || !path) return;
    let live = true;
    void vault.readNote(path).then((disk) => {
      if (!live) return;
      if (disk) {
        textRef.current = disk.text;
        setTextState(disk.text);
        base.current = disk.modified;
      } else {
        base.current = null;
      }
      setLoaded(true);
    });
    return () => {
      live = false;
    };
    // Only when the note opens; later changes arrive through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = useCallback(async (force = false): Promise<void> => {
    clearTimeout(timer.current);
    if (!dirty.current && !force) return;
    if (conflictRef.current && !force) return;
    if (saving.current) {
      again.current = true;
      return;
    }
    saving.current = true;
    dirty.current = false;
    const textNow = textRef.current;
    setStatus("saving");
    try {
      const current = noteRef.current;
      if (isBelloNote(current)) {
        let next = withMarkdown(current, textNow, Date.now());
        // An untitled note takes its first line as its name, as soon as it has one.
        const suggested = UNTITLED.test(current.title) ? suggestTitle(textNow) : null;
        if (suggested) next = { ...next, title: uniqueTitle(suggested, useFleet.getState().notes.filter((n) => n.id !== current.id).map((n) => n.title)) };
        await useFleet.getState().saveNote(next);
      } else {
        const p = pathForNoteId(current.id);
        if (!p) throw new Error("This note isn't in the vault.");
        const r = await useVault.getState().saveNote(p, textNow, base.current, force);
        if (!r.ok) {
          dirty.current = true;
          setConflict({ theirs: r.theirs, theirsModified: r.theirsModified });
          setStatus("conflict");
          return;
        }
        base.current = r.modified;
      }
      setSaveError(null);
      setStatus(dirty.current ? "idle" : "saved");
    } catch (e) {
      dirty.current = true;
      setSaveError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    } finally {
      saving.current = false;
      if (again.current && !conflictRef.current) {
        again.current = false;
        void save();
      }
    }
  }, []);

  const onText = useCallback(
    (t: string) => {
      textRef.current = t;
      setTextState(t);
      dirty.current = true;
      setStatus((s) => (s === "conflict" ? s : "idle"));
      clearTimeout(timer.current);
      // Autosave a moment after the typing stops.
      timer.current = setTimeout(() => void save(), 800);
    },
    [save],
  );

  // Saves what's left when the note closes or the page hides.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && void save();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      if (dirty.current && !conflictRef.current) void save();
    };
  }, [save]);

  // A newer copy from elsewhere (another device's sync, or Obsidian) replaces the text, unless the sailor has unsaved typing.
  useEffect(() => {
    if (dirty.current || saving.current) return;
    if (vaultEditable && path) {
      if (base.current === null || note.modified === base.current) return;
      void useVault
        .getState()
        .readNote(path)
        .then((disk) => {
          if (!disk || dirty.current || saving.current) return;
          base.current = disk.modified;
          textRef.current = disk.text;
          setTextState(disk.text);
          apiRef.current?.replaceAll(disk.text);
        });
      return;
    }
    const md = noteToMarkdown(note);
    if (md === textRef.current || bello) {
      if (bello && md !== textRef.current) {
        textRef.current = md;
        setTextState(md);
        apiRef.current?.replaceAll(md);
      }
      return;
    }
    textRef.current = md;
    setTextState(md);
  }, [note, vaultEditable, path, bello]);

  const switchMode = useCallback(
    (next: "read" | "edit") => {
      if (next === "edit" && !editable) return;
      setMode(next);
      useBello.getState().set({ mode: next });
      if (next === "edit") {
        setEditorMounted(true);
        requestAnimationFrame(() => apiRef.current?.focus());
      } else void save();
    },
    [editable, save],
  );

  // Ctrl+E or Cmd+E switches between Edit and Reading, as in Obsidian.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        switchMode(mode === "edit" ? "read" : "edit");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, switchMode]);

  const run = useCallback((fn: (s: EditState) => EditState) => {
    const api = apiRef.current;
    if (api) api.apply(fn(api.getState()));
  }, []);

  /** Puts Markdown into the note: at the cursor in Edit mode, at the end in Reading mode. */
  const insertMarkdown = (md: string, replace = false) => {
    const api = apiRef.current;
    if (api && mode === "edit") {
      const s = api.getState();
      if (replace && s.from !== s.to) {
        api.apply({ text: s.text.slice(0, s.from) + md + s.text.slice(s.to), from: s.from, to: s.from + md.length });
        return;
      }
      const before = s.text.slice(0, s.to);
      const pre = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
      const insert = `${pre}${md}\n`;
      api.apply({ text: before + insert + s.text.slice(s.to), from: s.to + insert.length, to: s.to + insert.length });
      return;
    }
    const cur = textRef.current.replace(/\s+$/, "");
    onText(`${cur}${cur ? "\n\n" : ""}${md}\n`);
    toast("Added at the end of the note.", "reward");
  };

  const helperTarget: HelperTarget = {
    title: note.title,
    getText: () => textRef.current,
    getSelection: () => {
      if (mode === "edit" && apiRef.current) {
        const s = apiRef.current.getState();
        return s.text.slice(s.from, s.to);
      }
      const sel = window.getSelection();
      return sel && readRef.current?.contains(sel.anchorNode) ? sel.toString() : "";
    },
    canInsert: editable,
    canReplace: () => mode === "edit" && !!apiRef.current && apiRef.current.getState().from !== apiRef.current.getState().to,
    insert: (md) => insertMarkdown(md),
    replace: (md) => insertMarkdown(md, true),
  };

  const resolveConflict = async (choice: "theirs" | "mine" | "copy") => {
    const c = conflict;
    if (!c || !path) return;
    if (choice === "copy") {
      try {
        const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
        const made = await useVault.getState().createNote(dir, `${note.title} (from Bello Book)`, textRef.current);
        toast(`Saved your version as ${made}.`, "reward");
      } catch (e) {
        toast(`Couldn't save a copy: ${e instanceof Error ? e.message : String(e)}`, "warning");
        return;
      }
    }
    if (choice === "mine") {
      setConflict(null);
      conflictRef.current = null;
      dirty.current = true;
      await save(true);
      return;
    }
    // Keep theirs (also after saving a copy of mine).
    setConflict(null);
    conflictRef.current = null;
    dirty.current = false;
    if (c.theirs === null) {
      onBack();
      void useVault.getState().sync();
      return;
    }
    base.current = c.theirsModified;
    textRef.current = c.theirs;
    setTextState(c.theirs);
    apiRef.current?.replaceAll(c.theirs);
    setStatus("saved");
    void useVault.getState().sync();
  };

  const copyToBello = async () => {
    const copy = editableCopy(
      { ...note, pages: [{ id: "1", text: textRef.current.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, "") }] },
      { id: newId(), now: Date.now(), takenTitles: useFleet.getState().notes.map((n) => n.title) },
    );
    await useFleet.getState().saveNote(copy);
    toast(`Made "${copy.title}", a copy you can edit.`, "reward");
    onOpen(copy.id, null, true);
  };

  const moveToVault = async () => {
    try {
      await save();
      const made = await useVault.getState().createNote("Bello Book", note.title, textRef.current);
      useFleet.getState().removeNote(note.id);
      toast(`Moved to your vault as ${made}.`, "reward");
      onOpen(`obsidian:${made}`);
    } catch (e) {
      toast(`Couldn't move it: ${e instanceof Error ? e.message : String(e)}`, "warning");
    }
  };

  const download = () => {
    const blob = new Blob([textRef.current], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${safeFileName(note.title)}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const rename = (title: string) => {
    const t = title.replace(/\s+/g, " ").trim();
    if (!t || t === note.title) return;
    const fresh = uniqueTitle(t, useFleet.getState().notes.filter((n) => n.id !== note.id).map((n) => n.title));
    void useFleet.getState().saveNote({ ...noteRef.current, title: fresh, modified: Date.now() });
  };

  const showHelper = (on: boolean) => {
    setHelperOpen(on);
    useBello.getState().set({ helper: on });
  };

  const stats = useMemo(() => readingStats(text), [text]);
  const reduced = prefersReducedMotion(useSettings.getState().motion);

  return (
    <div className={cx("grid gap-5", helperOpen && !focus && "xl:grid-cols-[minmax(0,1fr)_21rem]")}>
      <article className="min-w-0" style={{ ["--bello-size" as string]: `${prefs.textSize}px` }}>
        <NoteHeader
          note={note}
          bello={bello}
          focus={focus}
          path={path}
          vaultName={vault.mode === "folder" ? vault.name : null}
          stats={stats}
          confirmDelete={confirmDelete}
          onConfirmDelete={setConfirmDelete}
          onDelete={() => {
            clearTimeout(timer.current);
            dirty.current = false;
            useFleet.getState().removeNote(note.id);
            toast(`Deleted "${note.title}".`);
            onBack();
          }}
          onRename={rename}
          onBack={onBack}
          onCopy={() => void copyToBello()}
          onMoveToVault={bello && vault.canEdit() ? () => void moveToVault() : null}
          onDownload={download}
          onCopyMarkdown={() =>
            navigator.clipboard
              ?.writeText(textRef.current)
              .then(() => toast("Copied as Markdown."))
              .catch(() => toast("The browser wouldn't copy it.", "warning"))
          }
          vaultNeedsReconnect={note.source === "obsidian" && vault.mode === "folder" && vault.permission !== "granted"}
          editable={editable}
        />

        <ModeBar
          mode={mode}
          editable={editable}
          onMode={switchMode}
          status={status}
          saveError={saveError}
          onRetry={() => void save(true)}
          toolbar={prefs.toolbar}
          onToolbar={(on) => useBello.getState().set({ toolbar: on })}
          helper={helperOpen}
          onHelper={showHelper}
          focus={focus}
          onFocus={onFocusMode}
          textSize={prefs.textSize}
          onTextSize={(size) => useBello.getState().set({ textSize: size })}
        />

        {conflict && <ConflictCard conflict={conflict} onChoose={(c) => void resolveConflict(c)} />}

        {!loaded ? (
          <p className="py-8 text-center text-sm text-[var(--muted-ink)]">Opening the note from your vault…</p>
        ) : (
          <>
            {editorMounted && (
              <div className={cx(mode !== "edit" && "hidden")}>
                {prefs.toolbar && (
                  <div className="sticky top-[-1rem] z-10 -mx-1 mb-2 bg-[var(--surface-1)] px-1 pb-1 pt-1">
                    <BelloToolbar ctx={ctx} run={run} onUndo={() => apiRef.current?.undo()} onRedo={() => apiRef.current?.redo()} />
                  </div>
                )}
                <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bello-paper)] px-3 focus-within:border-[oklch(0.8_0.06_300)] sm:px-5">
                  <EditorBoundary>
                    <Suspense fallback={<p className="py-8 text-center text-sm text-[var(--muted-ink)]">Opening the editor…</p>}>
                      <BelloEditor initialText={textRef.current} apiRef={apiRef} onChange={onText} onSelection={(s) => setCtx(contextAt(s))} label={`Editing ${note.title}`} />
                    </Suspense>
                  </EditorBoundary>
                </div>
              </div>
            )}
            {mode === "read" && (
              <Reader
                text={text}
                note={note}
                heading={heading}
                readRef={readRef}
                reduced={reduced}
                resolve={resolve}
                onOpen={onOpen}
                onMissingLink={onMissingLink}
                onTag={onTag}
                editable={editable}
                onStartWriting={() => switchMode("edit")}
              />
            )}
          </>
        )}

        {backlinks.length > 0 && (
          <footer className="mt-6 border-t border-dashed border-[var(--border-subtle)] pt-3">
            <p className="mb-1 text-sm text-[var(--muted-ink)]">Linked from</p>
            <ul className="flex flex-wrap gap-1.5">
              {backlinks.map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => onOpen(b.id)} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-sm hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-[var(--page-ink)]">
                    <IconChevron dir="left" size={12} /> {b.title}
                  </button>
                </li>
              ))}
            </ul>
          </footer>
        )}
      </article>

      {helperOpen && !focus && (
        <div className="fixed inset-x-2 bottom-2 z-40 h-[72dvh] rounded-3xl bg-[var(--surface-1)] shadow-[0_-12px_40px_-12px_rgb(0_0_0_/_0.35)] xl:sticky xl:inset-auto xl:top-0 xl:z-auto xl:h-[calc(92dvh-8rem)] xl:bg-transparent xl:shadow-none">
          <BelloHelper target={helperTarget} onClose={() => showHelper(false)} />
        </div>
      )}
    </div>
  );
}

function NoteHeader({
  note,
  bello,
  focus,
  path,
  vaultName,
  stats,
  confirmDelete,
  onConfirmDelete,
  onDelete,
  onRename,
  onBack,
  onCopy,
  onMoveToVault,
  onDownload,
  onCopyMarkdown,
  vaultNeedsReconnect,
  editable,
}: {
  note: NoteDocument;
  bello: boolean;
  focus: boolean;
  path: string | null;
  vaultName: string | null;
  stats: { words: number; minutes: number };
  confirmDelete: boolean;
  onConfirmDelete: (on: boolean) => void;
  onDelete: () => void;
  onRename: (title: string) => void;
  onBack: () => void;
  onCopy: () => void;
  onMoveToVault: (() => void) | null;
  onDownload: () => void;
  onCopyMarkdown: () => void;
  vaultNeedsReconnect: boolean;
  editable: boolean;
}) {
  const [title, setTitle] = useState(note.title);
  useEffect(() => setTitle(note.title), [note.title]);
  const cardCount = useRecall((s) => (path ? s.cards.filter((c) => c.deckId === `obsidian:${path}`).length : 0));
  const meta = [
    SOURCE_LABEL[note.source] ?? note.source,
    path ?? note.subject,
    note.modified ? `edited ${new Date(note.modified).toLocaleDateString()}` : null,
    stats.words ? `${stats.minutes} min read · ${stats.words.toLocaleString()} words` : null,
  ].filter(Boolean);

  return (
    <header className="mb-3 space-y-1.5">
      <Button size="sm" className="-ml-1.5 sm:hidden" onClick={onBack}>
        <IconChevron dir="left" size={14} /> All notes
      </Button>
      {bello ? (
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => (title.trim() ? onRename(title) : setTitle(note.title))}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setTitle(note.title);
              e.currentTarget.blur();
            }
          }}
          aria-label="Note title"
          className="w-full rounded-xl border border-transparent bg-transparent px-1 font-display text-[1.7rem] leading-tight text-[var(--page-ink)] outline-none hover:border-[var(--border-subtle)] focus:border-[var(--border-subtle)] focus:bg-[var(--surface-2)]"
        />
      ) : (
        <h3 className="px-1 font-display text-[1.7rem] leading-tight">{note.title}</h3>
      )}
      <p className="px-1 text-xs text-[var(--muted-ink)]">{meta.join(" · ")}</p>
      {!focus && (
        <div className="-ml-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5">
          <Button size="sm" variant="seafoam" className="!text-[var(--bello-ok)]" onClick={() => useUi.getState().blurtNote(note.id)}>
            Blurt this
          </Button>
          {cardCount > 0 && (
            <Button size="sm" onClick={() => useUi.getState().openPanel("flashcards")}>
              {cardCount} flashcard{cardCount === 1 ? "" : "s"}
            </Button>
          )}
          {!editable && !vaultNeedsReconnect && (
            <Button size="sm" variant="primary" className="font-semibold" onClick={onCopy}>
              Make an editable copy
            </Button>
          )}
          {vaultNeedsReconnect && (
            <Button size="sm" variant="primary" className="font-semibold" onClick={() => void useVault.getState().reconnect()}>
              Reconnect the vault to edit
            </Button>
          )}
          {onMoveToVault && (
            <Button size="sm" onClick={onMoveToVault} title="Save it in your vault's Bello Book folder, as a note Obsidian opens">
              Move to my vault
            </Button>
          )}
          {vaultName && path && (
            <a href={obsidianOpenUrl(vaultName, path)} className="px-1.5 py-0.5 text-sm text-[var(--bello-link)] underline-offset-4 hover:underline">
              Open in Obsidian
            </a>
          )}
          {note.url && (
            <a href={note.url} target="_blank" rel="noopener noreferrer" className="px-1.5 py-0.5 text-sm underline-offset-4 hover:underline">
              Original page
            </a>
          )}
          <Button size="sm" onClick={onCopyMarkdown}>
            Copy Markdown
          </Button>
          <Button size="sm" onClick={onDownload}>
            Download .md
          </Button>
          {bello &&
            (confirmDelete ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[oklch(0.95_0.04_20)] px-2 text-sm text-[#7a3a31]" role="group" aria-label="Delete this note?">
                Delete for good?
                <Button size="sm" variant="danger" className="font-semibold" onClick={onDelete}>
                  Delete
                </Button>
                <Button size="sm" className="text-[#7a3a31]" onClick={() => onConfirmDelete(false)}>
                  Keep it
                </Button>
              </span>
            ) : (
              <Button size="sm" variant="danger" className="!text-[var(--bello-danger)]" onClick={() => onConfirmDelete(true)}>
                Delete
              </Button>
            ))}
        </div>
      )}
    </header>
  );
}

function ModeBar({
  mode,
  editable,
  onMode,
  status,
  saveError,
  onRetry,
  toolbar,
  onToolbar,
  helper,
  onHelper,
  focus,
  onFocus,
  textSize,
  onTextSize,
}: {
  mode: "read" | "edit";
  editable: boolean;
  onMode: (m: "read" | "edit") => void;
  status: SaveStatus;
  saveError: string | null;
  onRetry: () => void;
  toolbar: boolean;
  onToolbar: (on: boolean) => void;
  helper: boolean;
  onHelper: (on: boolean) => void;
  focus: boolean;
  onFocus: (on: boolean) => void;
  textSize: number;
  onTextSize: (n: number) => void;
}) {
  const sizeAt = TEXT_SIZES.indexOf(textSize as (typeof TEXT_SIZES)[number]);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-2">
      <div role="radiogroup" aria-label="Mode (Ctrl+E switches)" className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5">
        {(["read", "edit"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            disabled={m === "edit" && !editable}
            title={m === "edit" ? (editable ? "Edit (Ctrl+E)" : "This note can't be changed here: make an editable copy") : "Reading (Ctrl+E)"}
            onClick={() => onMode(m)}
            className={cx(
              "rounded-full px-3.5 py-1 text-sm transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-50",
              mode === m ? "bg-[var(--bello-btn-on)] font-semibold text-[var(--bello-btn-on-ink)] shadow-[0_1px_0_rgb(0_0_0_/_0.08)]" : "text-[var(--muted-ink)] hover:text-[var(--page-ink)]",
            )}
          >
            {m === "read" ? "Reading" : "Edit"}
          </button>
        ))}
      </div>

      {mode === "edit" ? (
        <Chip on={toolbar} onClick={() => onToolbar(!toolbar)} label="Toolbar" />
      ) : (
        <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5" role="group" aria-label="Text size">
          <button type="button" aria-label="Smaller text" disabled={sizeAt <= 0} onClick={() => onTextSize(TEXT_SIZES[sizeAt - 1]!)} className="rounded-full px-2 py-0.5 font-display text-xs disabled:opacity-40">
            A
          </button>
          <span className="px-1 text-xs tabular-nums text-[var(--muted-ink)]">{textSize}</span>
          <button type="button" aria-label="Bigger text" disabled={sizeAt >= TEXT_SIZES.length - 1} onClick={() => onTextSize(TEXT_SIZES[sizeAt + 1]!)} className="rounded-full px-2 py-0.5 font-display text-base leading-none disabled:opacity-40">
            A
          </button>
        </span>
      )}
      <Chip on={helper} onClick={() => onHelper(!helper)} label="Ask Pwedo" />
      <Chip on={focus} onClick={() => onFocus(!focus)} label={focus ? "Show everything" : "Just the note"} />

      <span className="ml-auto text-xs text-[var(--muted-ink)]" role="status" aria-live="polite">
        {status === "saving" && "Saving…"}
        {status === "saved" && (
          <span className="inline-flex items-center gap-1 text-[oklch(0.5_0.08_160)]">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2.5 6.5l2.2 2.2 4.8-5" />
            </svg>
            Saved
          </span>
        )}
        {status === "error" && (
          <span className="text-[var(--bello-danger)]">
            Couldn't save{saveError ? ` (${saveError})` : ""}.{" "}
            <button type="button" className="font-semibold underline" onClick={onRetry}>
              Try again
            </button>
          </span>
        )}
        {status === "conflict" && <span className="text-[#8A5A1F]">Waiting for your choice</span>}
      </span>
    </div>
  );
}

function Chip({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        "rounded-full border px-3 py-1 text-sm transition-[background-color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]",
        on ? "border-transparent bg-[var(--bello-context-bg)] text-[var(--bello-context-ink)]" : "border-[var(--border-subtle)] text-[var(--muted-ink)] hover:text-[var(--page-ink)]",
      )}
    >
      {label}
    </button>
  );
}

function ConflictCard({ conflict, onChoose }: { conflict: Conflict; onChoose: (c: "theirs" | "mine" | "copy") => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const gone = conflict.theirs === null;
  return (
    <div ref={ref} tabIndex={-1} role="alertdialog" aria-labelledby="bello-conflict-title" className="mb-3 flex gap-3 rounded-3xl border border-[oklch(0.85_0.07_70)] bg-[oklch(0.96_0.04_80)] p-4 text-[oklch(0.35_0.04_70)] outline-none">
      <BelloLogo size={48} aura={false} />
      <div className="min-w-0 space-y-2">
        <p id="bello-conflict-title" className="font-display text-lg leading-tight">
          {gone ? "This note was deleted in Obsidian" : "This note changed in Obsidian"}
        </p>
        <p className="text-sm">
          {gone
            ? "While you were writing, the file was removed from your vault. Ship hasn't saved anything over it. What would you like?"
            : "While you were writing here, the file changed on your computer (in Obsidian, or another device's sync). Pwedo didn't save over it. Which version should stay?"}
        </p>
        <div className="-ml-2 flex flex-wrap gap-x-1">
          <Button size="sm" variant="primary" className="font-semibold text-[oklch(0.35_0.04_70)]" onClick={() => onChoose("mine")}>
            {gone ? "Put my version back" : "Keep mine"}
          </Button>
          <Button size="sm" className="text-[oklch(0.35_0.04_70)]" onClick={() => onChoose("copy")}>
            Save mine as a copy
          </Button>
          <Button size="sm" className="text-[oklch(0.35_0.04_70)]" onClick={() => onChoose("theirs")}>
            {gone ? "Let it go" : "Keep theirs"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---- Reading mode ----------------------------------------------------------------------------------

function Reader({
  text,
  note,
  heading,
  readRef,
  reduced,
  resolve,
  onOpen,
  onMissingLink,
  onTag,
  editable,
  onStartWriting,
}: {
  text: string;
  note: NoteDocument;
  heading: string | null;
  readRef: React.RefObject<HTMLDivElement | null>;
  reduced: boolean;
  resolve: (target: string) => NoteDocument | null;
  onOpen: (id: string, heading?: string | null) => void;
  onMissingLink: (target: string) => void;
  onTag: (tag: string) => void;
  editable: boolean;
  onStartWriting: () => void;
}) {
  const rendered = useMemo(() => renderMarkdown(text), [text]);
  // A note that opens with "# Its title" shouldn't show the title twice.
  const firstHeading = /^<h1[^>]*>([^<]*)<\/h1>/.exec(rendered.html)?.[1]?.trim();
  const html = firstHeading !== undefined && firstHeading === escapeHtml(note.title.trim()) ? rendered.html.replace(/^<h1[^>]*>[^<]*<\/h1>\n?/, "") : rendered.html;
  const properties = Object.entries(rendered.properties).filter(([k]) => !["title", "tags", "tag", "cssclasses"].includes(k));
  const headings = rendered.headings.filter((h) => h.level <= 3 && h.id && !(h.level === 1 && h.text === note.title.trim()));
  const showOutline = headings.length >= 2;

  const jump = useCallback(
    (id: string) => {
      const el = readRef.current?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
      if (!el) return;
      el.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
      el.classList.remove("bello-flash");
      void el.offsetWidth;
      el.classList.add("bello-flash");
    },
    [readRef, reduced],
  );

  useEffect(() => {
    if (!heading) return void readRef.current?.closest(".overflow-y-auto")?.scrollTo({ top: 0 });
    const target = rendered.headings.find((h) => h.text.toLowerCase() === heading.toLowerCase());
    if (target) requestAnimationFrame(() => jump(target.id));
    // Only when a link asks for a heading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heading]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a.md-wikilink, a.md-tag");
    if (!a) return;
    e.preventDefault();
    if (a.dataset.tag) return onTag(a.dataset.tag);
    const target = a.dataset.wikilink ?? "";
    const found = target ? resolve(target) : note;
    if (found) onOpen(found.id, a.dataset.heading ?? null);
    else onMissingLink(target);
  };

  const empty = !text.replace(/^---[\s\S]*?---/, "").trim();

  return (
    <div className={cx("bello-reading grid gap-6", showOutline && "lg:grid-cols-[minmax(0,1fr)_12.5rem]")}>
      <div className="min-w-0">
        {showOutline && (
          <details className="mb-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-2 lg:hidden">
            <summary className="cursor-pointer font-display text-sm text-[var(--muted-ink)]">Contents · {headings.length} sections</summary>
            <Outline headings={headings} onJump={jump} />
          </details>
        )}
        {properties.length > 0 && (
          <dl className="mb-4 grid max-w-[68ch] grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-2 text-sm">
            {properties.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-[var(--muted-ink)]">{k}</dt>
                <dd className="min-w-0 break-words">{Array.isArray(v) ? v.join(", ") : v}</dd>
              </div>
            ))}
          </dl>
        )}
        {empty ? (
          <div className="grid max-w-[68ch] place-items-center gap-2 rounded-3xl border border-dashed border-[var(--border-subtle)] px-6 py-10 text-center">
            <BelloLogo size={64} aura={false} />
            <p className="text-[var(--muted-ink)]">This page is empty for now.</p>
            {editable && (
              <Button variant="primary" className="font-semibold" onClick={onStartWriting}>
                Start writing
              </Button>
            )}
          </div>
        ) : (
          // renderMarkdown escapes any HTML in the note except the exact color tags Obsidian writes.
          <div ref={readRef} className="md-note" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </div>
      {showOutline && (
        <nav aria-label="Outline" className="hidden lg:block">
          <div className="sticky top-0 max-h-[70dvh] overflow-y-auto rounded-2xl bg-[var(--surface-2)] px-3 py-2.5">
            <p className="mb-1 font-display text-sm text-[var(--muted-ink)]">On this page</p>
            <Outline headings={headings} onJump={jump} />
          </div>
        </nav>
      )}
    </div>
  );
}

function Outline({ headings, onJump }: { headings: { level: number; text: string; id: string }[]; onJump: (id: string) => void }) {
  const top = Math.min(...headings.map((h) => h.level));
  return (
    <ol className="mt-1 space-y-0.5 text-sm">
      {headings.map((h) => (
        <li key={h.id} style={{ paddingLeft: `${(h.level - top) * 0.85}rem` }}>
          <button type="button" onClick={() => onJump(h.id)} className="w-full rounded-lg px-1.5 py-0.5 text-left leading-snug text-[var(--page-ink)] hover:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-[var(--page-ink)]">
            {h.text}
          </button>
        </li>
      ))}
    </ol>
  );
}

// ---- The vault card ------------------------------------------------------------------------------

const OPTION_TEXT: Record<keyof VaultOptions, { label: string; hint: string }> = {
  clippings: { label: "Clippings", hint: "Lookout clips go to Clippings/, like Obsidian's Web Clipper." },
  planner: { label: "Banana Planna", hint: "Kept up to date in Ship/Planner.md." },
  kanban: { label: "Kanban board", hint: "Ship/Kanban.md, which Obsidian's Kanban plugin opens as a board." },
  decks: { label: "Flashcard decks", hint: "Written to Ship/Flashcards/ as question::answer lines." },
  notes: { label: "Uploaded notes", hint: "PDF, Word and PowerPoint notes copied to Ship/Notes/." },
};

function ago(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}

const VaultMark = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
    <path d="M3.5 3.5h3l1.2 1.4h4.8v7.6h-9Z" />
    <path d="M5.5 8.5h5M5.5 10.5h3" strokeLinecap="round" />
  </svg>
);

function VaultCard() {
  const v = useVault();
  const [showOptions, setShowOptions] = useState(false);
  const folderRef = useRef<HTMLInputElement>(null);
  const onFolder = (e: ChangeEvent<HTMLInputElement>) => {
    void v.importFolder([...(e.target.files ?? [])]);
    e.target.value = "";
  };
  const folderInput = (
    // webkitdirectory picks a whole folder; React doesn't know the attribute, so it's passed as a string.
    <input ref={folderRef} type="file" className="hidden" onChange={onFolder} {...{ webkitdirectory: "", directory: "" }} multiple />
  );

  return (
    <div className="bello-vault-card rounded-2xl border p-3 text-sm">
      {folderInput}
      <p className="mb-1 flex items-center gap-1.5 font-display text-base">
        <VaultMark /> Obsidian vault
      </p>

      {v.mode === null && (
        <>
          <p className="mb-2 text-xs leading-snug opacity-80">
            {canOpenVault()
              ? "Read and edit your vault's notes here, and keep clippings, Banana Planna and decks in it. Ship changes a note of yours only when you edit it in Bello Book, and never over a change made in Obsidian."
              : "This browser can't keep a folder open (Chrome, Edge and Opera can), so Ship reads a copy of your vault instead. Copies can't be edited, but you can make a Bello note from any of them."}
          </p>
          {canOpenVault() ? (
            <Button variant="primary" className="-ml-2 font-semibold" onClick={() => void v.connect()}>
              Open my vault…
            </Button>
          ) : (
            <Button variant="primary" className="-ml-2 font-semibold" onClick={() => folderRef.current?.click()}>
              Read a vault folder…
            </Button>
          )}
        </>
      )}

      {v.mode === "folder" && (
        <>
          <p className="truncate">
            <strong className="font-semibold">{v.name}</strong>
            {v.permission === "granted" && <span className="opacity-75"> · {v.busy ? "syncing…" : v.lastSyncAt ? `synced ${ago(v.lastSyncAt)}` : "ready"}</span>}
          </p>
          {v.permission === "granted" ? (
            <>
              {v.lastSummary && (
                <p className="text-xs opacity-75">
                  Last sync: {v.lastSummary.notes} note{v.lastSummary.notes === 1 ? "" : "s"} read, {v.lastSummary.written} file{v.lastSummary.written === 1 ? "" : "s"} written.
                </p>
              )}
              <div className="-ml-2 mt-1 flex flex-wrap gap-x-1">
                <Button size="sm" onClick={() => void v.sync()} disabled={v.busy}>
                  <IconRefresh size={13} /> Sync now
                </Button>
                <Button size="sm" onClick={() => setShowOptions(!showOptions)} aria-expanded={showOptions}>
                  What Ship writes
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="mb-1 text-xs opacity-80">The browser asks again after it restarts. One click and Ship carries on.</p>
              <Button variant="primary" className="-ml-2 font-semibold" onClick={() => void v.reconnect()}>
                Reconnect
              </Button>
            </>
          )}
        </>
      )}

      {v.mode === "imported" && (
        <>
          <p className="truncate">
            <strong className="font-semibold">{v.name}</strong> <span className="opacity-75">· read {v.lastSyncAt ? ago(v.lastSyncAt) : ""}</span>
          </p>
          <p className="text-xs opacity-75">A read-only copy: read it again to pick up changes.</p>
          <Button size="sm" className="-ml-2" onClick={() => folderRef.current?.click()} disabled={v.busy}>
            Read again…
          </Button>
        </>
      )}

      {showOptions && v.mode === "folder" && (
        <div className="mt-2 space-y-1 border-t border-dashed border-current/20 pt-2">
          {(Object.keys(OPTION_TEXT) as (keyof VaultOptions)[]).map((k) => (
            <Toggle key={k} checked={v.options[k]} onChange={(on) => v.setOption(k, on)} label={OPTION_TEXT[k].label} hint={OPTION_TEXT[k].hint} />
          ))}
          <p className="pt-1 text-xs opacity-75">
            Notes with <code>question::answer</code> lines become flashcards. Ship's folder in the vault is Ship's: edits there are written over. Your own notes change only when you
            edit them in Bello Book.
          </p>
        </div>
      )}

      {v.error && <p className="mt-1 text-xs text-[var(--bello-danger)]">{v.error}</p>}
      {v.lastSummary && v.lastSummary.errors.length > 0 && <p className="mt-1 text-xs text-[var(--bello-danger)]">{v.lastSummary.errors[0]}</p>}

      {v.mode !== null && (
        <Button size="sm" variant="danger" className="-ml-2 mt-1 !text-[var(--bello-danger)]" onClick={() => void v.disconnect()}>
          {v.mode === "folder" ? "Close vault" : "Forget it"}
        </Button>
      )}
    </div>
  );
}

