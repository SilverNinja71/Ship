import { describe, expect, it } from "vitest";
import {
  activeColor,
  activeMarks,
  calloutAt,
  continueMarkup,
  contextAt,
  diffText,
  formatTable,
  indentLines,
  insertLink,
  insertRule,
  insertTable,
  insertWikilink,
  moveCell,
  setCallout,
  setColor,
  setHeading,
  splitRow,
  tableAt,
  tableOp,
  toggleList,
  toggleMark,
  toggleQuote,
} from "./mdEdit.js";
import type { EditState } from "./mdEdit.js";

/** Builds a state from text with [ and ] marking the selection (or | for a cursor). */
function st(marked: string): EditState {
  if (marked.includes("|")) {
    const from = marked.indexOf("|");
    return { text: marked.replace("|", ""), from, to: from };
  }
  const from = marked.indexOf("[");
  const to = marked.indexOf("]") - 1;
  return { text: marked.replace("[", "").replace("]", ""), from, to };
}
/** The reverse, to compare results at a glance. */
function show(s: EditState): string {
  if (s.from === s.to) return s.text.slice(0, s.from) + "|" + s.text.slice(s.from);
  return s.text.slice(0, s.from) + "[" + s.text.slice(s.from, s.to) + "]" + s.text.slice(s.to);
}

describe("inline marks", () => {
  it("wraps and unwraps bold, keeping edge spaces outside", () => {
    expect(show(toggleMark(st("a [cell ]b"), "bold"))).toBe("a **[cell]** b");
    expect(show(toggleMark(st("a **[cell]** b"), "bold"))).toBe("a [cell] b");
    expect(show(toggleMark(st("a [**cell**] b"), "bold"))).toBe("a [cell] b");
  });

  it("tells italic from bold in a run of stars", () => {
    expect(show(toggleMark(st("**[x]**"), "italic"))).toBe("***[x]***");
    expect(show(toggleMark(st("***[x]***"), "italic"))).toBe("**[x]**");
    expect(show(toggleMark(st("***[x]***"), "bold"))).toBe("*[x]*");
  });

  it("puts empty markers at a cursor, and unmarks a run the cursor is in", () => {
    expect(show(toggleMark(st("a | b"), "strike"))).toBe("a ~~|~~ b");
    expect(show(toggleMark(st("see ==impor|tant== now"), "highlight"))).toBe("see impor|tant now");
  });

  it("knows which marks are on", () => {
    const marks = activeMarks(st("x **bo|ld** and"));
    expect(marks.has("bold")).toBe(true);
    expect(marks.has("italic")).toBe(false);
    expect(activeMarks(st("*it|al*")).has("italic")).toBe(true);
  });

  it("makes a code block from several lines", () => {
    expect(toggleMark(st("[a\nb]"), "code").text).toBe("```\na\nb\n```");
    expect(toggleMark({ text: "```\na\nb\n```", from: 4, to: 7 }, "code").text).toBe("a\nb");
  });
});

describe("colors in Obsidian's inline HTML", () => {
  it("colors, recolors and uncolors text", () => {
    const one = setColor(st("say [hello] there"), "color", "#C2557A");
    expect(show(one)).toBe('say <span style="color: #C2557A">[hello]</span> there');
    const two = setColor(one, "color", "#3A82B5");
    expect(two.text).toBe('say <span style="color: #3A82B5">hello</span> there');
    expect(activeColor(two, "color")).toBe("#3A82B5");
    expect(show(setColor(two, "color", null))).toBe("say [hello] there");
  });

  it("highlights with == by default and Highlightr's <mark> for colors, one at a time", () => {
    const plain = setColor(st("[key idea]"), "highlight", "default");
    expect(plain.text).toBe("==key idea==");
    expect(activeColor(plain, "highlight")).toBe("default");
    const pink = setColor(plain, "highlight", "#FFB8EBA6");
    expect(pink.text).toBe('<mark style="background: #FFB8EBA6">key idea</mark>');
    expect(setColor(pink, "highlight", "default").text).toBe("==key idea==");
    expect(setColor(pink, "highlight", null).text).toBe("key idea");
  });

  it("refuses anything that isn't a hex color", () => {
    const s = st("[x]");
    expect(setColor(s, "color", "red")).toEqual(s);
    expect(setColor(s, "color", "#12345")).toEqual(s);
    expect(setColor(s, "color", 'url(x)" onclick="y')).toEqual(s);
  });
});

describe("lines", () => {
  it("sets and clears headings, keeping the cursor on its word", () => {
    expect(show(setHeading(st("Cel|ls"), 2))).toBe("## Cel|ls");
    expect(show(setHeading(st("## Cel|ls"), 1))).toBe("# Cel|ls");
    expect(show(setHeading(st("### Cel|ls"), 0))).toBe("Cel|ls");
  });

  it("toggles lists, numbering and back", () => {
    expect(toggleList(st("[a\nb]"), "bullet").text).toBe("- a\n- b");
    expect(toggleList(st("[- a\n- b]"), "number").text).toBe("1. a\n2. b");
    expect(toggleList(st("[1. a\n2. b]"), "number").text).toBe("a\nb");
    expect(toggleList(st("[a]"), "task").text).toBe("- [ ] a");
    expect(contextAt(st("- [x] do|ne")).list).toBe("task");
  });

  it("indents with a tab and outdents tabs or spaces", () => {
    expect(indentLines(st("[- a\n- b]"), 1).text).toBe("\t- a\n\t- b");
    expect(indentLines(st("[\t- a\n    - b]"), -1).text).toBe("- a\n- b");
  });

  it("quotes and unquotes", () => {
    expect(toggleQuote(st("[a\nb]")).text).toBe("> a\n> b");
    expect(toggleQuote(st("[> a\n> b]")).text).toBe("a\nb");
  });
});

describe("Enter in lists and quotes", () => {
  it("carries the marker on, counting numbers and unticking tasks", () => {
    expect(show(continueMarkup(st("- milk|"))!)).toBe("- milk\n- |");
    expect(show(continueMarkup(st("\t3. eggs|"))!)).toBe("\t3. eggs\n\t4. |");
    expect(show(continueMarkup(st("- [x] done|"))!)).toBe("- [x] done\n- [ ] |");
    expect(show(continueMarkup(st("> [!tip] Hi|"))!)).toBe("> [!tip] Hi\n> |");
  });

  it("ends the list on an empty item, and leaves plain lines to a plain Enter", () => {
    expect(show(continueMarkup(st("- a\n- |"))!)).toBe("- a\n|");
    expect(show(continueMarkup(st("> |"))!)).toBe("|");
    expect(continueMarkup(st("plain|"))).toBeNull();
    expect(continueMarkup(st("-| item"))).toBeNull();
  });
});

describe("callouts", () => {
  it("makes a callout from lines, and changes its type from inside", () => {
    const made = setCallout(st("[Mitochondria make ATP.]"), "tip");
    expect(made.text).toBe("> [!tip]\n> Mitochondria make ATP.");
    expect(calloutAt({ ...made, from: made.text.length, to: made.text.length })?.type).toBe("tip");
    const changed = setCallout({ ...made, from: made.text.length, to: made.text.length }, "warning");
    expect(changed.text).toBe("> [!warning]\n> Mitochondria make ATP.");
    expect(changed.from).toBe(changed.text.length);
  });

  it("starts an empty callout at a blank line", () => {
    expect(show(setCallout(st("|"), "note"))).toBe("> [!note] |\n> ");
  });
});

describe("insertions", () => {
  it("links: the address is selected to type over, and a selected address becomes the link", () => {
    expect(show(insertLink(st("[ATP]")))).toBe("[ATP]([https://])");
    expect(show(insertLink(st("[https://a.b/c]")))).toBe("[|](https://a.b/c)");
    expect(show(insertWikilink(st("see [Cells]")))).toBe("see [[[Cells]]]");
  });

  it("puts a rule and a table on lines of their own", () => {
    expect(insertRule(st("a|")).text).toBe("a\n\n---\n");
    const t = insertTable(st("Intro|"), 1, 2);
    expect(t.text).toBe("Intro\n\n| Column 1 | Column 2 |\n| -------- | -------- |\n|          |          |\n");
    expect(t.text.slice(t.from, t.to)).toBe("Column 1");
  });
});

describe("tables", () => {
  const table = "Before\n\n| Name | Score |\n| :--- | ---: |\n| Bo | 10 |\n| Al | 2 |\n\nAfter";
  const at = (text: string, needle: string): EditState => {
    const p = text.indexOf(needle) + 1;
    return { text, from: p, to: p };
  };

  it("splits rows, keeping escaped pipes and pipes in code together", () => {
    expect(splitRow("| a | b \\| c | `x|y` |")).toEqual(["a", "b \\| c", "`x|y`"]);
  });

  it("finds the table, row and column around the cursor", () => {
    const t = tableAt(at(table, "Al"))!;
    expect(t.header).toEqual(["Name", "Score"]);
    expect(t.aligns).toEqual(["left", "right"]);
    expect(t.rows).toEqual([["Bo", "10"], ["Al", "2"]]);
    expect([t.row, t.col]).toEqual([1, 0]);
    expect(tableAt(at(table, "Name"))!.row).toBe(-1);
    expect(tableAt(at(table, "Before"))).toBeNull();
    expect(tableAt(st("a | b|"))).toBeNull();
  });

  it("formats with padding and alignment marks", () => {
    expect(formatTable({ header: ["a", "bb"], aligns: ["center", null], rows: [["1", "2"]] })).toBe("|  a  | bb  |\n| :-: | --- |\n|  1  | 2   |");
  });

  it("adds and deletes rows and columns, landing in the right cell", () => {
    const below = tableOp(at(table, "Bo"), { op: "addRow", where: "below" });
    expect(tableAt(below)!.rows).toEqual([["Bo", "10"], ["", ""], ["Al", "2"]]);
    expect(tableAt(below)!.row).toBe(1);
    const left = tableOp(at(table, "10"), { op: "addCol", where: "left" });
    expect(tableAt(left)!.header).toEqual(["Name", "Column 3", "Score"]);
    expect(tableAt(left)!.col).toBe(1);
    const gone = tableOp(at(table, "Bo"), { op: "deleteRow" });
    expect(tableAt(gone)!.rows).toEqual([["Al", "2"]]);
    const noCol = tableOp(at(table, "Score"), { op: "deleteCol" });
    expect(tableAt(noCol)!.header).toEqual(["Name"]);
    expect(noCol.text.endsWith("\n\nAfter")).toBe(true);
    expect(noCol.text.startsWith("Before\n\n")).toBe(true);
  });

  it("aligns and sorts a column, empty cells last and numbers in order", () => {
    const text = "| T |\n| --- |\n| Lecture 10 |\n|  |\n| Lecture 2 |\n| apple |";
    expect(tableAt(tableOp(at(text, "apple"), { op: "sort", dir: "asc" }))!.rows.map((r) => r[0])).toEqual(["apple", "Lecture 2", "Lecture 10", ""]);
    expect(tableAt(tableOp(at(text, "apple"), { op: "sort", dir: "desc" }))!.rows.map((r) => r[0])).toEqual(["Lecture 10", "Lecture 2", "apple", ""]);
    expect(tableAt(tableOp(at(table, "Name"), { op: "align", align: "center" }))!.aligns).toEqual(["center", "right"]);
  });

  it("moves between cells with Tab, adding a row past the end", () => {
    const end = moveCell(at(table, " 2 |"), 1)!;
    expect(tableAt(end)!.rows.length).toBe(3);
    expect([tableAt(end)!.row, tableAt(end)!.col]).toEqual([2, 0]);
    expect(moveCell(st("no table|"), 1)).toBeNull();
    // The next cell's text is selected, so typing replaces it.
    const next = moveCell(at(table, "Name"), 1)!;
    expect(next.text.slice(next.from, next.to)).toBe("Score");
  });

  it("tells the toolbar it's in a table", () => {
    expect(contextAt(at(table, "Bo")).table).not.toBeNull();
  });
});

describe("diffText", () => {
  it("finds the one changed stretch", () => {
    expect(diffText("hello world", "hello brave world")).toEqual({ from: 6, to: 6, insert: "brave " });
    expect(diffText("abc", "abc")).toEqual({ from: 3, to: 3, insert: "" });
    expect(diffText("aXc", "aYYc")).toEqual({ from: 1, to: 2, insert: "YY" });
  });
});
