import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listener: null,
  unsubscribe: vi.fn(),
  stored: null,
  ensureUserProfile: vi.fn(async () => {}),
  profileName: vi.fn(async () => "Ada dal server"),
}));

vi.mock("../src/utils/supabaseClient.js", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      // The auth client stays silent until the test makes it answer.
      onAuthStateChange: vi.fn((callback) => {
        mocks.listener = callback;
        return { data: { subscription: { unsubscribe: mocks.unsubscribe } } };
      }),
    },
  },
}));
vi.mock("../src/platform/authStorage.js", () => ({
  nativeAuthStorage: { getItem: vi.fn(async () => mocks.stored) },
  hasStoredAuthSession: vi.fn(async () => Boolean(mocks.stored)),
}));
vi.mock("../src/utils/downloadUtils.jsx", () => ({ getCurrentProfileName: (...args) => mocks.profileName(...args) }));
vi.mock("../src/services/profileService.js", () => ({ ensureUserProfile: (...args) => mocks.ensureUserProfile(...args) }));

import { AuthProvider, useAuth } from "../src/context/AuthProvider.jsx";

const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
const authUser = (overrides = {}) => ({
  id: "u1",
  email: "ada@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  user_metadata: { display_name: "Ada", lang: "it" },
  created_at: "2026-01-01T00:00:00Z",
  ...overrides,
});
const storedSession = (user = authUser()) => JSON.stringify({
  access_token: "expired", refresh_token: "refresh", expires_at: 1, user,
});
const emit = (event, user = null) => act(async () => { mocks.listener(event, user ? { user } : null); });
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

// Real module loading takes real time: warm it up so fake timers can drive the rest.
beforeAll(async () => {
  await import("../src/services/authService.js");
  await import("../src/platform/authStorage.js");
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("MODE", "mobile");
  localStorage.clear();
  mocks.listener = null;
  mocks.stored = storedSession();
  vi.clearAllMocks();
  window.location.hash = "";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  localStorage.clear();
  window.location.hash = "";
});

describe("remembered user on iOS", () => {
  it("opens the app for the stored user while the auth client is still refreshing", async () => {
    localStorage.setItem("ducat-profile-name:u1", "Ada");
    const { result } = renderHook(() => useAuth(), { wrapper });
    expect(result.current.loading).toBe(true);
    await settle();

    expect(result.current.loading).toBe(false);
    expect(result.current.currentUser).toMatchObject({ uid: "u1", email: "ada@example.com", emailVerified: true });
    expect(result.current.profileName).toBe("Ada");
    expect(result.current.profileNameLoading).toBe(false);
    expect(result.current.authStalled).toBe(false);
  });

  it("never shows the unreachable screen to someone already signed in, however long the client takes", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });

    expect(result.current.authStalled).toBe(false);
    expect(result.current.currentUser?.uid).toBe("u1");
  });

  it("keeps the same user object when the client confirms the session, and then provisions the profile", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();
    const remembered = result.current.currentUser;

    await emit("INITIAL_SESSION", authUser());
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(result.current.currentUser).toBe(remembered);
    expect(result.current.loading).toBe(false);
    expect(mocks.ensureUserProfile).toHaveBeenCalledTimes(1);
    expect(mocks.profileName).toHaveBeenCalled();
  });

  it("picks up what changed while the device was away", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();
    await emit("INITIAL_SESSION", authUser({ user_metadata: { display_name: "Ada Lovelace", lang: "it" } }));

    expect(result.current.currentUser.displayName).toBe("Ada Lovelace");
  });

  it("stays signed in when the client reports no session because it is offline", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();

    await emit("INITIAL_SESSION", null); // the refresh failed, but the session is still stored
    await settle();
    expect(result.current.currentUser?.uid).toBe("u1");
    expect(result.current.authStalled).toBe(false);

    // Later, with a connection again, the refreshed session arrives as usual.
    await emit("TOKEN_REFRESHED", authUser());
    expect(result.current.currentUser?.uid).toBe("u1");
  });

  it("signs out when the session was really discarded", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();

    mocks.stored = null; // the client removed it
    await emit("INITIAL_SESSION", null);
    await settle();
    expect(result.current.currentUser).toBeNull();
    expect(result.current.profileName).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("signs out on a revoked session reported before the initial event", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();

    mocks.stored = null;
    await emit("SIGNED_OUT");
    await emit("INITIAL_SESSION", null);
    await settle();
    expect(result.current.currentUser).toBeNull();
  });

  it("ignores the stored user when the client has already answered", async () => {
    let release;
    const { nativeAuthStorage } = await import("../src/platform/authStorage.js");
    nativeAuthStorage.getItem.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();

    await emit("INITIAL_SESSION", null); // signed out for real
    expect(result.current.currentUser).toBeNull();
    await act(async () => { release(storedSession()); await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.currentUser).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("does not remember accounts that have not confirmed their email", async () => {
    mocks.stored = storedSession(authUser({ email_confirmed_at: null }));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();
    expect(result.current.loading).toBe(true);
    expect(result.current.currentUser).toBeNull();
  });

  it("does nothing when no session is stored or it is damaged", async () => {
    for (const value of [null, "{broken", JSON.stringify({ access_token: "x" }), JSON.stringify({ refresh_token: "r", user: {} })]) {
      mocks.stored = value;
      const { result, unmount } = renderHook(() => useAuth(), { wrapper });
      await settle();
      expect(result.current.loading).toBe(true);
      expect(result.current.currentUser).toBeNull();
      unmount();
    }
  });

  it("leaves sign-in links and password recovery to the auth client", async () => {
    window.location.hash = "#access_token=abc&type=recovery";
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();
    expect(result.current.loading).toBe(true);
    expect(result.current.currentUser).toBeNull();
  });

  it("uses localStorage synchronously on desktop and web shells without waiting for native storage", async () => {
    for (const mode of ["desktop", "production"]) {
      vi.stubEnv("MODE", mode);
      localStorage.setItem("ducat-auth", storedSession());
      localStorage.setItem("ducat-profile-name:u1", "Ada");
      const { result, unmount } = renderHook(() => useAuth(), { wrapper });
      // Available on the very first synchronous render (t = 0ms).
      expect(result.current.loading).toBe(false);
      expect(result.current.currentUser).toMatchObject({ uid: "u1", email: "ada@example.com", emailVerified: true });
      expect(result.current.profileName).toBe("Ada");
      expect(result.current.profileNameLoading).toBe(false);
      unmount();
      localStorage.clear();
    }
  });

  it("does not read native Keychain storage on desktop or web shells", async () => {
    for (const mode of ["test", "desktop"]) {
      vi.stubEnv("MODE", mode);
      localStorage.clear();
      const { result, unmount } = renderHook(() => useAuth(), { wrapper });
      await settle();
      expect(result.current.loading).toBe(true);
      expect(result.current.currentUser).toBeNull();
      unmount();
    }
  });

  it("does not touch state after unmounting", async () => {
    const { result, unmount } = renderHook(() => useAuth(), { wrapper });
    unmount();
    await settle();
    expect(result.current.currentUser).toBeNull();
    expect(mocks.listener).toBeNull(); // it never subscribed
  });

  it("unsubscribes from the auth client when it goes away", async () => {
    const { unmount } = renderHook(() => useAuth(), { wrapper });
    await settle();
    unmount();
    expect(mocks.unsubscribe).toHaveBeenCalled();
  });

  it("forgets what it knew about the account on sign-out", async () => {
    localStorage.setItem("ducat-profile-name:u1", "Ada");
    localStorage.setItem("ducat-no-vault:u1", "1");
    const { result } = renderHook(() => useAuth(), { wrapper });
    await settle();
    await act(async () => { await result.current.logout(); await vi.advanceTimersByTimeAsync(0); });

    expect(localStorage.getItem("ducat-profile-name:u1")).toBeNull();
    expect(localStorage.getItem("ducat-no-vault:u1")).toBeNull();
  });

  it("keeps the local mode open when only a sign-up waiting for confirmation is given up", async () => {
    mocks.stored = null;
    localStorage.setItem("ducat-local-mode", "true");
    localStorage.setItem("ducat-pending-verification", "ada@example.com");
    const ended = vi.fn();
    window.addEventListener("ducat:logout", ended);
    try {
      const { result } = renderHook(() => useAuth(), { wrapper });
      await settle();
      expect(result.current.currentUser).toMatchObject({ pending: true });
      await act(async () => { await result.current.logout({ keepLocal: true }); });
      expect(result.current.currentUser).toBeNull();
      expect(localStorage.getItem("ducat-local-mode")).toBe("true");
      expect(ended).not.toHaveBeenCalled();

      await act(async () => { await result.current.logout(); });
      expect(localStorage.getItem("ducat-local-mode")).toBeNull();
      expect(ended).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("ducat:logout", ended);
    }
  });
});
