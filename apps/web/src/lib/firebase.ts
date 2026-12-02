// Firebase App and sign-in for Ship (ship-pwedo-pomo): Google, Microsoft, GitHub,
// Apple (each in the provider's own window) and email with a password.

import { initializeApp } from "firebase/app";
import type { FirebaseError } from "firebase/app";
import {
  EmailAuthProvider,
  GithubAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  getAuth,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type AuthCredential,
  type AuthProvider,
  type OAuthCredential,
  type User,
} from "firebase/auth";
import { saveLocalProfile } from "./accountData.js";
import {
  authErrorCode,
  authErrorMessage,
  methodForProviderId,
  methodLabel,
  profileNameFor,
  reauthPlan,
  signInIsRecent,
  type PopupProviderKey,
  type SignInMethod,
} from "./authMessages.js";

/**
 * `VITE_FIREBASE_EMULATORS=1 npm run dev` points sign-in and cloud sync at
 * Firebase's local emulators (`npx firebase-tools emulators:start`) and a
 * made-up "demo-ship" project instead of the real one, for testing. Real
 * builds never set it.
 */
export const firebaseEmulators = Boolean(import.meta.env.VITE_FIREBASE_EMULATORS);

const firebaseConfig = {
  projectId: firebaseEmulators ? "demo-ship" : "ship-pwedo-pomo",
  appId: "1:52355771001:web:dc70f5f95eb4c5404d42a8",
  storageBucket: "ship-pwedo-pomo.firebasestorage.app",
  apiKey: "AIzaSyCSbkQPLO2gdelJbQU3titvEht6QAZ_-vs",
  authDomain: "ship-pwedo-pomo.firebaseapp.com",
  messagingSenderId: "52355771001",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

if (firebaseEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  // Lets a browser test sign in as anyone without a provider's popup. Only emulator builds have it.
  (window as unknown as { __shipEmulatorSignIn: (email: string) => Promise<unknown> }).__shipEmulatorSignIn = (email) =>
    signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name: email.split("@")[0] })));
}
/** A sign-in that failed, with a plain-word message for the sailor and Firebase's code. */
export class SignInProblem extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "SignInProblem";
  }
}

function providerFor(method: PopupProviderKey): AuthProvider {
  switch (method) {
    case "google": {
      const p = new GoogleAuthProvider();
      p.setCustomParameters({ prompt: "select_account" });
      return p;
    }
    case "microsoft": {
      // "common" lets both school or work accounts and personal Microsoft accounts in.
      const p = new OAuthProvider("microsoft.com");
      p.setCustomParameters({ tenant: "common", prompt: "select_account" });
      return p;
    }
    case "github":
      return new GithubAuthProvider();
    case "apple": {
      const p = new OAuthProvider("apple.com");
      p.addScope("email");
      p.addScope("name");
      return p;
    }
  }
}

function credentialFromError(method: PopupProviderKey, err: unknown): OAuthCredential | null {
  const e = err as FirebaseError;
  if (method === "google") return GoogleAuthProvider.credentialFromError(e);
  if (method === "github") return GithubAuthProvider.credentialFromError(e);
  return OAuthProvider.credentialFromError(e);
}

/**
 * A provider's sign-in that hit "this email already has an account that signs in
 * another way". Kept (in memory, for this page only) until the sailor signs in
 * that other way, then linked so both ways work.
 */
let pendingLink: { credential: AuthCredential; method: PopupProviderKey; email: string } | null = null;

/** The way waiting to be linked once the sailor signs in another way, if any. */
export function pendingLinkMethod(): PopupProviderKey | null {
  return pendingLink?.method ?? null;
}

export function clearPendingLink(): void {
  pendingLink = null;
}

/** What happened after a sign-in: the user, and the way linked to their account just now, if any. */
export interface SignInResult {
  user: User;
  linked: PopupProviderKey | null;
  linkProblem: string | null;
}

async function finishSignIn(user: User): Promise<SignInResult> {
  saveLocalProfile(profileNameFor(user.displayName, user.email), user.email ?? "");
  let linked: PopupProviderKey | null = null;
  let linkProblem: string | null = null;
  const waiting = pendingLink;
  if (waiting) {
    pendingLink = null;
    try {
      await linkWithCredential(user, waiting.credential);
      linked = waiting.method;
    } catch (err) {
      const code = authErrorCode(err);
      // Already linked is fine: both ways work.
      if (code === "auth/provider-already-linked") linked = waiting.method;
      else linkProblem = `Signed in, but Ship couldn't link ${methodLabel(waiting.method)} to this account: ${authErrorMessage(code, waiting.method)}`;
    }
  }
  return { user, linked, linkProblem };
}

/** The ways an email already signs in, when Firebase will say (it won't when email enumeration protection is on). */
async function knownMethodsFor(email: string): Promise<string> {
  try {
    const ids = await fetchSignInMethodsForEmail(auth, email);
    const labels = ids.map(methodForProviderId).filter((m): m is SignInMethod => m !== null).map(methodLabel);
    return labels.length ? labels.join(" or ") : "";
  } catch {
    return "";
  }
}

/**
 * Signs in through a provider's own window. Must be called straight from a click,
 * or the browser blocks the window.
 */
export async function signInWithProvider(method: PopupProviderKey): Promise<SignInResult> {
  try {
    const result = await signInWithPopup(auth, providerFor(method));
    return await finishSignIn(result.user);
  } catch (err) {
    const code = authErrorCode(err);
    if (code === "auth/account-exists-with-different-credential") {
      const credential = credentialFromError(method, err);
      const email = (err as FirebaseError).customData?.email;
      if (credential && typeof email === "string") {
        pendingLink = { credential, method, email };
        const known = await knownMethodsFor(email);
        const how = known ? `with ${known}` : "the way you did before (Google, Microsoft, GitHub, Apple or email and password)";
        throw new SignInProblem(
          `${email} already has a Ship account that signs in another way. Sign in ${how}, and Ship will link ${methodLabel(method)} to it so both work.`,
          code,
        );
      }
    }
    if (err instanceof SignInProblem) throw err;
    throw new SignInProblem(authErrorMessage(code, method), code);
  }
}

/** Kept for older callers: Google's window. */
export function signInWithGoogle(): Promise<SignInResult> {
  return signInWithProvider("google");
}

/** Makes a new email-and-password account, sends a "check your email" link, and signs in. */
export async function signUpWithEmail(email: string, password: string): Promise<SignInResult & { verificationSent: boolean }> {
  let user: User;
  try {
    user = (await createUserWithEmailAndPassword(auth, email.trim(), password)).user;
  } catch (err) {
    const code = authErrorCode(err);
    throw new SignInProblem(authErrorMessage(code, "password"), code);
  }
  let verificationSent = true;
  await sendEmailVerification(user).catch(() => {
    verificationSent = false;
  });
  return { ...(await finishSignIn(user)), verificationSent };
}

export async function logInWithEmail(email: string, password: string): Promise<SignInResult> {
  try {
    const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
    return await finishSignIn(user);
  } catch (err) {
    const code = authErrorCode(err);
    throw new SignInProblem(authErrorMessage(code, "password"), code);
  }
}

/**
 * Sends a password reset link. Firebase answers the same whether or not the email
 * has an account (so nobody can find out who uses Ship), and so does this.
 */
export async function sendPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (err) {
    const code = authErrorCode(err);
    if (code === "auth/user-not-found") return;
    throw new SignInProblem(authErrorMessage(code, "password"), code);
  }
}

/**
 * Before deleting the account: confirms it's really the sailor when the last
 * sign-in isn't recent, with their password (email accounts) or the provider's
 * window they signed in with. Call it straight from the click.
 */
export async function confirmIdentityForDeletion(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || signInIsRecent(user.metadata.lastSignInTime, Date.now())) return;
  const plan = reauthPlan(
    user.providerData.map((p) => p.providerId),
    password.length > 0,
  );
  try {
    if (plan.kind === "password") {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? "", password));
    } else if (plan.kind === "popup") {
      await reauthenticateWithPopup(user, providerFor(plan.method));
    } else if (plan.kind === "need-password") {
      throw new SignInProblem("Type your password first, so Ship knows it's really you.", "auth/missing-password");
    }
  } catch (err) {
    if (err instanceof SignInProblem) throw err;
    const code = authErrorCode(err);
    const method = plan.kind === "popup" ? plan.method : "password";
    throw new SignInProblem(authErrorMessage(code, method), code);
  }
}

/** Whether the signed-in account has a password (so deleting it may ask for it). */
export function accountHasPassword(user: User | null): boolean {
  return Boolean(user?.providerData.some((p) => p.providerId === "password"));
}

/** Sends the "confirm your email" link again to the signed-in email account. */
export async function resendVerification(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await sendEmailVerification(user);
  } catch (err) {
    const code = authErrorCode(err);
    throw new SignInProblem(authErrorMessage(code, "password"), code);
  }
}

/** How the signed-in account signs in, for the Log in window ("Signed in with GitHub"). */
export function signInMethodsOf(user: User | null): SignInMethod[] {
  return (user?.providerData ?? []).map((p) => methodForProviderId(p.providerId)).filter((m): m is SignInMethod => m !== null);
}

export async function signOutUser(): Promise<void> {
  pendingLink = null;
  await signOut(auth);
}

export function subscribeAuthUser(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}
