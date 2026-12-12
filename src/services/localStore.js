import { supportsWallet, walletInbox } from "../platform/wallet.js";
import { localBackend } from "../utils/localArchive.js";
import {
  createSeal, exportSealKey, isSealed, lockedError, openSeal, openSealWithKey, openSealedBackup, rewrapSeal,
  sealBackup as sealBackupWith, sealSnapshot, unsealSnapshot,
} from "../utils/localSeal.js";
import {
  IMPORT_DECLINED_PREFIX, IMPORT_SNOOZE_PREFIX, LOCAL_OWNER_KEY, LOCAL_USER_ID, isSampleId, setLocalModeEnabled,
} from "../utils/localMode.js";
import { BACKUP_SNOOZE_KEY } from "../utils/backupReminder.js";
import { UNLOCK_FAILURES_KEY } from "../utils/localUnlockThrottle.js";
import { removeLocalValue } from "../utils/storage.js";

export { LOCAL_USER, LOCAL_USER_ID, LOCAL_MODE_KEY, SAMPLE_PREFIX, isLocalModeEnabled, isSampleId, setLocalModeEnabled } from "../utils/localMode.js";

/**
 * The local mode: the whole app without an account, with the data kept only
 * on this device. The store exposes the same interface as the encrypted
 * archive (`read`, `change`, `watch`, `revision`), so the transaction and
 * planning services work on it unchanged once it is the current archive
 * (see vaultSession.js). Its owner id is `LOCAL_USER_ID`.
 */
const FORMAT = "ducat-local";
const VERSION = 1;
const LOCK_NAME = "ducat-local-store";
const CHANNEL_NAME = "ducat-local-store";
const NOTIFY_DELAY_MS = 30;

const isSnapshot = (value) => Boolean(value)
  && value.format === FORMAT
  && value.version === VERSION
  && Number.isSafeInteger(value.revision)
  && value.records !== null
  && typeof value.records === "object";

const toMaps = (records) => new Map(Object.entries(records).map(([kind, entries]) => [kind, new Map(Object.entries(entries || {}))]));
const toRecords = (byKind) => Object.fromEntries([...byKind].map(([kind, entries]) => [kind, Object.fromEntries(entries)]));

const withLock = (operation) => {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  return locks?.request ? locks.request(LOCK_NAME, operation) : operation();
};

/**
 * Opens the local data. A damaged copy is an error, never an empty store:
 * writing over it would lose what is left. Data protected by a code (see
 * utils/localSeal.js) needs `passcode`, or the data `key` remembered on the
 * device: without either the error has the code `local-locked`, with a wrong
 * code `local-wrong-passcode`, with a key that no longer fits `local-wrong-key`.
 */
export const createLocalStore = async ({ backend = localBackend(), passcode, key } = {}) => {
  let seal = null;
  const unseal = async (sealed) => {
    try {
      return await unsealSnapshot(seal, sealed);
    } catch {
      throw new Error("The local data is damaged");
    }
  };

  let stored = await backend.load();
  if (isSealed(stored)) {
    if (key) seal = await openSealWithKey(stored, key);
    else if (passcode) seal = await openSeal(stored, passcode);
    else throw lockedError();
    stored = await unseal(stored);
  }
  if (stored !== null && !isSnapshot(stored)) throw new Error("The local data is damaged");
  let byKind = toMaps(stored?.records || {});
  let revision = stored?.revision ?? 0;
  let closed = false;
  const watchers = new Set();
  let pending = Promise.resolve();
  let notifyTimer = null;

  const requireOpen = () => { if (closed) throw new Error("Local data is closed"); };
  const run = (operation) => {
    const result = pending.then(() => { requireOpen(); return operation(); });
    pending = result.catch(() => {});
    return result;
  };
  const view = {
    get: (kind, id) => byKind.get(kind)?.get(id),
    list: (kind) => [...(byKind.get(kind)?.values() || [])],
  };
  const notify = () => {
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
      if (closed) return;
      watchers.forEach((reload) => {
        try { reload(); } catch (error) { console.error("Local data listener failed", error); }
      });
    }, NOTIFY_DELAY_MS);
  };
  const adopt = (snapshot) => {
    byKind = toMaps(snapshot?.records || {});
    revision = snapshot?.revision ?? 0;
  };
  // Another tab wrote since this one last read: take its copy. Data deleted
  // in another tab is never written back from the copy held here.
  const catchUp = async () => {
    if (!backend.readRevision) return false;
    const latest = await backend.readRevision();
    if (latest === null && revision > 0) throw new Error("The local data was deleted");
    if (latest === null || latest === revision) return false;
    let snapshot = await backend.load();
    if (isSealed(snapshot)) {
      // Protected in another tab with a key this one does not hold.
      if (!seal) throw lockedError();
      let opened;
      try {
        opened = await unsealSnapshot(seal, snapshot);
      } catch {
        throw lockedError();
      }
      // The code may have changed there: keep its wrapping for the next write.
      seal = { ...seal, header: { salt: snapshot.salt, wrapped: snapshot.wrapped } };
      snapshot = opened;
    } else if (snapshot !== null) {
      // The protection was removed in another tab.
      seal = null;
    }
    if (snapshot !== null && !isSnapshot(snapshot)) throw new Error("The local data is damaged");
    adopt(snapshot);
    return true;
  };

  let channel = null;
  if (typeof BroadcastChannel !== "undefined" && backend.readRevision) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = () => {
      run(catchUp).then((changed) => {
        if (changed) notify();
      }).catch((error) => console.warn("Unable to read the local data changed in another tab", error));
    };
  }

  const persist = async (records, nextRevision, nextSeal) => {
    const snapshot = { format: FORMAT, version: VERSION, revision: nextRevision, records };
    await backend.save(nextSeal ? await sealSnapshot(nextSeal, snapshot) : snapshot);
  };

  // Writes the same records again under a new seal (or none).
  const reseal = (makeSeal) => run(() => withLock(async () => {
    await catchUp();
    requireOpen();
    const nextSeal = await makeSeal();
    const nextRevision = revision + 1;
    await persist(toRecords(byKind), nextRevision, nextSeal);
    requireOpen();
    seal = nextSeal;
    revision = nextRevision;
    channel?.postMessage({ revision });
  }));

  const commit = async (build) => {
    await catchUp();
    requireOpen();
    const { changes = [], result } = build(view) || {};
    if (!changes.length) return result;
    const next = new Map(byKind);
    const copied = new Set();
    for (const { kind, id, value } of changes) {
      if (!copied.has(kind)) {
        next.set(kind, new Map(next.get(kind) || []));
        copied.add(kind);
      }
      if (value === null || value === undefined) next.get(kind).delete(id);
      else next.get(kind).set(id, value);
    }
    const nextRevision = revision + 1;
    await persist(toRecords(next), nextRevision, seal);
    requireOpen();
    byKind = next;
    revision = nextRevision;
    channel?.postMessage({ revision });
    notify();
    return result;
  };

  return {
    uid: LOCAL_USER_ID,
    isLocal: true,
    isOpen: () => !closed,
    revision: () => revision,
    canPair: () => false,
    close() {
      closed = true;
      clearTimeout(notifyTimer);
      watchers.clear();
      channel?.close();
      channel = null;
    },
    read: (select) => run(() => select(view)),
    change: (build) => run(() => withLock(() => commit(build))),
    /** Calls `reload` now and after every change, here or in another tab. */
    watch: (reload) => {
      watchers.add(reload);
      reload();
      return () => watchers.delete(reload);
    },
    /** Counts what the person entered, without the examples. */
    summary: () => run(() => {
      const txMap = byKind.get("transactions");
      let transactions = 0;
      let samples = 0;
      if (txMap) {
        for (const row of txMap.values()) {
          if (isSampleId(row.id)) samples += 1;
          else transactions += 1;
        }
      }
      const budgets = view.get("budgets", "settings") || {};
      let budgetCount = 0;
      for (const value of Object.values(budgets)) {
        if (value > 0) budgetCount += 1;
      }
      return {
        transactions,
        samples,
        recurring: byKind.get("recurring")?.size ?? 0,
        budgets: budgetCount,
        hasPreferences: Boolean(view.get("preferences", "settings")),
      };
    }),
    /** Empties the store, keeping the revision moving forward for open readers. */
    reset: () => run(() => withLock(() => commit(() => ({
      changes: [...byKind].flatMap(([kind, entries]) => [...entries.keys()].map((id) => ({ kind, id, value: null }))),
    })))),
    requestPersistence: () => backend.requestPersistence?.() ?? Promise.resolve(false),
    /** Whether the data on the device is encrypted with a code. */
    isProtected: () => Boolean(seal),
    /** Encrypts the data with `passcode`, or switches to a new code. */
    protect: (nextPasscode) => reseal(() => (seal ? rewrapSeal(seal, nextPasscode) : createSeal(nextPasscode))),
    /** Stores the data without encryption again. */
    unprotect: () => reseal(async () => null),
    /** The data key (base64), to remember it on this device; null without a code. */
    exportKey: () => run(() => (seal ? exportSealKey(seal) : null)),
    /** `value` sealed like the data when it is protected by a code; null otherwise. */
    sealBackup: (value) => run(() => (seal ? sealBackupWith(seal, value) : null)),
    /** Opens a sealed backup with this device's key, or with `passcode`. */
    openBackup: (sealed, passcode) => run(() => openSealedBackup(sealed, { seal, passcode })),
    /** Checks a code against the stored data (throws `local-wrong-passcode`). */
    verifyPasscode: (candidate) => run(async () => {
      const stored = await backend.load();
      if (!isSealed(stored)) return true;
      await openSeal(stored, candidate);
      return true;
    }),
  };
};

let shared = null;

/**
 * The store of this device, opened once and shared by every caller. Data
 * protected by a code opens only with `passcode` (or the remembered `key`);
 * afterwards every caller gets the open store without it.
 */
export const getLocalStore = async ({ passcode, key } = {}) => {
  const current = shared;
  if (current) {
    let store = null;
    try {
      store = await current;
    } catch (error) {
      // A locked attempt in flight: a caller with the code tries again.
      if (!passcode && !key) throw error;
    }
    if (store?.isOpen()) return store;
    if (shared === current) shared = null;
  }
  if (!shared) {
    const opening = createLocalStore({ passcode, key });
    shared = opening;
    opening.catch(() => { if (shared === opening) shared = null; });
  }
  return shared;
};

/** Closes the shared store (its data stays on the device). */
export const releaseLocalStore = async () => {
  const current = shared;
  shared = null;
  if (!current) return;
  try {
    (await current).close();
  } catch {
    // It never opened: nothing to close.
  }
};

/** Whether this device holds local data, without loading it. */
export const hasStoredLocalData = async (backend = localBackend()) => {
  if (backend.readRevision) return (await backend.readRevision()) !== null;
  return (await backend.load()) !== null;
};

/** Values that only make sense while the local data exists. */
const SIDE_KEYS = [BACKUP_SNOOZE_KEY, UNLOCK_FAILURES_KEY, LOCAL_OWNER_KEY];
const SIDE_PREFIXES = [IMPORT_SNOOZE_PREFIX, IMPORT_DECLINED_PREFIX];

const clearLocalSideValues = () => {
  SIDE_KEYS.forEach(removeLocalValue);
  try {
    const keys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && SIDE_PREFIXES.some((prefix) => key.startsWith(prefix))) keys.push(key);
    }
    keys.forEach(removeLocalValue);
  } catch {
    // Storage unavailable: nothing to clean.
  }
};

/**
 * Removes the local data from this device and leaves the local mode, with
 * everything that only made sense while it existed (reminders, attempts,
 * the key remembered for Face ID). Nothing changes when the data cannot be
 * deleted. `onCleared` runs once the data is gone, before the store closes,
 * so the screens stop using it first.
 */
export const deleteLocalData = async ({ onCleared } = {}) => {
  if (supportsWallet()) await walletInbox(LOCAL_USER_ID, { purge: true });
  await localBackend().clear();
  setLocalModeEnabled(false);
  clearLocalSideValues();
  onCleared?.();
  await releaseLocalStore();
  await import("../platform/localKeychain.js")
    .then(({ forgetLocalKey }) => forgetLocalKey())
    .catch(() => {});
  await import("../platform/widget.js")
    .then(({ clearWidgetSnapshot }) => clearWidgetSnapshot())
    .catch(() => {});
};
