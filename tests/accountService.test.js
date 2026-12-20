import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { vi } from "vitest";

vi.mock("../src/utils/supabaseClient.js", async (importOriginal) => {
  const { createFakeSupabase } = await import("./helpers/fakeSupabase.js");
  const fake = createFakeSupabase();
  fake.auth.unlinkIdentity = vi.fn(async () => ({ error: null }));
  return { ...await importOriginal(), supabase: { ...fake, functions: { invoke: vi.fn() } } };
});

const clearWidgetSnapshot = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../src/platform/widget.js", () => ({ clearWidgetSnapshot }));

import { supabase } from "../src/utils/supabaseClient.js";
import {
  deleteCurrentAccount,
  reauthenticateWithPassword,
  requestEmailChange,
  requestPasswordReset,
  unlinkSignInMethod,
} from "../src/services/accountService.js";

const signedIn = () => {
  supabase.auth.getSession.mockResolvedValue({ data: { session: { user: { id: "u1", email: "ada@example.com" } } }, error: null });
};
const signInOk = () => supabase.auth.signInWithPassword.mockResolvedValue({
  data: { user: { id: "u1", email: "ada@example.com", email_confirmed_at: "2026-01-01" }, session: {} }, error: null,
});

describe("accountService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabase.reset();
    supabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    signInOk();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("refuses sensitive operations without a signed-in user", async () => {
    await expect(reauthenticateWithPassword("pw")).rejects.toMatchObject({ code: "auth/no-current-user" });
    await expect(requestPasswordReset()).rejects.toMatchObject({ code: "auth/no-current-user" });
  });

  it("re-authenticates with the current email and the supplied password", async () => {
    signedIn();
    await reauthenticateWithPassword("pw");
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: "ada@example.com", password: "pw" });
  });

  it("maps a wrong password to auth/invalid-credential", async () => {
    signedIn();
    supabase.auth.signInWithPassword.mockResolvedValue({ data: {}, error: { code: "invalid_credentials", status: 400, message: "Invalid login credentials" } });
    await expect(reauthenticateWithPassword("bad")).rejects.toMatchObject({ code: "auth/invalid-credential" });
  });

  it("re-authenticates before changing the email and normalizes the new address", async () => {
    signedIn();
    await requestEmailChange("  New@Example.COM ", "pw");
    expect(supabase.auth.updateUser).toHaveBeenCalledWith(
      { email: "new@example.com" },
      { emailRedirectTo: expect.stringMatching(/\/profile$/) }
    );
    expect(supabase.auth.signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(supabase.auth.updateUser.mock.invocationCallOrder[0]);
  });

  it("does not change the email when re-authentication fails", async () => {
    signedIn();
    supabase.auth.signInWithPassword.mockResolvedValue({ data: {}, error: { code: "invalid_credentials", message: "bad" } });
    await expect(requestEmailChange("new@example.com", "bad")).rejects.toBeDefined();
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();
  });

  it("sends a password reset that comes back to the reset page", async () => {
    signedIn();
    await requestPasswordReset();
    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith("ada@example.com", { redirectTo: expect.stringMatching(/\/reset-password$/) });
  });

  it("only unlinks Google if a different sign-in method remains on the expected account", async () => {
    const google = { id: "g1", provider: "google" };
    const respond = (identities) => supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: "u1", identities } }, error: null,
    });
    respond([google]);
    await expect(unlinkSignInMethod("u1", "google")).rejects.toThrow("Another sign-in method");
    respond([google, { id: "e1", provider: "email" }]);
    await expect(unlinkSignInMethod("u2", "google")).rejects.toThrow("current account changed");
    expect(supabase.auth.unlinkIdentity).not.toHaveBeenCalled();
    await unlinkSignInMethod("u1", "google");
    expect(supabase.auth.unlinkIdentity).toHaveBeenCalledWith(google);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("requires successful Apple grant revocation before unlinking Apple", async () => {
    const apple = { id: "a1", provider: "apple" };
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: "u1", identities: [apple, { provider: "email" }] } }, error: null,
    });
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "u1", email: "ada@example.com" }, access_token: "account-token" } }, error: null,
    });
    supabase.functions.invoke.mockResolvedValueOnce({ error: new Error("Apple unavailable") })
      .mockResolvedValueOnce({ data: { ok: true }, error: null });
    await expect(unlinkSignInMethod("u1", "apple", "pw")).rejects.toThrow("Apple unavailable");
    expect(supabase.auth.unlinkIdentity).not.toHaveBeenCalled();
    await unlinkSignInMethod("u1", "apple", "pw");
    expect(supabase.functions.invoke).toHaveBeenLastCalledWith("apple-grant", {
      body: { action: "revoke" }, headers: { Authorization: "Bearer account-token" },
    });
    expect(supabase.auth.unlinkIdentity).toHaveBeenCalledWith(apple);
  });

  it("deletes the account through the database after re-authentication, then signs out", async () => {
    signedIn();
    await deleteCurrentAccount("pw");
    expect(supabase.auth.signInWithPassword).toHaveBeenCalled();
    expect(supabase.rpc).toHaveBeenCalledWith("delete_my_account");
    expect(clearWidgetSnapshot).toHaveBeenCalledTimes(1);
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("keeps the account when the password is wrong", async () => {
    signedIn();
    supabase.auth.signInWithPassword.mockResolvedValue({ data: {}, error: { code: "invalid_credentials", message: "bad" } });
    await expect(deleteCurrentAccount("bad")).rejects.toMatchObject({ code: "auth/invalid-credential" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("revokes a linked Apple grant before deleting and retains the account if Apple is unavailable", async () => {
    vi.stubEnv("VITE_ENABLE_APPLE_REVOCATION", "true");
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "u1", email: "ada@example.com", identities: [{ provider: "apple" }] } } },
      error: null,
    });
    supabase.functions.invoke.mockResolvedValueOnce({ error: new Error("Apple unavailable") });
    await expect(deleteCurrentAccount("pw")).rejects.toThrow("Apple unavailable");
    expect(supabase.rpc).not.toHaveBeenCalled();

    supabase.functions.invoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
    await deleteCurrentAccount("pw");
    expect(supabase.functions.invoke).toHaveBeenLastCalledWith("apple-grant", { body: { action: "revoke" } });
    expect(supabase.functions.invoke.mock.invocationCallOrder[1]).toBeLessThan(supabase.rpc.mock.invocationCallOrder[0]);
  });
});
