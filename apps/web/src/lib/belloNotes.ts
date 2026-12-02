// Bello Book's own notes ("Bello notes"): Markdown the sailor writes in Ship.
// They're ordinary NoteDocuments with source "bello", saved in IndexedDB and
// synced to the cloud like uploads, but editable. Each keeps its whole text in
// one page, so what the editor shows is exactly what's saved.

import type { NoteDocument } from "@ship/shared-types";
import { parseFrontmatter, writeFrontmatter } from "@ship/integrations";

export const BELLO_PREFIX = "bello:";

export const isBelloNote = (note: Pick<NoteDocument, "id" | "source">) => note.source === "bello";

/** A note's Markdown: its properties block, if it has one, then its text. */
export const noteToMarkdown = (note: Pick<NoteDocument, "pages" | "properties">) =>
  (note.properties && Object.keys(note.properties).length ? writeFrontmatter(note.properties) : "") + note.pages.map((p) => p.text).join("\n\n");

/** "Untitled", or "Untitled 2" when that's taken (case doesn't count, as on most computers). */
export function uniqueTitle(base: string, taken: Iterable<string>): string {
  const clean = base.replace(/\s+/g, " ").trim() || "Untitled";
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  if (!used.has(clean.toLowerCase())) return clean;
  for (let n = 2; ; n++) if (!used.has(`${clean} ${n}`.toLowerCase())) return `${clean} ${n}`;
}

/** A new Bello note. */
export function newBelloNote(opts: { id: string; title: string; markdown?: string; now: number; subject?: string | null }): NoteDocument {
  return withMarkdown({ id: opts.id.startsWith(BELLO_PREFIX) ? opts.id : BELLO_PREFIX + opts.id, source: "bello", title: opts.title, subject: opts.subject ?? null, created: opts.now, modified: opts.now, pages: [{ id: "1", text: "" }] }, opts.markdown ?? "", opts.now);
}

/** The note with new Markdown: the properties block is read out, the rest is its one page. */
export function withMarkdown(note: NoteDocument, markdown: string, now: number): NoteDocument {
  const { properties, body } = parseFrontmatter(markdown);
  const props = Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, v])) as Record<string, string | string[]>;
  const next: NoteDocument = { ...note, modified: now, pages: [{ id: "1", text: body }] };
  if (Object.keys(props).length) next.properties = props;
  else delete next.properties;
  return next;
}

/** An editable Bello copy of a note Ship can't change (an upload, a clip, a Bottle Bay source, a read-only vault note). */
export function editableCopy(note: NoteDocument, opts: { id: string; now: number; takenTitles: Iterable<string> }): NoteDocument {
  const properties = { ...(note.properties ?? {}) };
  // Where it came from stays with it, the way Obsidian's Web Clipper records a source.
  if (note.url && !properties.source) properties.source = note.url;
  const markdown = (Object.keys(properties).length ? writeFrontmatter(properties) : "") + note.pages.map((p) => p.text).join("\n\n");
  return newBelloNote({ id: opts.id, title: uniqueTitle(note.title, opts.takenTitles), markdown, now: opts.now, subject: note.subject });
}

/** Words and minutes to read, at a calm 200 words a minute (at least 1 minute once there's anything to read). */
export function readingStats(markdown: string): { words: number; minutes: number } {
  const { body } = parseFrontmatter(markdown);
  const text = body
    .replace(/%%[\s\S]*?%%/g, " ")
    .replace(/<\/?(?:span|mark)[^>]*>/g, " ")
    .replace(/[#>*_=~`|[\]()-]+/g, " ");
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? []).length;
  return { words, minutes: words ? Math.max(1, Math.round(words / 200)) : 0 };
}

/** The first heading or line, as a title for a note that hasn't been named yet. */
export function suggestTitle(markdown: string): string | null {
  const { body } = parseFrontmatter(markdown);
  for (const line of body.split("\n")) {
    const t = line
      .replace(/^#{1,6}\s+|^>\s*(\[![\w-]+\]\s*)?|^[-*+]\s+(\[.\]\s+)?|^\d+[.)]\s+/g, "")
      .replace(/[*_=~`]/g, "")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (t) return t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t;
  }
  return null;
}
