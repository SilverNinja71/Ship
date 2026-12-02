// Plain-word wording for sign-in: which ways Ship offers, what each Firebase
// error means, and the name to show. No Firebase imports, so it's easy to test.

/** The ways to sign in that open a provider's own window. */
export type PopupProviderKey = "google" | "microsoft" | "github" | "apple";
/** Every way to sign in, including email and password. */
export type SignInMethod = PopupProviderKey | "password";

export const POPUP_PROVIDERS: readonly PopupProviderKey[] = ["google", "microsoft", "github", "apple"];

/** Firebase's provider ids (as in `user.providerData[].providerId`). */
export const PROVIDER_IDS: Record<SignInMethod, string> = {
  google: "google.com",
  microsoft: "microsoft.com",
  github: "github.com",
  apple: "apple.com",
  password: "password",
};

const LABELS: Record<SignInMethod, string> = {
  google: "Google",
  microsoft: "Microsoft",
  github: "GitHub",
  apple: "Apple",
  password: "email and password",
};

/** "Google", "Microsoft", … or "email and password". */
export function methodLabel(method: SignInMethod): string {
  return LABELS[method];
}

/** The sign-in method for a Firebase provider id, or null for one Ship doesn't offer. */
export function methodForProviderId(providerId: string): SignInMethod | null {
  const hit = (Object.keys(PROVIDER_IDS) as SignInMethod[]).find((m) => PROVIDER_IDS[m] === providerId);
  return hit ?? null;
}

/** Firebase's error code (`auth/...`) from anything thrown, or "" when there is none. */
export function authErrorCode(err: unknown): string {
  if (err && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string") {
    return (err as { code: string }).code;
  }
  return "";
}

/**
 * One friendly sentence for a sign-in error. `method` is the way the sailor
 * just tried, used to name it when that way isn't switched on yet.
 */
export function authErrorMessage(code: string, method?: SignInMethod): string {
  const way = method ? methodLabel(method) : "this way";
  switch (code) {
    case "auth/operation-not-allowed":
    case "auth/admin-restricted-operation":
      return method === "password"
        ? "Signing in with an email and password isn't switched on yet. Try another way for now."
        : `Signing in with ${way} isn't switched on yet. Try another way for now.`;
    case "auth/invalid-email":
      return "That doesn't look like an email address. Check it for typos.";
    case "auth/missing-email":
      return "Type your email address first.";
    case "auth/missing-password":
      return "Type your password first.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
      return method === "password" || method === undefined
        ? "That email and password don't match. Check both, or tap \"Forgot password?\"."
        : `${way} couldn't confirm who you are. Try again.`;
    case "auth/email-already-in-use":
      return "That email already has a Ship account. Log in instead, or tap \"Forgot password?\".";
    case "auth/weak-password":
      return "Pick a password with at least 6 characters (longer is safer).";
    case "auth/account-exists-with-different-credential":
      return "This email already has a Ship account that signs in another way. Sign in that way, and Ship will link the two so both work.";
    case "auth/credential-already-in-use":
      return "That account is already linked to a different Ship account.";
    case "auth/provider-already-linked":
      return `${way} is already linked to this account.`;
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
    case "auth/user-cancelled":
      return "The sign-in window closed before you finished. Try again whenever you're ready.";
    case "auth/popup-blocked":
      return "Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.";
    case "auth/unauthorized-domain":
      return "Sign-in isn't set up for this web address yet. Try the other Ship address, or ask the person who runs Ship.";
    case "auth/too-many-requests":
      return "Too many tries in a row. Wait a few minutes, then try again.";
    case "auth/network-request-failed":
      return "Ship couldn't reach the sign-in service. Check your internet connection and try again.";
    case "auth/user-disabled":
      return "This account has been switched off.";
    case "auth/requires-recent-login":
      return "For safety, sign in again first, then try once more.";
    case "auth/expired-action-code":
    case "auth/invalid-action-code":
      return "That link has expired or was already used. Ask for a new one.";
    default:
      return code ? `Ship couldn't sign you in just now (${code}). Try again in a moment.` : "Ship couldn't sign you in just now. Try again in a moment.";
  }
}

/**
 * The name Ship shows the sailor (only ever to themselves): their account's
 * display name, or the part of their email before the @.
 */
export function profileNameFor(displayName: string | null | undefined, email: string | null | undefined): string {
  const name = displayName?.trim();
  if (name) return name;
  const at = email?.indexOf("@") ?? -1;
  if (email && at > 0) return email.slice(0, at);
  return "";
}

/** The top bar's short name: the profile name's first word, or "Signed in". */
export function shortProfileName(displayName: string | null | undefined, email: string | null | undefined): string {
  return profileNameFor(displayName, email).split(/\s+/)[0] || "Signed in";
}

/**
 * How to confirm it's really you before deleting the account: with the typed
 * password when the account has one and a password was typed, otherwise with
 * the first popup provider linked to it, otherwise by asking for the password.
 */
export function reauthPlan(
  providerIds: readonly string[],
  passwordTyped: boolean,
): { kind: "password" } | { kind: "popup"; method: PopupProviderKey } | { kind: "need-password" } | { kind: "none" } {
  const methods = providerIds.map(methodForProviderId).filter((m): m is SignInMethod => m !== null);
  const hasPassword = methods.includes("password");
  if (hasPassword && passwordTyped) return { kind: "password" };
  const popup = methods.find((m): m is PopupProviderKey => m !== "password");
  if (popup) return { kind: "popup", method: popup };
  if (hasPassword) return { kind: "need-password" };
  return { kind: "none" };
}

/** Firebase treats a sign-in as "recent" for about 5 minutes; this leaves a margin. */
export const RECENT_SIGN_IN_MS = 4 * 60 * 1000;

/** Whether a sign-in at `lastSignInTime` (Firebase's date string) is fresh enough to delete the account without asking again. */
export function signInIsRecent(lastSignInTime: string | undefined, now: number): boolean {
  if (!lastSignInTime) return false;
  const at = Date.parse(lastSignInTime);
  return Number.isFinite(at) && now - at < RECENT_SIGN_IN_MS;
}
