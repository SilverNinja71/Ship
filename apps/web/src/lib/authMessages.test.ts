import { describe, expect, it } from "vitest";
import {
  authErrorCode,
  authErrorMessage,
  methodForProviderId,
  profileNameFor,
  reauthPlan,
  shortProfileName,
  signInIsRecent,
} from "./authMessages.js";

describe("authErrorMessage", () => {
  it("says a provider isn't switched on yet, naming it", () => {
    expect(authErrorMessage("auth/operation-not-allowed", "microsoft")).toBe("Signing in with Microsoft isn't switched on yet. Try another way for now.");
    expect(authErrorMessage("auth/operation-not-allowed", "password")).toMatch(/email and password isn't switched on yet/);
  });

  it("gives one message for a wrong email or password, so nobody can tell which accounts exist", () => {
    const wrong = authErrorMessage("auth/wrong-password", "password");
    expect(authErrorMessage("auth/user-not-found", "password")).toBe(wrong);
    expect(authErrorMessage("auth/invalid-credential", "password")).toBe(wrong);
    expect(wrong).toMatch(/Forgot password/);
  });

  it("explains a taken email, a weak password and a closed window in plain words", () => {
    expect(authErrorMessage("auth/email-already-in-use", "password")).toMatch(/already has a Ship account/);
    expect(authErrorMessage("auth/weak-password", "password")).toMatch(/at least 6 characters/);
    expect(authErrorMessage("auth/popup-closed-by-user", "google")).toMatch(/window closed/);
    expect(authErrorMessage("auth/account-exists-with-different-credential", "github")).toMatch(/link the two/);
  });

  it("falls back to a gentle message that still names the code", () => {
    expect(authErrorMessage("auth/something-new")).toMatch(/auth\/something-new/);
    expect(authErrorMessage("")).toBe("Ship couldn't sign you in just now. Try again in a moment.");
  });
});

describe("authErrorCode", () => {
  it("reads Firebase's code and ignores anything else", () => {
    expect(authErrorCode({ code: "auth/popup-blocked" })).toBe("auth/popup-blocked");
    expect(authErrorCode(new Error("x"))).toBe("");
    expect(authErrorCode(null)).toBe("");
  });
});

describe("profile names", () => {
  it("uses the display name, or the part of the email before @", () => {
    expect(profileNameFor("  Ada Lovelace ", "ada@example.com")).toBe("Ada Lovelace");
    expect(profileNameFor(null, "sky.sailor@example.com")).toBe("sky.sailor");
    expect(profileNameFor("", "@weird")).toBe("");
    expect(profileNameFor(undefined, null)).toBe("");
  });

  it("shortens to a first word for the top bar", () => {
    expect(shortProfileName("Ada Lovelace", null)).toBe("Ada");
    expect(shortProfileName(null, "mochi@example.com")).toBe("mochi");
    expect(shortProfileName(null, null)).toBe("Signed in");
  });
});

describe("reauthPlan", () => {
  it("uses the typed password for an email account, or asks for it", () => {
    expect(reauthPlan(["password"], true)).toEqual({ kind: "password" });
    expect(reauthPlan(["password"], false)).toEqual({ kind: "need-password" });
  });

  it("uses the linked provider's window otherwise", () => {
    expect(reauthPlan(["github.com"], false)).toEqual({ kind: "popup", method: "github" });
    expect(reauthPlan(["password", "microsoft.com"], false)).toEqual({ kind: "popup", method: "microsoft" });
    expect(reauthPlan(["password", "microsoft.com"], true)).toEqual({ kind: "password" });
    expect(reauthPlan(["phone"], false)).toEqual({ kind: "none" });
  });

  it("maps provider ids to methods", () => {
    expect(methodForProviderId("apple.com")).toBe("apple");
    expect(methodForProviderId("twitter.com")).toBeNull();
  });
});

describe("signInIsRecent", () => {
  it("counts a sign-in under 4 minutes old as recent", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    expect(signInIsRecent("Wed, 02 Dec 2026 11:57:00 GMT", now)).toBe(true);
    expect(signInIsRecent("Wed, 02 Dec 2026 11:50:00 GMT", now)).toBe(false);
    expect(signInIsRecent(undefined, now)).toBe(false);
  });
});
