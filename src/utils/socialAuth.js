import { isDesktop, isMobile } from "../platform/index.js";

export const SOCIAL_PROVIDERS = ["google", "apple"];
export const SOCIAL_PROVIDER_NAMES = { google: "Google", apple: "Apple" };

export const socialAuthEnabled = () => {
  if (isMobile()) return import.meta.env.VITE_ENABLE_IOS_SOCIAL_AUTH === "true";
  if (isDesktop()) return import.meta.env.VITE_ENABLE_DESKTOP_SOCIAL_AUTH === "true";
  return import.meta.env.VITE_ENABLE_SOCIAL_AUTH === "true";
};

export const appleGrantEnabled = () => import.meta.env.VITE_ENABLE_APPLE_REVOCATION === "true"
  || ((isMobile() || isDesktop()) && socialAuthEnabled());

export const IOS_OAUTH_SCHEME = "ducat-ios-auth";
export const DESKTOP_OAUTH_SCHEME = "ducat-desktop-auth";
export const desktopOAuthScheme = () => window.ducatDesktop ? "ducat-electron-auth" : DESKTOP_OAUTH_SCHEME;
export const SOCIAL_RESULT_EVENT = "ducat:social-result";

export const socialRedirect = (action, scheme) => scheme
  ? `${scheme}://callback/${action}?social=${action}`
  : `${action === "link" ? "profile" : "login"}?social=${action}`;

export const readSocialCallback = (location = window.location, scheme) => {
  const params = new URLSearchParams(location.search);
  const action = params.get("social");
  const route = action === "login" ? "login" : action === "link" ? "profile" : null;
  if (!route) return null;
  if (scheme) {
    if (location.protocol !== `${scheme}:` || location.hostname !== "callback" || location.port
      || location.username || location.password || location.pathname !== `/${action}`) return null;
  } else if (location.pathname !== `${import.meta.env.BASE_URL}${route}`) return null;
  const fragment = new URLSearchParams(location.hash.slice(1));
  return {
    action,
    code: params.get("code"),
    flowId: params.get("sb_flow_id"),
    error: params.get("error_code") || params.get("error") || fragment.get("error_code") || fragment.get("error"),
  };
};

export const clearSocialCallback = () => {
  window.history.replaceState(window.history.state, "", window.location.pathname);
};
