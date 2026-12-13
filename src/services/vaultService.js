import { supabase, unwrap } from "../utils/supabaseClient.js";
import { decodeBytes, encryptVaultPairing, replaceRecoveryCode, vaultCrypto, wrapWithPasskey } from "../utils/vaultCrypto.js";
import { readVaultLocal, storeVaultLocal } from "../utils/vaultStorage.js";
import { clearOfflineForUser } from "../utils/offlineCache.js";
import { emitLocalChange, watchTable } from "./changeEvents.js";

const TABLE = "vault_accounts";
const PAGE_SIZE = 500;
const MIGRATION_BATCH_SIZE = 100;
const MAX_RETRIES = 8;
const call = async (name, args) => unwrap(await supabase.rpc(name, args));
const networkError = (error) => error.code === "unknown" && /fetch|network|load failed|timeout/i.test(error.message);
const readAccount = async (uid) => unwrap(await supabase.from(TABLE)
  .select("keys, active, revision").eq("user_id", uid).maybeSingle());

// Once the local copy is loaded, the network is only a refresh: it must never
// make the screen wait. A dead connection can hang (supabase-js also retries
// the token refresh), so reads give up quickly and stay on the local copy for
// a while instead of paying that wait again on every screen.
const NETWORK_TIMEOUT_MS = 5000;
const OFFLINE_RETRY_MS = 15000;
let offlineUntil = 0;
if (typeof window !== "undefined") window.addEventListener("online", () => { offlineUntil = 0; });
const isDeviceOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Object.assign(new Error("Network timeout"), { code: "unknown" })), ms);
  promise.then(resolve, reject).finally(() => clearTimeout(timer));
});

export const readCachedVaultAccount = (uid) => readVaultLocal(uid, "keys").catch(() => null);

export const loadVaultAccount = async (uid) => {
  if (isDeviceOffline()) {
    // No point waiting for a request that cannot succeed.
    const local = await readVaultLocal(uid, "keys").catch(() => null);
    if (local?.active) return local;
  }
  try {
    const account = await readAccount(uid);
    if (account?.active) await storeVaultLocal(uid, "keys", account).catch(() => {});
    return account;
  } catch (error) {
    if (navigator.onLine !== false && !networkError(error)) throw error;
    const account = await readVaultLocal(uid, "keys").catch(() => null);
    if (account?.active) return account;
    throw error;
  }
};

export const vaultAuthSession = async (uid) => {
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session?.user?.id !== uid) return null;
  try {
    const payload = data.session.access_token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    const { session_id: id } = JSON.parse(new TextDecoder().decode(decodeBytes(payload)));
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
};

export const watchVaultAccount = (uid, reload) => watchTable({ supabase, table: TABLE, userId: uid, reload });

export const startVault = (uid, keys) => call("start_vault", { p_user: uid, p_keys: keys });

const recordKey = ({ kind, id }) => JSON.stringify([kind, id]);
const readLegacyRecords = async (uid) => {
  const result = [];
  let kind = "";
  let id = "";
  let page;
  do {
    page = await call("read_vault_legacy", { p_user: uid, p_kind: kind, p_id: id });
    result.push(...page);
    if (page.length) ({ kind, id } = page.at(-1));
  } while (page.length === PAGE_SIZE);
  return result;
};

export const openVault = async (uid, key) => {
  const cryptography = await vaultCrypto(uid, key);
  const pairingKey = key.slice();
  let keyVersion;
  const recoverRecord = async (row) => {
    if (row.ciphertext === null) return null;
    const record = await cryptography.open(row.ciphertext, "record", row.id);
    if (await cryptography.id(record.kind, record.id) !== row.id) throw new Error("Invalid archive record ID");
    return record;
  };
  const encryptRecord = async (record) => {
    const id = await cryptography.id(record.kind, record.id);
    return { id, ciphertext: record.value === null ? null : await cryptography.seal(record, "record", id) };
  };

  let closed = false;
  let revision = 0;
  let initialized = false;
  let lastSync = 0;
  // True while the refresh deferred after a fast unlock is still running.
  let refreshing = false;
  const watchers = new Set();
  let stopSharedWatch = null;
  const encrypted = new Map();
  const records = new Map();
  const byKind = new Map();
  let pending = Promise.resolve();
  const requireOpen = () => { if (closed) throw new Error("Archive is locked"); };
  const run = (operation) => {
    const result = pending.then(() => { requireOpen(); return operation(); });
    pending = result.catch(() => {});
    return result;
  };

  const applyRows = (changes) => {
    for (const [row, record] of changes) {
      const previous = records.get(row.id);
      if (record === null) {
        if (previous) byKind.get(previous.kind)?.delete(previous.id);
        encrypted.delete(row.id);
        records.delete(row.id);
      } else {
        encrypted.set(row.id, row);
        records.set(row.id, record);
        if (!byKind.has(record.kind)) byKind.set(record.kind, new Map());
        byKind.get(record.kind).set(record.id, record.value);
      }
    }
  };
  const clearRecords = () => {
    encrypted.clear();
    records.clear();
    byKind.clear();
  };
  const saveSnapshot = () => {
    const snapshot = { revision, rows: [...encrypted.values()] };
    return storeVaultLocal(uid, "snapshot", snapshot, (stored) => !closed && (!stored || stored.revision <= snapshot.revision)).catch(() => {});
  };
  const decodeRows = async (rows, decoded, onProgress) => {
    const batchSize = 64;
    for (let offset = 0; offset < rows.length; offset += batchSize) {
      requireOpen();
      const chunk = rows.slice(offset, offset + batchSize);
      const batch = await Promise.all(chunk.map(async (row) => [row, await recoverRecord(row)]));
      requireOpen();
      decoded.push(...batch);
      if (offset + batchSize < rows.length) {
        if (batch.some(([, record]) => record !== null)) onProgress?.();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  };
  const loadSnapshot = async () => {
    const cached = await readVaultLocal(uid, "snapshot").catch(() => null);
    if (!cached) return;
    const decoded = [];
    await decodeRows(cached.rows, decoded);
    requireOpen();
    applyRows(decoded);
    revision = cached.revision;
    initialized = true;
  };

  const sync = async ({ offline = true, force = false, onProgress } = {}) => {
    if (!force && initialized && Date.now() - lastSync < 1000) return;
    const useLocal = offline && initialized;
    // Offline (or just failed to connect): the local copy is the answer, at once.
    if (useLocal && (isDeviceOffline() || (!force && Date.now() < offlineUntil))) return null;
    try {
      for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
        const account = await (useLocal ? withTimeout(readAccount(uid), NETWORK_TIMEOUT_MS) : readAccount(uid));
        offlineUntil = 0;
        requireOpen();
        if (!account) throw new Error("Archive unavailable");
        if (account.revision < revision) {
          clearRecords();
          revision = 0;
          initialized = false;
        }
        const through = account.revision;
        if (through !== revision || !initialized) {
          let after = revision;
          let id = null;
          let rows;
          const changes = [];
          do {
            const pageCall = call("read_vault_changes", { p_user: uid, p_after: after, p_id: id, p_through: through });
            rows = await (useLocal ? withTimeout(pageCall, NETWORK_TIMEOUT_MS) : pageCall);
            await decodeRows(rows, changes, onProgress);
            if (rows.length) ({ revision: after, id } = rows.at(-1));
          } while (rows.length === PAGE_SIZE);
          const latest = await (useLocal ? withTimeout(readAccount(uid), NETWORK_TIMEOUT_MS) : readAccount(uid));
          if (latest?.revision !== through || latest.active !== account.active) continue;
          requireOpen();
          applyRows(changes);
          revision = through;
          initialized = true;
          if (account.active) await saveSnapshot();
        }
        lastSync = Date.now();
        return account;
      }
      throw new Error("Archive changed while syncing. Retry the operation.");
    } catch (error) {
      if (offline && initialized && (navigator.onLine === false || networkError(error))) {
        offlineUntil = Date.now() + OFFLINE_RETRY_MS;
        return null;
      }
      throw error;
    }
  };

  const write = async (changes, active) => {
    const rows = [];
    for (let offset = 0; offset < changes.length; offset += PAGE_SIZE) {
      rows.push(...await Promise.all(changes.slice(offset, offset + PAGE_SIZE).map(encryptRecord)));
    }
    requireOpen();
    const saved = await call("write_vault", { p_user: uid, p_revision: revision, p_active: active, p_changes: rows });
    requireOpen();
    if (!saved) return false;
    revision += 1;
    applyRows(rows.map((row, index) => [{ ...row, revision }, row.ciphertext === null ? null : changes[index]]));
    lastSync = 0;
    if (active) await saveSnapshot();
    return true;
  };

  const view = {
    get: (kind, id) => byKind.get(kind)?.get(id),
    list: (kind) => [...(byKind.get(kind)?.values() || [])],
  };

  return {
    uid,
    isOpen: () => !closed,
    revision: () => revision,
    close() {
      closed = true;
      pairingKey.fill(0);
      clearRecords();
      watchers.clear();
      stopSharedWatch?.();
      stopSharedWatch = null;
    },
    canPair: () => !closed && keyVersion === 2,
    pairDevice: (id, receiver) => run(async () => {
      if (keyVersion !== 2) throw new Error("Pairing unavailable");
      const secret = pairingKey.slice();
      try {
        const response = await encryptVaultPairing(uid, id, receiver, secret);
        const keyCheck = await cryptography.id("pairing-key", uid);
        requireOpen();
        return { ...response, keyCheck };
      } finally {
        secret.fill(0);
      }
    }),
    // Proves to the server that this device holds the archive key, without revealing it.
    proof: () => run(async () => cryptography.id("key-proof", uid)),
    replaceRecovery: (keys, code) => run(async () => {
      if (keyVersion !== 2) throw new Error("Recovery code replacement unavailable");
      const secret = pairingKey.slice();
      try {
        return await replaceRecoveryCode(uid, keys, code, secret);
      } finally {
        secret.fill(0);
      }
    }),
    wrapPasskey: (credentialId, output) => run(async () => {
      if (keyVersion !== 2) throw new Error("Passkeys unavailable");
      const secret = pairingKey.slice();
      try {
        return await wrapWithPasskey(uid, credentialId, output, secret);
      } finally {
        secret.fill(0);
      }
    }),
    initialize: (account, { fast = false, background = false } = {}) => {
      let release;
      const started = new Promise((resolve) => { release = resolve; });
      const complete = run(async () => {
        keyVersion = account.keys?.v;
        if (account.active) await loadSnapshot();
        if (fast && account.active && initialized) {
          lastSync = Date.now();
          refreshing = true;
          setTimeout(() => {
            run(async () => {
              const previous = revision;
              const updated = await sync({ force: true, offline: true });
              if (updated?.active) storeVaultLocal(uid, "keys", updated).catch(() => {});
              if (updated && updated.revision !== previous) emitLocalChange(TABLE);
            }).catch(() => {}).finally(() => { refreshing = false; });
          }, 80);
          return;
        }
        await sync({
          force: true, offline: account.active,
          onProgress: background && account.active && !initialized ? release : undefined,
        });
      });
      // Only release the UI. Reads and writes stay queued behind the complete
      // sync and retry it if it failed before committing the snapshot.
      return background ? Promise.race([complete, started]) : complete;
    },
    migrate: () => run(async () => {
      const initial = await sync({ force: true, offline: false });
      if (initial.active) return;
      const expected = await readLegacyRecords(uid);
      for (let offset = 0; offset < expected.length; offset += MIGRATION_BATCH_SIZE) {
        const page = expected.slice(offset, offset + MIGRATION_BATCH_SIZE);
        let saved = false;
        for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
          const account = await sync({ force: true, offline: false });
          if (account.active) return;
          const missing = page.filter(({ kind, id, value }) => JSON.stringify(view.get(kind, id)) !== JSON.stringify(value));
          if (!missing.length || await write(missing, false)) { saved = true; break; }
        }
        if (!saved) throw new Error("Archive changed during migration");
      }
      // Read back every staged record, including the data uploaded in this session.
      revision = 0;
      initialized = false;
      clearRecords();
      const account = await sync({ force: true, offline: false });
      if (!account.active) {
        const originals = new Map(expected.map((record) => [recordKey(record), JSON.stringify(record.value)]));
        if (records.size !== expected.length || [...records.values()].some((record) =>
          originals.get(recordKey(record)) !== JSON.stringify(record.value))) {
          throw new Error("The encrypted archive does not match the original data");
        }
        requireOpen();
        const finished = await call("finish_vault", { p_user: uid, p_revision: revision });
        if (!finished && !(await sync({ force: true, offline: false })).active) {
          throw new Error("Archive changed during migration");
        }
      }
      await saveSnapshot();
      await loadVaultAccount(uid);
      clearOfflineForUser(uid);
    }),
    read: async (select, force = false) => {
      // The local copy is already loaded and the deferred refresh is only
      // catching up: reading must not queue behind a slow connection. The
      // refresh announces any change it finds, which reads again.
      if (!force && refreshing && initialized) {
        requireOpen();
        return select(view);
      }
      return run(async () => {
        await sync({ force });
        requireOpen();
        return select(view);
      });
    },
    change: (build) => run(async () => {
      for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
        await sync({ force: true, offline: false });
        const { changes, result } = build(view);
        if (!changes.length) return result;
        if (await write(changes, true)) {
          emitLocalChange(TABLE);
          return result;
        }
      }
      throw new Error("Archive changed on another device. Retry the operation.");
    }),
    watch: (reload) => {
      watchers.add(reload);
      if (!stopSharedWatch) {
        let first = true;
        stopSharedWatch = watchVaultAccount(uid, () => {
          if (first) first = false;
          else lastSync = 0;
          watchers.forEach((listener) => listener());
        });
      } else {
        // Already watching: trigger initial read for the newly attached subscriber.
        reload();
      }
      return () => {
        watchers.delete(reload);
        if (watchers.size === 0 && stopSharedWatch) {
          stopSharedWatch();
          stopSharedWatch = null;
        }
      };
    },
    seal: (...args) => { requireOpen(); return cryptography.seal(...args); },
    open: (...args) => { requireOpen(); return cryptography.open(...args); },
  };
};
