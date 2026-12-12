import { Capacitor, registerPlugin } from "@capacitor/core";

export const supportsWallet = () => Capacitor.getPlatform() === "ios";
let plugin;
export const walletPlugin = () => (plugin ??= registerPlugin("NativeFeatures"));
export const walletInbox = async (owner, options = {}) => {
  let device;
  if (owner !== "local" && !options.ack && !options.purge && options.enabled !== false) {
    const { readThisVaultDevice } = await import("../services/vaultRecoveryService.js");
    const entry = await readThisVaultDevice(owner);
    if (entry?.registered) device = entry.id;
  }
  return walletPlugin().walletInbox({ owner, device, ...options });
};
