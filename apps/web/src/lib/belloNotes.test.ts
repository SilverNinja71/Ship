import { describe, expect, it } from "vitest";
import type { NoteDocument } from "@ship/shared-types";
import { editableCopy, newBelloNote, noteToMarkdown, readingStats, suggestTitle, uniqueTitle, withMarkdown } from "./belloNotes.js";

describe("Bello notes", () => {
  it("makes a note whose Markdown comes back exactly, properties read out", () => {
    const md = "---\ntags:\n  - bio\n---\n# Cells\n\nMitochondria make ATP.";
    const note = newBelloNote({ id: "abc", title: "Cells", markdown: md, now: 5 });
    expect(note.id).toBe("bello:abc");
    expect(note.source).toBe("bello");
    expect(note.properties).toEqual({ tags: ["bio"] });
    expect(note.pages).toEqual([{ id: "1", text: "# Cells\n\nMitochondria make ATP." }]);
    expect(noteToMarkdown(note)).toBe(md);
    const edited = withMarkdown(note, "Just text", 9);
    expect(edited.properties).toBeUndefined();
    expect(edited.modified).toBe(9);
    expect(edited.created).toBe(5);
  });

  it("picks a free title", () => {
    expect(uniqueTitle("  ", [])).toBe("Untitled");
    expect(uniqueTitle("Cells", ["cells", "Cells 2"])).toBe("Cells 3");
  });

  it("copies a read-only note, keeping where it came from", () => {
    const clip: NoteDocument = { id: "clip:1", source: "clip", title: "ATP", subject: null, created: 1, modified: 1, url: "https://ex.com/atp", pages: [{ id: "1", text: "Energy." }] };
    const copy = editableCopy(clip, { id: "z", now: 7, takenTitles: ["ATP"] });
    expect(copy.title).toBe("ATP 2");
    expect(copy.source).toBe("bello");
    expect(copy.properties).toEqual({ source: "https://ex.com/atp" });
    expect(noteToMarkdown(copy)).toBe("---\nsource: \"https://ex.com/atp\"\n---\nEnergy.");
  });

  it("counts words and reading time, ignoring Markdown and color tags", () => {
    expect(readingStats("")).toEqual({ words: 0, minutes: 0 });
    expect(readingStats('---\ntitle: x\n---\n# Two words\n<span style="color: #fff">three</span> %%hidden%%')).toEqual({ words: 3, minutes: 1 });
    expect(readingStats("word ".repeat(1000)).minutes).toBe(5);
  });

  it("suggests a title from the first line", () => {
    expect(suggestTitle("\n\n## **Krebs** cycle\nmore")).toBe("Krebs cycle");
    expect(suggestTitle("- [ ] buy milk")).toBe("buy milk");
    expect(suggestTitle("   ")).toBeNull();
  });
});
