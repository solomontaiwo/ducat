/**
 * Native recovery passkeys for the iOS shell (`VaultPasskeyPlugin.swift`).
 *
 * The WebView cannot use WebAuthn, so the app asks AuthenticationServices
 * for the same ducatapp.com passkeys. Binary values cross the bridge as
 * standard base64. Returns null outside the iOS shell.
 */

import { registerPlugin } from "@capacitor/core";
import { MOBILE, runtime } from "./index.js";

let cachedPlugin = null;

export const nativePasskeys = () => {
  if (runtime() !== MOBILE) return null;
  if (!cachedPlugin) cachedPlugin = registerPlugin("VaultPasskey");
  return cachedPlugin;
};

/** Test helper: clears the cached Capacitor plugin proxy. */
export const resetNativePasskeysForTests = () => {
  cachedPlugin = null;
};
