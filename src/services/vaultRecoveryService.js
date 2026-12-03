/**
 * Recovery options of a version 2 archive: replacing the recovery code,
 * passkeys, the devices that unlock the archive and the last-resort reset.
 *
 * Every write that changes how the archive can be opened carries
 * `vault.proof()`, a value only a device holding the archive key can compute.
 */
import { supabase, unwrap } from "../utils/supabaseClient.js";
import { readVaultLocal, storeVaultLocal, clearVaultLocal } from "../utils/vaultStorage.js";
import { vaultBinding } from "../utils/vaultCrypto.js";
import { clearOfflineForUser } from "../utils/offlineCache.js";
import { removeLocalValue } from "../utils/storage.js";
import { archiveKeychain } from "../platform/authStorage.js";
import { runtime, WEB } from "../platform/index.js";
import { emitLocalChange, onLocalChange } from "./changeEvents.js";
import { loadVaultAccount } from "./vaultService.js";
import { currentVault, setCurrentVault } from "./vaultSession.js";

export const RECOVERY_TOPIC = "vault_recovery";
const DEVICE = "device";
const call = async (name, args) => unwrap(await supabase.rpc(name, args));
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const changed = () => emitLocalChange(RECOVERY_TOPIC);

/** Reloads on local recovery changes and when the window regains focus. */
export const watchVaultRecovery = (reload) => {
  const stop = onLocalChange(RECOVERY_TOPIC, reload);
  const onVisible = () => { if (document.visibilityState === "visible") reload(); };
  window.addEventListener("focus", reload);
  document.addEventListener("visibilitychange", onVisible);
  reload();
  return () => {
    stop();
    window.removeEventListener("focus", reload);
    document.removeEventListener("visibilitychange", onVisible);
  };
};

/** A coarse description of this device, stored encrypted with the archive key. */
export const describeDevice = () => {
  const agent = globalThis.navigator?.userAgent || "";
  const touchMac = /Macintosh/.test(agent) && globalThis.navigator?.maxTouchPoints > 1;
  const os = /iPhone/.test(agent) ? "iphone"
    : /iPad/.test(agent) || touchMac ? "ipad"
      : /Android/.test(agent) ? "android"
        : /Mac OS X|Macintosh/.test(agent) ? "mac"
          : /Windows/.test(agent) ? "windows"
            : /Linux|CrOS/.test(agent) ? "linux" : "other";
  const shell = runtime();
  const browser = shell !== WEB ? null
    : /Edg\//.test(agent) ? "edge"
      : /Firefox\/|FxiOS/.test(agent) ? "firefox"
        : /Chrome\/|CriOS/.test(agent) ? "chrome"
          : /Safari\//.test(agent) ? "safari" : "other";
  return { v: 1, runtime: shell, os, browser };
};

const localDevice = async (uid, binding) => {
  const saved = await readVaultLocal(uid, DEVICE).catch(() => null);
  if (saved?.id && saved.binding === binding) return saved;
  const created = { id: hex(crypto.getRandomValues(new Uint8Array(16))), binding, registered: false };
  await storeVaultLocal(uid, DEVICE, created);
  return created;
};

export const readThisVaultDevice = (uid) => readVaultLocal(uid, DEVICE).catch(() => null);

/**
 * Records this device in the list of devices that unlock the archive.
 * Returns "revoked" when another device removed it from the list, so the
 * caller can forget the local unlock. Any failure (offline, older server)
 * returns "skipped" and never revokes.
 */
export const syncVaultDevice = async (vault, keys) => {
  if (keys?.v !== 2 || !vault?.canPair?.()) return "skipped";
  const { uid } = vault;
  try {
    const device = await localDevice(uid, vaultBinding(keys));
    if (device.registered) {
      const row = unwrap(await supabase.from("vault_devices").select("id")
        .eq("user_id", uid).eq("id", device.id).maybeSingle());
      if (!row && await verifiedSession(uid)) return "revoked";
      if (!row) return "skipped";
    }
    const ciphertext = await vault.seal(describeDevice(), "device", device.id);
    const saved = await call("register_vault_device", {
      p_user: uid, p_id: device.id, p_ciphertext: ciphertext, p_proof: await vault.proof(),
    });
    if (!saved) return "skipped";
    if (!device.registered) await storeVaultLocal(uid, DEVICE, { ...device, registered: true });
    changed();
    return "registered";
  } catch {
    return "skipped";
  }
};

/**
 * True only when the server confirms, for a verified signed-in user, that
 * the account has no archive any more. An empty read alone is not enough:
 * forgetting the local unlock of an archive that still exists would force
 * the user to find the recovery code.
 */
const verifiedSession = async (uid) => {
  const { data, error } = await supabase.auth.getUser();
  return !error && data?.user?.id === uid && Boolean(data.user.email_confirmed_at);
};

export const confirmArchiveGone = async (uid) => {
  try {
    if (!await verifiedSession(uid)) return false;
    const row = unwrap(await supabase.from("vault_accounts").select("user_id").eq("user_id", uid).maybeSingle());
    return row === null;
  } catch {
    return false;
  }
};

/** Forgets every local way to unlock the archive on this device. */
export const forgetVaultOnDevice = async (uid) => {
  if (currentVault(uid)) setCurrentVault(null);
  await Promise.allSettled([clearVaultLocal(uid), archiveKeychain.remove(uid)]);
  clearOfflineForUser(uid);
  removeLocalValue(`ducat-offline-queue:${uid}`);
  removeLocalValue(`ducat-offline-mutations:${uid}`);
};

export const listVaultDevices = async (vault) => {
  const { uid } = vault;
  const [rows, local] = await Promise.all([
    supabase.from("vault_devices").select("id,ciphertext,created_at,last_seen_at")
      .eq("user_id", uid).order("last_seen_at", { ascending: false }).then(unwrap),
    readThisVaultDevice(uid),
  ]);
  return Promise.all(rows.map(async (row) => {
    let info = null;
    try { info = await vault.open(row.ciphertext, "device", row.id); } catch { /* unreadable: shown as unknown */ }
    return { id: row.id, info, createdAt: row.created_at, lastSeenAt: row.last_seen_at, current: row.id === local?.id };
  }));
};

export const removeVaultDevice = async (vault, id) => {
  const removed = await call("remove_vault_device", { p_user: vault.uid, p_id: id, p_proof: await vault.proof() });
  changed();
  return Boolean(removed);
};

/** Passkey rows are readable before unlocking: they are needed to unlock. */
export const listVaultPasskeys = async (uid) => unwrap(await supabase.from("vault_passkeys")
  .select("id,rp_id,salt,wrapped,label,created_at").eq("user_id", uid).order("created_at"));

export const listVaultPasskeyDetails = async (vault) => {
  const rows = await listVaultPasskeys(vault.uid);
  return Promise.all(rows.map(async (row) => {
    let info = null;
    try { info = await vault.open(row.label, "passkey", row.id); } catch { /* unreadable: shown as unknown */ }
    return { id: row.id, rpId: row.rp_id, info, createdAt: row.created_at };
  }));
};

export const addVaultPasskey = async (vault, { id, rpId, salt, output }) => {
  try {
    const wrapped = await vault.wrapPasskey(id, output);
    const label = await vault.seal(describeDevice(), "passkey", id);
    const added = await call("add_vault_passkey", {
      p_user: vault.uid, p_id: id, p_rp_id: rpId, p_salt: salt, p_wrapped: wrapped, p_label: label, p_proof: await vault.proof(),
    });
    if (added) changed();
    return Boolean(added);
  } finally {
    output.fill(0);
  }
};

export const removeVaultPasskey = async (vault, id) => {
  const removed = await call("remove_vault_passkey", { p_user: vault.uid, p_id: id, p_proof: await vault.proof() });
  changed();
  return Boolean(removed);
};

export const readRecoveryUpdatedAt = async (uid) => unwrap(await supabase.from("vault_accounts")
  .select("recovery_updated_at").eq("user_id", uid).maybeSingle())?.recovery_updated_at ?? null;

/**
 * Replaces the recovery code. The previous code stops working; devices and
 * passkeys already set up keep working because the archive key is the same.
 */
export const replaceVaultRecoveryCode = async (vault, code) => {
  const account = await loadVaultAccount(vault.uid);
  if (!account?.active || account.keys?.v !== 2) throw new Error("Recovery code replacement unavailable");
  const keys = await vault.replaceRecovery(account.keys, code);
  const replaced = await call("rotate_vault_recovery", {
    p_user: vault.uid, p_expected: account.keys.recovery, p_keys: keys, p_proof: await vault.proof(),
  });
  if (!replaced) throw new Error("Recovery code not replaced");
  await loadVaultAccount(vault.uid).catch(() => {});
  changed();
};

/**
 * Deletes the encrypted archive for good, after confirming the login
 * password. The account stays; a new archive can be created afterwards.
 */
export const resetVault = async (uid, password) => {
  const { reauthenticateWithPassword } = await import("./accountService.js");
  await reauthenticateWithPassword(password);
  const removed = await call("reset_vault", { p_user: uid });
  await forgetVaultOnDevice(uid);
  return Boolean(removed);
};
