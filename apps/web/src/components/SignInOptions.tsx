// The Log in window's ways to sign in: four provider buttons (each opens that
// provider's own window, only from a click) and an email-and-password form with
// sign up, log in and "Forgot password?". Every way needs the 13+ tick first.

import { useState, type FormEvent, type ReactNode } from "react";
import { methodLabel, POPUP_PROVIDERS, type PopupProviderKey } from "../lib/authMessages.js";
import {
  SignInProblem,
  logInWithEmail,
  pendingLinkMethod,
  sendPasswordReset,
  signInWithProvider,
  signUpWithEmail,
  type SignInResult,
} from "../lib/firebase.js";
import { cx } from "./ui.js";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5C544B]";

/** Each provider's pastel, so the four buttons read apart without brand colors. */
const PROVIDER_LOOK: Record<PopupProviderKey, { fill: string; hover: string; glyph: ReactNode }> = {
  google: { fill: "bg-[#FFF3A8]", hover: "hover:bg-[#FCEB8B]", glyph: <span className="font-bold">G</span> },
  microsoft: {
    fill: "bg-[#EDE4FA]",
    hover: "hover:bg-[#E2D5F6]",
    glyph: (
      <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
        <rect x="0" y="0" width="5.2" height="5.2" rx="0.8" fill="currentColor" />
        <rect x="6.8" y="0" width="5.2" height="5.2" rx="0.8" fill="currentColor" />
        <rect x="0" y="6.8" width="5.2" height="5.2" rx="0.8" fill="currentColor" />
        <rect x="6.8" y="6.8" width="5.2" height="5.2" rx="0.8" fill="currentColor" />
      </svg>
    ),
  },
  github: {
    fill: "bg-[#E3F4EC]",
    hover: "hover:bg-[#D3EDE0]",
    glyph: (
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M2 4.6 2.3 1.6 4.4 3.1a5 5 0 0 1 3.2 0L9.7 1.6 10 4.6a4.2 4.2 0 0 1-4 6.4 4.2 4.2 0 0 1-4-6.4Z" fill="currentColor" />
      </svg>
    ),
  },
  apple: {
    fill: "bg-[#FBE4EC]",
    hover: "hover:bg-[#F7D5E1]",
    glyph: (
      <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
        <path d="M6 3.4C7 2.6 8.6 2.6 9.6 3.6 8.6 4.4 8.4 6.6 10 7.4 9.4 9.2 8.4 10.8 7.4 10.8 6.8 10.8 6.6 10.4 6 10.4S5.2 10.8 4.6 10.8C3.4 10.8 1.8 8.2 1.8 6 1.8 3.6 4.2 2.6 6 3.4Z" fill="currentColor" />
        <path d="M6.2 2.8C6.2 1.6 7 .8 8 .6 8 1.8 7.2 2.6 6.2 2.8Z" fill="currentColor" />
      </svg>
    ),
  },
};

type EmailMode = "login" | "signup" | "reset";

export function SignInOptions({
  consentChecked,
  onSignedIn,
}: {
  consentChecked: boolean;
  /** Called after any successful sign-in, with what happened and a note for sign-up. */
  onSignedIn: (result: SignInResult, note: string | null) => void;
}) {
  const [busy, setBusy] = useState<PopupProviderKey | "email" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [mode, setMode] = useState<EmailMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [waitingLink, setWaitingLink] = useState<PopupProviderKey | null>(() => pendingLinkMethod());

  const fail = (err: unknown) => {
    setInfo(null);
    setProblem(err instanceof SignInProblem || err instanceof Error ? err.message : "Ship couldn't sign you in just now. Try again in a moment.");
    setWaitingLink(pendingLinkMethod());
  };

  const needConsent = () => {
    if (consentChecked) return false;
    setInfo(null);
    setProblem("Tick the box above first (13 or older, and the Privacy Policy and Terms).");
    return true;
  };

  const withProvider = async (method: PopupProviderKey) => {
    if (needConsent()) return;
    setProblem(null);
    setBusy(method);
    try {
      onSignedIn(await signInWithProvider(method), null);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const submitEmail = async (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    if (mode === "reset") {
      if (!email.trim()) return fail(new Error("Type your email address first."));
      setBusy("email");
      try {
        await sendPasswordReset(email);
        setInfo(`If ${email.trim()} has a Ship account, a link to choose a new password is on its way. Check your inbox (and spam folder).`);
      } catch (err) {
        fail(err);
      } finally {
        setBusy(null);
      }
      return;
    }
    if (needConsent()) return;
    if (!email.trim()) return fail(new Error("Type your email address first."));
    if (!password) return fail(new Error("Type your password first."));
    setBusy("email");
    try {
      if (mode === "signup") {
        const result = await signUpWithEmail(email, password);
        onSignedIn(
          result,
          result.verificationSent
            ? `Welcome aboard! We sent a link to ${result.user.email ?? "your email"} so you can confirm it's yours.`
            : "Welcome aboard! Ship couldn't send the confirm-your-email link just now; try again from the Log in window later.",
        );
      } else {
        onSignedIn(await logInWithEmail(email, password), null);
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const switchMode = (next: EmailMode) => {
    setMode(next);
    setProblem(null);
    setInfo(null);
  };

  const locked = busy !== null || !consentChecked;

  return (
    <div className="space-y-2.5">
      {waitingLink && (
        <p className="rounded-xl border border-[#C9B8E8] bg-[#F4EEFC] px-2.5 py-1.5 text-xs leading-snug text-[#4F3F6B]">
          Sign in the way you did before, and Ship will link {methodLabel(waitingLink)} to your account so both work.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Sign in with">
        {POPUP_PROVIDERS.map((method) => {
          const look = PROVIDER_LOOK[method];
          return (
            <button
              key={method}
              type="button"
              aria-disabled={locked || undefined}
              onClick={() => !busy && void withProvider(method)}
              className={cx(
                "flex items-center justify-center gap-1.5 rounded-full border border-[rgb(0_0_0_/_0.12)] px-3 py-2 text-sm font-semibold text-[#4D453E] transition underline-offset-4",
                FOCUS,
                locked ? "cursor-not-allowed bg-[#F3EDE0] text-[#6B635B]" : cx(look.fill, look.hover, "hover:underline"),
              )}
            >
              <span className="inline-grid size-4 place-items-center" aria-hidden="true">
                {look.glyph}
              </span>
              {busy === method ? "Opening…" : methodLabel(method)}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 text-[11px] text-[#6B635B]" aria-hidden="true">
        <span className="h-px flex-1 bg-[rgb(0_0_0_/_0.12)]" />
        or with your email
        <span className="h-px flex-1 bg-[rgb(0_0_0_/_0.12)]" />
      </div>

      <form onSubmit={(e) => void submitEmail(e)} className="space-y-2" noValidate>
        {mode !== "reset" && (
          <div role="tablist" aria-label="Email account" className="flex gap-1 rounded-full border border-[rgb(0_0_0_/_0.1)] bg-[#FFFDF7] p-0.5 text-xs">
            {(
              [
                ["login", "Log in"],
                ["signup", "Make an account"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                onClick={() => switchMode(id)}
                className={cx("flex-1 rounded-full px-2 py-1 transition", FOCUS, mode === id ? "bg-[#FAF0C8] font-semibold text-[#4D453E]" : "text-[#6B635B] hover:text-[#4D453E]")}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {mode === "reset" && <p className="text-xs leading-snug text-[#5C544B]">Type your email, and Ship will send a link to choose a new password.</p>}

        <label className="block">
          <span className="mb-0.5 block text-[11px] tracking-wider text-[#6B635B]">Email</span>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-lg border border-[rgb(0_0_0_/_0.14)] bg-[#FFFDF7] px-2 py-1 text-sm focus:border-[#5C544B] focus:outline-none"
          />
        </label>
        {mode !== "reset" && (
          <label className="block">
            <span className="mb-0.5 block text-[11px] tracking-wider text-[#6B635B]">{mode === "signup" ? "Choose a password (6 or more characters)" : "Password"}</span>
            <input
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-[rgb(0_0_0_/_0.14)] bg-[#FFFDF7] px-2 py-1 text-sm focus:border-[#5C544B] focus:outline-none"
            />
          </label>
        )}

        <div className="flex items-center justify-between gap-2">
          {mode === "reset" ? (
            <button type="button" onClick={() => switchMode("login")} className={cx("text-xs text-[#6B635B] underline underline-offset-2 hover:text-[#4D453E]", FOCUS)}>
              Back to log in
            </button>
          ) : (
            <button type="button" onClick={() => switchMode("reset")} className={cx("text-xs text-[#6B635B] underline underline-offset-2 hover:text-[#4D453E]", FOCUS)}>
              Forgot password?
            </button>
          )}
          <button
            type="submit"
            aria-disabled={(mode !== "reset" && locked) || busy !== null || undefined}
            className={cx(
              "rounded-full border border-[rgb(0_0_0_/_0.12)] px-4 py-1.5 text-sm font-semibold transition",
              FOCUS,
              (mode !== "reset" && locked) || busy !== null ? "cursor-not-allowed bg-[#F3EDE0] text-[#6B635B]" : "bg-[#FFF3A8] text-[#4D453E] hover:bg-[#FCEB8B]",
            )}
          >
            {busy === "email" ? "One moment…" : mode === "signup" ? "Make my account" : mode === "reset" ? "Send reset link" : "Log in"}
          </button>
        </div>
      </form>

      {problem && (
        <p role="alert" className="rounded-xl border border-[#E8B4AA] bg-[#FDE8E4] px-2.5 py-1.5 text-xs leading-snug text-[#7A3027]">
          {problem}
        </p>
      )}
      {info && (
        <p role="status" className="rounded-xl border border-[#A9D8C4] bg-[#E9F6EF] px-2.5 py-1.5 text-xs leading-snug text-[#2D6252]">
          {info}
        </p>
      )}
    </div>
  );
}
