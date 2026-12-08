// The helper frame beside a note: ask Gemini (with the sailor's own key) about
// the note, or tap an action for the selection or the whole note. Answers show
// as a preview first, with Insert, Replace and Copy; nothing changes a note by itself.

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { askNoteHelper } from "@ship/integrations";
import type { NoteHelperAction, NoteHelperTurn } from "@ship/integrations";
import type { DraftCard } from "@ship/active-recall-engine";
import { renderMarkdown } from "../../lib/markdown.js";
import { browserFetch } from "../../lib/network.js";
import { makeStudySet } from "../../lib/studySets.js";
import { useRecall } from "../../stores/recallStore.js";
import { useSettings } from "../../stores/settingsStore.js";
import { useUi } from "../../stores/uiStore.js";
import { PastelMinionBadge } from "../PastelMinionBadge.js";
import { Button, cx } from "../ui.js";

export interface HelperTarget {
  title: string;
  /** The whole note's Markdown, read when an action starts. */
  getText(): string;
  /** The selected text right now ("" for none). */
  getSelection(): string;
  /** Whether answers can go into the note (an editable note). */
  canInsert: boolean;
  /** Whether Replace has a selection to replace (only in Edit mode). */
  canReplace(): boolean;
  insert(markdown: string): void;
  replace(markdown: string): void;
}

const ACTIONS: { id: Exclude<NoteHelperAction, "chat"> | "cards"; label: string; hint: string }[] = [
  { id: "summarize", label: "Summarize", hint: "The key points as a short list" },
  { id: "simpler", label: "Explain simpler", hint: "In plain words" },
  { id: "grammar", label: "Fix spelling", hint: "Spelling, grammar and punctuation" },
  { id: "continue", label: "Keep writing", hint: "A little more, in your style" },
  { id: "cards", label: "Make flashcards", hint: "Question-and-answer cards" },
  { id: "quiz", label: "Quiz me", hint: "One exam-style question" },
];

interface Answer {
  id: number;
  label: string;
  question?: string;
  markdown?: string;
  cards?: (DraftCard & { keep: boolean })[];
  cardsNote?: string | null;
  error?: string;
  busy?: boolean;
  fromSelection: boolean;
}

export function BelloHelper({ target, onClose }: { target: HelperTarget; onClose: () => void }) {
  const hasKey = useSettings((s) => s.geminiApiKey.trim().length > 0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [question, setQuestion] = useState("");
  const nextId = useRef(1);
  const listRef = useRef<HTMLDivElement>(null);

  const patch = (id: number, p: Partial<Answer>) => setAnswers((all) => all.map((a) => (a.id === id ? { ...a, ...p } : a)));

  const history = (): NoteHelperTurn[] =>
    answers.flatMap((a) => (a.question && a.markdown ? [{ role: "user" as const, text: a.question }, { role: "helper" as const, text: a.markdown }] : []));

  const ask = async (action: NoteHelperAction | "cards", label: string, q?: string) => {
    const selection = target.getSelection();
    const note = target.getText();
    const id = nextId.current++;
    setAnswers((all) => [...all, { id, label, question: q, busy: true, fromSelection: Boolean(selection.trim()) }]);
    requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight }));
    const { geminiApiKey, geminiModel } = useSettings.getState();
    try {
      if (action === "cards") {
        const set = await makeStudySet(selection.trim() || note, { geminiApiKey, geminiModel }, 10);
        patch(id, { busy: false, cards: set.cards.map((c) => ({ ...c, keep: true })), cardsNote: set.notice ?? (set.madeBy === "device" ? "Made on this device." : null) });
      } else {
        const markdown = await askNoteHelper(browserFetch, { apiKey: geminiApiKey.trim(), model: geminiModel }, { action, title: target.title, note, selection, question: q, history: action === "chat" ? history() : [] });
        patch(id, { busy: false, markdown });
      }
    } catch (e) {
      patch(id, { busy: false, error: e instanceof Error ? e.message : String(e) });
    }
    requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }));
  };

  return (
    <aside aria-label="Pwedo's helper" className="flex h-full min-h-0 flex-col rounded-3xl border border-[var(--border-subtle)] bg-[var(--bello-helper-bg)]">
      <header className="flex items-center gap-2 border-b border-dashed border-[var(--border-subtle)] px-3 py-2">
        <PastelMinionBadge costume="pwedo" size={34} />
        <div className="min-w-0 flex-1">
          <p className="font-display text-base leading-tight">Ask Pwedo</p>
          <p className="truncate text-xs text-[var(--muted-ink)]">Gemini helps with this note</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close the helper" className="grid size-8 place-items-center rounded-full text-[var(--muted-ink)] hover:bg-[var(--bello-btn-hover)] focus-visible:outline-2 focus-visible:outline-[var(--page-ink)]">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M3 3l8 8M11 3l-8 8" />
          </svg>
        </button>
      </header>

      {!hasKey ? (
        <div className="space-y-3 p-4 text-sm leading-relaxed">
          <p className="font-display text-base">Pwedo needs a Gemini key to think with.</p>
          <p className="text-[var(--muted-ink)]">
            Gemini is Google's AI. With your own free key from Google AI Studio, Pwedo can summarize a note, explain it more simply, fix spelling, keep writing, make flashcards
            and quiz you. Add it in Settings, in the "Captain's Log grading" card.
          </p>
          <p className="text-xs text-[var(--muted-ink)]">Google's API terms say it's for people 18 and older, so ask a parent or teacher to set it up if you're younger.</p>
          <Button variant="primary" className="-ml-2 font-semibold" onClick={() => useUi.getState().openPanel("settings")}>
            Open Settings
          </Button>
          <p className="rounded-2xl bg-[var(--surface-2)] p-3 text-xs text-[var(--muted-ink)]">
            Without a key, Bello Book still does everything else, and Flashcards can make simpler cards from your notes on this device.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {ACTIONS.map((a) => (
              <button
                key={a.id}
                type="button"
                title={a.hint}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void ask(a.id, a.label)}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1 text-[13px] transition-[background-color] hover:bg-[var(--bello-btn-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]"
              >
                {a.label}
              </button>
            ))}
          </div>
          <p className="px-3 pt-1.5 text-[11px] text-[var(--muted-ink)]">Works on what you've selected, or the whole note.</p>

          <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-live="polite">
            {answers.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-3 text-sm text-[var(--muted-ink)]">
                Ask anything about this note, like "What's the difference between mitosis and meiosis?", or tap an action above. You'll see the answer before anything goes into your note.
              </div>
            )}
            {answers.map((a) => (
              <AnswerCard key={a.id} answer={a} target={target} onCards={(cards) => patch(a.id, { cards })} />
            ))}
          </div>

          <form
            className="border-t border-dashed border-[var(--border-subtle)] p-3"
            onSubmit={(e) => {
              e.preventDefault();
              const q = question.trim();
              if (!q) return;
              setQuestion("");
              void ask("chat", "Answer", q);
            }}
          >
            <label htmlFor="bello-ask" className="sr-only">
              Ask Pwedo about this note
            </label>
            <div className="flex items-end gap-2">
              <textarea
                id="bello-ask"
                rows={2}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="Ask about this note…"
                className="min-h-[2.75rem] flex-1 resize-none rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 py-2 text-sm text-[var(--page-ink)] outline-none focus-visible:border-[var(--page-ink)]"
              />
              <button type="submit" className="rounded-full bg-[var(--bello-btn-on)] px-3 py-2 text-sm font-semibold text-[var(--bello-btn-on-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]">
                Ask
              </button>
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-[var(--muted-ink)]">
              Your note goes to Google to answer. On Gemini's free plan Google may use it to improve its products and people may read it, so leave out anything private. Check
              what Gemini writes: it can be wrong.
            </p>
          </form>
        </>
      )}
    </aside>
  );
}

function AnswerCard({ answer: a, target, onCards }: { answer: Answer; target: HelperTarget; onCards: (cards: Answer["cards"]) => void }) {
  const toast = useUi((s) => s.toast);
  const html = a.markdown ? renderMarkdown(a.markdown).html : "";
  return (
    <div className="space-y-2">
      {a.question && <p className="ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-md bg-[var(--bello-btn-on)] px-3 py-1.5 text-sm text-[var(--bello-btn-on-ink)]">{a.question}</p>}
      <div className="rounded-2xl rounded-bl-md border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3">
        <p className="mb-1 text-[11px] font-semibold tracking-wide text-[var(--muted-ink)]">
          {a.label}
          {a.fromSelection ? " · your selection" : ""}
        </p>
        {a.busy && (
          <p className="flex items-center gap-2 text-sm text-[var(--muted-ink)]">
            <span className="bello-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            Pwedo is thinking…
          </p>
        )}
        {a.error && <p className="text-sm text-[var(--bello-danger)]">Pwedo couldn't answer: {a.error}</p>}
        {a.markdown && (
          <>
            {/* renderMarkdown escapes HTML other than safe color tags. */}
            <div className="md-note bello-answer text-[15px]" dangerouslySetInnerHTML={{ __html: html }} />
            <div className="-ml-1.5 mt-2 flex flex-wrap gap-x-1">
              <Mini disabled={!target.canInsert} title={target.canInsert ? "Add it after the cursor" : "Make an editable copy to add things"} onClick={() => target.insert(a.markdown!)}>
                Insert
              </Mini>
              <Mini disabled={!target.canInsert || !target.canReplace()} title="Swap it in for your selection (in Edit mode)" onClick={() => target.replace(a.markdown!)}>
                Replace
              </Mini>
              <Mini
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(a.markdown!)
                    .then(() => toast("Copied."))
                    .catch(() => toast("The browser wouldn't copy it.", "warning"))
                }
              >
                Copy
              </Mini>
            </div>
          </>
        )}
        {a.cards && <CardDrafts title={target.title} cards={a.cards} note={a.cardsNote ?? null} onChange={onCards} />}
      </div>
    </div>
  );
}

function CardDrafts({ title, cards, note, onChange }: { title: string; cards: NonNullable<Answer["cards"]>; note: string | null; onChange: (c: Answer["cards"]) => void }) {
  const [added, setAdded] = useState(false);
  const toast = useUi((s) => s.toast);
  const kept = cards.filter((c) => c.keep).length;
  if (!cards.length) return <p className="text-sm text-[var(--muted-ink)]">There wasn't enough here to make cards from. Try a longer note or selection.</p>;
  return (
    <div className="space-y-2">
      {note && <p className="text-xs text-[var(--muted-ink)]">{note}</p>}
      <ul className="space-y-1.5">
        {cards.map((c, i) => (
          <li key={i} className="flex items-start gap-2 rounded-xl bg-[var(--surface-2)] px-2 py-1.5 text-sm">
            <input
              type="checkbox"
              aria-label={`Keep card: ${c.front}`}
              checked={c.keep}
              disabled={added}
              onChange={(e) => onChange(cards.map((d, j) => (j === i ? { ...d, keep: e.target.checked } : d)))}
              className="mt-1 accent-[#8d79b5]"
            />
            <span className="min-w-0 break-words">
              {c.front}
              <span className="block text-[var(--muted-ink)]">{c.back}</span>
            </span>
          </li>
        ))}
      </ul>
      <Mini
        disabled={added || kept === 0}
        onClick={() => {
          const { addDeck, addCard } = useRecall.getState();
          const deck = addDeck(title || "Bello Book cards");
          let n = 0;
          for (const c of cards) if (c.keep && addCard(deck.id, c.front, c.back)) n++;
          setAdded(true);
          toast(`Added ${n} card${n === 1 ? "" : "s"} to "${deck.name}" in Flashcards.`, "reward");
        }}
      >
        {added ? "Added to Flashcards" : `Add ${kept} card${kept === 1 ? "" : "s"} to Flashcards`}
      </Mini>
    </div>
  );
}

function Mini({ children, onClick, disabled, title }: { children: ReactNode; onClick: () => void; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cx(
        "rounded-full px-2 py-0.5 text-sm font-semibold underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--page-ink)]",
        disabled ? "cursor-not-allowed text-[var(--muted-ink)] opacity-70" : "text-[var(--bello-link)] hover:underline",
      )}
    >
      {children}
    </button>
  );
}
