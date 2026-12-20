import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  setSession: vi.fn(),
  socialSetSession: vi.fn(),
  signInWithOAuth: vi.fn(),
  linkIdentity: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  dispose: vi.fn(),
  invoke: vi.fn(),
  openIOSAuthentication: vi.fn(),
  listenForDesktopAuthentication: vi.fn(),
}));

vi.mock("../src/utils/supabaseClient.js", () => ({
  supabase: { auth: { getSession: mocks.getSession, setSession: mocks.setSession }, functions: { invoke: mocks.invoke } },
  createSocialAuthClient: () => ({
    setSession: mocks.socialSetSession,
    signInWithOAuth: mocks.signInWithOAuth,
    linkIdentity: mocks.linkIdentity,
    exchangeCodeForSession: mocks.exchangeCodeForSession,
    dispose: mocks.dispose,
  }),
}));
vi.mock("../src/platform/socialAuth.js", () => ({
  openIOSAuthentication: mocks.openIOSAuthentication,
  listenForDesktopAuthentication: mocks.listenForDesktopAuthentication,
}));

import { completeSocialAuth, startSocialAuth } from "../src/services/socialAuthService.js";
import { readSocialCallback } from "../src/utils/socialAuth.js";

const session = (uid, extra = {}) => ({ user: { id: uid }, access_token: "access", refresh_token: "refresh", ...extra });
const success = (data) => ({ data, error: null });
const flowId = "flow-id-abcdef";
const authorizationUrl = "https://auth.example.com/authorize";
const callback = (action) => ({ action, code: "authorization-code", flowId, error: null });
const assign = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("VITE_ENABLE_SOCIAL_AUTH", "true");
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("window", { location: { origin: "https://ducatapp.com", assign }, dispatchEvent: vi.fn() });
  sessionStorage.clear();
  mocks.getSession.mockResolvedValue(success({ session: null }));
  mocks.signInWithOAuth.mockResolvedValue(success({ url: authorizationUrl, flowId }));
  mocks.linkIdentity.mockResolvedValue(success({ url: authorizationUrl, flowId }));
  mocks.socialSetSession.mockResolvedValue(success({}));
  mocks.setSession.mockResolvedValue(success({}));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("social sign-in", () => {
  it("uses the provider callback and installs only the Ducat session, once", async () => {
    await startSocialAuth("google");
    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: "https://ducatapp.com/login?social=login", skipBrowserRedirect: true },
    });
    expect(assign).toHaveBeenCalledWith(authorizationUrl);
    mocks.exchangeCodeForSession.mockResolvedValue(success({ session: session("user", { provider_refresh_token: "provider-token" }) }));
    await completeSocialAuth(callback("login"));
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("authorization-code", { flowId });
    expect(mocks.setSession).toHaveBeenCalledExactlyOnceWith({ access_token: "access", refresh_token: "refresh" });
    await expect(completeSocialAuth(callback("login"))).rejects.toThrow("this tab");
  });

  it("cannot turn an unrelated callback into a login", async () => {
    await startSocialAuth("apple");
    await expect(completeSocialAuth({ ...callback("login"), flowId: "different-flow" })).rejects.toThrow("does not match");
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(mocks.setSession).not.toHaveBeenCalled();
  });

  it("links from the signed-in account and does not adopt a different account", async () => {
    mocks.getSession.mockResolvedValue(success({ session: session("existing") }));
    await startSocialAuth("apple", "link");
    expect(mocks.linkIdentity).toHaveBeenCalledWith({
      provider: "apple",
      options: { redirectTo: "https://ducatapp.com/profile?social=link", skipBrowserRedirect: true },
    });
    expect(mocks.signInWithOAuth).not.toHaveBeenCalled();
    mocks.exchangeCodeForSession.mockResolvedValue(success({ session: session("other") }));
    await expect(completeSocialAuth(callback("link"))).rejects.toThrow("different account");
    expect(mocks.setSession).not.toHaveBeenCalled();
  });

  it("isolates OAuth returns from regular email links and other routes", () => {
    expect(readSocialCallback(new URL(`https://ducatapp.com/login?social=login&code=ok&sb_flow_id=${flowId}`)))
      .toEqual({ action: "login", code: "ok", flowId, error: null });
    expect(readSocialCallback(new URL("https://ducatapp.com/profile?token_hash=email&type=email_change"))).toBeNull();
    expect(readSocialCallback(new URL("https://ducatapp.com/dashboard?social=login&code=ok"))).toBeNull();
  });

  it("returns iOS OAuth through the system session and saves the Apple grant before opening Ducat", async () => {
    vi.stubEnv("MODE", "mobile");
    vi.stubEnv("VITE_ENABLE_IOS_SOCIAL_AUTH", "true");
    mocks.openIOSAuthentication.mockResolvedValue(callback("login"));
    mocks.exchangeCodeForSession.mockResolvedValue(success({ session: session("user", { provider_refresh_token: "apple-grant" }) }));
    mocks.invoke.mockResolvedValue(success({ ok: true }));
    await startSocialAuth("apple");
    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "apple",
      options: { redirectTo: "ducat-ios-auth://callback/login?social=login", skipBrowserRedirect: true },
    });
    expect(mocks.openIOSAuthentication).toHaveBeenCalledWith(authorizationUrl, "ducat-ios-auth");
    expect(mocks.invoke).toHaveBeenCalledWith("apple-grant", {
      headers: { Authorization: "Bearer access" },
      body: { action: "register", refreshToken: "apple-grant" },
    });
    expect(mocks.invoke.mock.invocationCallOrder[0]).toBeLessThan(mocks.setSession.mock.invocationCallOrder[0]);
    expect(assign).not.toHaveBeenCalled();
  });

  it("opens the desktop system browser and ignores a callback from a superseded request", async () => {
    vi.stubEnv("MODE", "desktop");
    vi.stubEnv("VITE_ENABLE_DESKTOP_SOCIAL_AUTH", "true");
    const openExternal = vi.fn();
    window.ducatDesktop = { openExternal };
    await startSocialAuth("google");
    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: "ducat-electron-auth://callback/login?social=login", skipBrowserRedirect: true },
    });
    expect(openExternal).toHaveBeenCalledWith(authorizationUrl);
    const deliver = mocks.listenForDesktopAuthentication.mock.calls[0][0];
    await deliver({ ...callback("login"), flowId: "old-flow-id" });
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
    mocks.exchangeCodeForSession.mockResolvedValue(success({ session: session("user") }));
    await deliver(callback("login"));
    expect(mocks.setSession).toHaveBeenCalledOnce();
  });

  it("accepts only the callback host, path and scheme for the selected native shell", () => {
    const read = (url) => readSocialCallback(new URL(url), "ducat-ios-auth");
    expect(read("ducat-ios-auth://callback/login?social=login&code=ok")?.code).toBe("ok");
    expect(read("ducat-desktop-auth://callback/login?social=login&code=ok")).toBeNull();
    expect(read("ducat-ios-auth://another/login?social=login&code=ok")).toBeNull();
    expect(read("ducat-ios-auth://callback/link?social=login&code=ok")).toBeNull();
  });
});
