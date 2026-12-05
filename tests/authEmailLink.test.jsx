import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  onAuthStateChange: vi.fn(),
  session: null,
  notification: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("../src/utils/supabaseClient.js", () => ({
  supabase: {
    auth: {
      verifyOtp: mocks.verifyOtp,
      onAuthStateChange: mocks.onAuthStateChange,
      getSession: vi.fn(async () => ({ data: { session: mocks.session } })),
      getUser: vi.fn(async () => ({ data: { user: mocks.session?.user ?? null }, error: null })),
      signOut: vi.fn(),
    },
  },
}));
vi.mock("../src/utils/downloadUtils.jsx", () => ({ getCurrentProfileName: vi.fn(async () => "Ada") }));
vi.mock("../src/services/profileService.js", () => ({ ensureUserProfile: vi.fn(async () => {}) }));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => mocks.notification }));

import { AuthProvider, useAuth } from "../src/context/AuthProvider.jsx";
import { clearEmailLinkParams, hasPendingAuthLink, readEmailLink } from "../src/utils/authLink.js";

const user = {
  id: "u1",
  email: "ada@example.com",
  email_confirmed_at: "2026-12-05T10:00:00Z",
  user_metadata: { display_name: "Ada" },
  created_at: "2026-12-05T09:00:00Z",
};

const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.session = null;
  mocks.onAuthStateChange.mockImplementation((callback) => {
    callback("INITIAL_SESSION", mocks.session);
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
});
afterEach(() => { window.history.replaceState(null, "", "/"); });

describe("email link parsing", () => {
  it("accepts only known types and well-formed hashes", () => {
    expect(readEmailLink("?token_hash=pkce_abc12345&type=email")).toEqual({ tokenHash: "pkce_abc12345", type: "email" });
    expect(readEmailLink("?token_hash=pkce_abc12345&type=recovery")).toEqual({ tokenHash: "pkce_abc12345", type: "recovery" });
    expect(readEmailLink("?token_hash=pkce_abc12345&type=admin")).toBeNull();
    expect(readEmailLink("?token_hash=<script>&type=email")).toBeNull();
    expect(readEmailLink("?type=email")).toBeNull();
  });

  it("recognizes both link formats and strips only the link parameters", () => {
    expect(hasPendingAuthLink({ hash: "#access_token=x&type=recovery", search: "" })).toBe(true);
    expect(hasPendingAuthLink({ hash: "", search: "?token_hash=abcdefgh1&type=email" })).toBe(true);
    expect(hasPendingAuthLink({ hash: "", search: "?month=2026-12" })).toBe(false);
    window.history.replaceState(null, "", "/dashboard?token_hash=abcdefgh1&type=email&month=2026-12#top");
    clearEmailLinkParams();
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe("/dashboard?month=2026-12#top");
  });
});

describe("AuthProvider with an email link", () => {
  it("exchanges the token before reporting the first session, then cleans the address", async () => {
    window.history.replaceState(null, "", "/dashboard?token_hash=abcdefgh1&type=email");
    mocks.verifyOtp.mockImplementation(async () => {
      mocks.session = { user };
      return { data: { user, session: mocks.session }, error: null };
    });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.currentUser?.uid).toBe("u1"));

    expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: "abcdefgh1", type: "email" });
    expect(mocks.verifyOtp.mock.invocationCallOrder[0]).toBeLessThan(mocks.onAuthStateChange.mock.invocationCallOrder[0]);
    expect(window.location.search).toBe("");
    expect(mocks.notification.error).not.toHaveBeenCalled();
  });

  it("tells the user when the link is expired and continues signed out", async () => {
    window.history.replaceState(null, "", "/reset-password?token_hash=abcdefgh1&type=recovery");
    mocks.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { code: "otp_expired", message: "Email link is invalid or has expired" } });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.currentUser).toBeNull();
    expect(mocks.notification.error).toHaveBeenCalledWith(expect.any(String));
    expect(window.location.pathname).toBe("/reset-password");
    expect(window.location.search).toBe("");
  });

  it("does not call verifyOtp without a link", async () => {
    renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(mocks.onAuthStateChange).toHaveBeenCalled());
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });
});
