import { createSocialAuthClient, supabase } from "../utils/supabaseClient.js";
import {
  appleGrantEnabled, desktopOAuthScheme, IOS_OAUTH_SCHEME, SOCIAL_PROVIDERS,
  SOCIAL_RESULT_EVENT, socialAuthEnabled, socialRedirect,
} from "../utils/socialAuth.js";
import { isDesktop, isMobile } from "../platform/index.js";
import { appUrl, toAuthError } from "./authService.js";

const FLOW_KEY = "ducat-social-flow";
const FLOW_TIMEOUT = 10 * 60 * 1000;

const unwrap = ({ data, error }) => {
  if (error) throw toAuthError(error);
  return data;
};

const requireSocialAuth = () => {
  if (!socialAuthEnabled()) throw new Error("Social sign-in is unavailable");
};

export const startSocialAuth = async (provider, action = "login") => {
  requireSocialAuth();
  if (!globalThis.crypto?.subtle) throw new Error("Social sign-in requires Web Crypto in a secure context");
  if (!SOCIAL_PROVIDERS.includes(provider) || !["login", "link"].includes(action)) {
    throw new Error("Unsupported social sign-in request");
  }
  const { session } = unwrap(await supabase.auth.getSession());
  if (action === "link" && !session?.user?.id) throw new Error("No account to link");
  if (action === "login" && session) throw new Error("Sign out before switching accounts");
  const scheme = isMobile() ? IOS_OAUTH_SCHEME : isDesktop() ? desktopOAuthScheme() : null;
  const redirect = socialRedirect(action, scheme);
  const options = { redirectTo: scheme ? redirect : appUrl(redirect), skipBrowserRedirect: true };
  const auth = createSocialAuthClient();
  let url;
  try {
    if (action === "link") {
      unwrap(await auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      }));
    }
    const data = unwrap(await (action === "link"
      ? auth.linkIdentity({ provider, options })
      : auth.signInWithOAuth({ provider, options })));
    ({ url } = data);
    const { flowId } = data;
    if (!url || !flowId || new URL(url).protocol !== "https:") throw new Error("Missing social authorization redirect");
    sessionStorage.setItem(FLOW_KEY, JSON.stringify({ action, provider, flowId, uid: session?.user?.id ?? null, expires: Date.now() + FLOW_TIMEOUT }));
  } finally {
    await auth.dispose();
  }
  try {
    if (isMobile()) {
      const { openIOSAuthentication } = await import("../platform/socialAuth.js");
      const callback = await openIOSAuthentication(url, scheme);
      if (callback) {
        await completeSocialAuth(callback);
        window.dispatchEvent(new CustomEvent(SOCIAL_RESULT_EVENT, { detail: { ok: true, action } }));
      } else {
        sessionStorage.removeItem(FLOW_KEY);
      }
    } else if (isDesktop()) {
      const { listenForDesktopAuthentication } = await import("../platform/socialAuth.js");
      await listenForDesktopAuthentication(finishNativeAuth);
      if (window.ducatDesktop?.openExternal) await window.ducatDesktop.openExternal(url);
      else {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(url);
      }
    } else {
      window.location.assign(url);
    }
  } catch (error) {
    sessionStorage.removeItem(FLOW_KEY);
    throw error;
  }
};

const finishNativeAuth = async (callback) => {
  const raw = sessionStorage.getItem(FLOW_KEY);
  if (!raw || JSON.parse(raw).flowId !== callback.flowId) return;
  let ok = false;
  try {
    await completeSocialAuth(callback);
    ok = true;
  } catch {
    // Error details from the redirect or token exchange must not reach logs.
  }
  window.dispatchEvent(new CustomEvent(SOCIAL_RESULT_EVENT, { detail: { ok, action: callback.action } }));
};

export const completeSocialAuth = async ({ action, code, flowId, error }) => {
  requireSocialAuth();
  const raw = sessionStorage.getItem(FLOW_KEY);
  if (!raw) throw new Error("Start social sign-in in this tab first");
  const pending = JSON.parse(raw);
  if (pending.action !== action || pending.flowId !== flowId || Date.now() > pending.expires) {
    throw new Error("Social sign-in request expired or does not match");
  }
  sessionStorage.removeItem(FLOW_KEY);
  if (error || !code) throw new Error("Social sign-in did not complete");
  const { session: current } = unwrap(await supabase.auth.getSession());
  if ((current?.user?.id ?? null) !== pending.uid) throw new Error("The current account changed");
  const auth = createSocialAuthClient();
  try {
    const { session } = unwrap(await auth.exchangeCodeForSession(code, { flowId }));
    if (!session?.user?.id || (pending.uid && session.user.id !== pending.uid)) {
      throw new Error("Social sign-in returned a different account");
    }
    const { session: latest } = unwrap(await supabase.auth.getSession());
    if ((latest?.user?.id ?? null) !== pending.uid) throw new Error("The current account changed");
    if (pending.provider === "apple" && appleGrantEnabled()) {
      if (!session.provider_refresh_token) throw new Error("Apple did not return a revocable grant");
      const grant = unwrap(await supabase.functions.invoke("apple-grant", {
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: { action: "register", refreshToken: session.provider_refresh_token },
      }));
      if (grant?.ok !== true) throw new Error("Apple grant registration did not complete");
    }
    unwrap(await supabase.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token }));
  } finally {
    await auth.dispose();
  }
};
