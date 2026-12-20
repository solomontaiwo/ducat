import { desktopOAuthScheme, readSocialCallback } from "../utils/socialAuth.js";

export const openIOSAuthentication = async (url, scheme) => {
  const { registerPlugin } = await import("@capacitor/core");
  const { callbackUrl } = await registerPlugin("SocialAuth").authenticate({ url, scheme });
  if (!callbackUrl) return null;
  const callback = readSocialCallback(new URL(callbackUrl), scheme);
  if (!callback) throw new Error("Unexpected iOS authorization callback");
  return callback;
};

let desktopListener;
export const listenForDesktopAuthentication = (handle) => {
  desktopListener ??= (async () => {
    const process = (urls) => {
      for (const url of urls) {
        let callback;
        try {
          callback = readSocialCallback(new URL(url), desktopOAuthScheme());
        } catch {
          continue;
        }
        if (callback) handle(callback);
      }
    };
    if (window.ducatDesktop?.onDeepLink) {
      window.ducatDesktop.onDeepLink((url) => process([url]));
    } else {
      const { onOpenUrl } = await import("@tauri-apps/plugin-deep-link");
      await onOpenUrl(process);
    }
  })().catch((error) => {
    desktopListener = undefined;
    throw error;
  });
  return desktopListener;
};
