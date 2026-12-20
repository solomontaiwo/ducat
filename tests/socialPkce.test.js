import { webcrypto } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { createSocialAuthClient } from "../src/utils/supabaseClient.js";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it.each([
  "https://ducatapp.com/login?social=login",
  "ducat-ios-auth://callback/login?social=login",
])("includes the tab's PKCE flow ID in the return URL %s", async (redirectTo) => {
  vi.stubGlobal("crypto", webcrypto);
  const auth = createSocialAuthClient();
  try {
    const { data, error } = await auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, skipBrowserRedirect: true },
    });
    expect(error).toBeNull();
    expect(data.flowId).toBeTruthy();
    const request = new URL(data.url);
    expect(request.searchParams.get("code_challenge_method")).toBe("s256");
    const callback = new URL(request.searchParams.get("redirect_to"));
    expect(callback.searchParams.get("sb_flow_id")).toBe(data.flowId);
  } finally {
    await auth.dispose();
  }
});
