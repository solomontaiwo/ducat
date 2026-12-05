import { localBackend } from "../utils/localArchive.js";
import { LOCAL_USER_ID, isSampleId, setLocalModeEnabled } from "../utils/localMode.js";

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
 * writing over it would lose what is left.
 */
export const createLocalStore = async ({ backend = localBackend() } = {}) => {
  const stored = await backend.load();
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
    const snapshot = await backend.load();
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
    await backend.save({ format: FORMAT, version: VERSION, revision: nextRevision, records: toRecords(next) });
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
      const transactions = view.list("transactions");
      const budgets = view.get("budgets", "settings") || {};
      return {
        transactions: transactions.filter((row) => !isSampleId(row.id)).length,
        samples: transactions.filter((row) => isSampleId(row.id)).length,
        recurring: view.list("recurring").length,
        budgets: Object.values(budgets).filter((value) => value > 0).length,
        hasPreferences: Boolean(view.get("preferences", "settings")),
      };
    }),
    /** Empties the store, keeping the revision moving forward for open readers. */
    reset: () => run(() => withLock(() => commit(() => ({
      changes: [...byKind].flatMap(([kind, entries]) => [...entries.keys()].map((id) => ({ kind, id, value: null }))),
    })))),
    requestPersistence: () => backend.requestPersistence?.() ?? Promise.resolve(false),
  };
};

let shared = null;

/** The store of this device, opened once and shared by every caller. */
export const getLocalStore = async () => {
  const current = shared;
  if (current) {
    const store = await current;
    if (store.isOpen()) return store;
    if (shared === current) shared = null;
  }
  if (!shared) {
    const opening = createLocalStore();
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

/** Removes the local data from this device and leaves the local mode. */
export const deleteLocalData = async () => {
  await releaseLocalStore();
  await localBackend().clear();
  setLocalModeEnabled(false);
};
