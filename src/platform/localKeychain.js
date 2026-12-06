/**
 * Face ID for the data of the local mode protected by a code (iOS app only).
 *
 * The data key is kept in the Keychain of this device (`NativeFeaturesPlugin`,
 * `AfterFirstUnlockThisDeviceOnly`: never synced, never restored onto another
 * device) and read only after Face ID / Touch ID confirms who is there. The
 * code keeps working everywhere; this only spares typing it on this device.
 *
 * Outside the iOS app every function resolves without doing anything.
 */

import { MOBILE, runtime } from "./index.js";
import { readLocalValue, removeLocalValue, writeLocalValue } from "../utils/storage.js";

export const LOCAL_BIOMETRIC_KEY = "ducat-local-biometric";
const SECRET_KEY = "ducat-local-data-key";

// Capacitor loads only when needed: the unlock screen reads the flag alone.
let cachedPlugin = null;
const getPlugin = async () => {
  if (runtime() !== MOBILE) return null;
  if (!cachedPlugin) {
    const { registerPlugin } = await import("@capacitor/core");
    cachedPlugin = registerPlugin("NativeFeatures");
  }
  return cachedPlugin;
};

/** Whether this device opens the local data with Face ID. */
export const isLocalBiometricEnabled = () => runtime() === MOBILE && readLocalValue(LOCAL_BIOMETRIC_KEY) === "true";

/** Keeps `key` (base64) in the Keychain. @returns {Promise<boolean>} */
export const rememberLocalKey = async (key) => {
  const plugin = await getPlugin();
  if (!plugin || !key) return false;
  try {
    await plugin.setSecret({ key: SECRET_KEY, value: key });
    writeLocalValue(LOCAL_BIOMETRIC_KEY, "true");
    return true;
  } catch {
    return false;
  }
};

/**
 * Asks for Face ID, then returns the remembered key.
 * @returns {Promise<{ key: string } | { errorCode: string }>}
 */
export const readLocalKey = async (reason) => {
  const plugin = await getPlugin();
  if (!plugin || !isLocalBiometricEnabled()) return { errorCode: "notAvailable" };
  const { authenticateBiometric } = await import("./biometrics.js");
  const { authenticated, errorCode } = await authenticateBiometric(reason);
  if (!authenticated) return { errorCode: errorCode || "failed" };
  try {
    const { value } = await plugin.getSecret({ key: SECRET_KEY });
    return typeof value === "string" && value ? { key: value } : { errorCode: "notFound" };
  } catch {
    return { errorCode: "failed" };
  }
};

/** Forgets the remembered key: the code is needed again. */
export const forgetLocalKey = async () => {
  removeLocalValue(LOCAL_BIOMETRIC_KEY);
  const plugin = await getPlugin();
  if (!plugin) return;
  try {
    await plugin.removeSecret({ key: SECRET_KEY });
  } catch {
    // Nothing stored, or the Keychain is unreachable: the flag is already off.
  }
};

/** Test helper: clears the cached Capacitor plugin proxy. */
export const resetLocalKeychainForTests = () => {
  cachedPlugin = null;
};
