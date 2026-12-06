import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import { useAuth } from "./AuthProvider.jsx";
import { TransactionProvider, useTransactions } from "./TransactionProvider.jsx";
import { useNotification } from "../utils/notificationUtils.jsx";
import PropTypes from "prop-types";
import { useTranslation } from 'react-i18next';
import { usePendingTransactions } from "../hooks/usePendingTransactions.js";
import { readLocalValue } from "../utils/storage.js";
import { wasLegacyDemoEnabled } from "../utils/legacyDemo.js";
import { currentVault, setCurrentVault } from "../services/vaultSession.js";
import {
  LOCAL_MODE_KEY, LOCAL_USER_ID, LOGOUT_EVENT, claimLocalOwner, isLocalModeEnabled, setLocalModeEnabled,
} from "../utils/localMode.js";
import { isNetworkFailure } from "../utils/networkFailure.js";

const OFFLINE_QUEUE_PREFIX = "ducat-offline-queue:";
const OFFLINE_MUTATIONS_PREFIX = "ducat-offline-mutations:";
const hasStoredOfflineQueue = (userId) => Boolean(
  userId && (currentVault(userId) || readLocalValue(`${OFFLINE_QUEUE_PREFIX}${userId}`) || readLocalValue(`${OFFLINE_MUTATIONS_PREFIX}${userId}`))
);
const isDeviceOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const loadOfflineQueue = () => import("../utils/offlineQueue.js");
const runQueue = async (uid, operation, archive = currentVault(uid)) => {
  if (!archive) return operation();
  const { runVaultQueue } = await import("../services/vaultQueue.js");
  return runVaultQueue(uid, operation, archive);
};

const OFFLINE_RETRY_INTERVAL_MS = 30_000;

const EMPTY_PAGE = Object.freeze({ items: [], nextCursor: null, hasMore: false });

// Shared base for every state in which no transaction source is available
// (booting, unverified account, signed out). Each state overrides only what
// differs, so the contract of the context lives in exactly one place.
// `ownerId` is whose data the screens show: the verified account's id, or
// LOCAL_USER_ID in the local mode (no account, data only on this device).
const INERT_VALUE = Object.freeze({
  transactions: [],
  loading: false,
  addTransaction: async () => false,
  updateTransaction: async () => false,
  deleteTransaction: async () => false,
  fetchAllTransactions: async () => [],
  readCachedTransactions: async () => null,
  getTotalTransactionCount: async () => 0,
  getTransactionTotals: async () => ({ count: 0, incomeMinor: 0, expenseMinor: 0 }),
  getFirstTransactionDate: async () => null,
  fetchTransactionPage: async () => EMPTY_PAGE,
  recentRevision: 0,
  canAddMoreTransactions: false,
  maxTransactions: 0,
  ownerId: null,
  isLocal: false,
  isAuthenticated: false,
  localError: false,
  sampleCount: 0,
  localItemCount: 0,
  localLocked: false,
  localProtected: false,
  // Whether the browser promised to keep the local data (null: not known yet).
  localPersistent: null,
  unlockLocal: async () => false,
  unlockLocalWithKey: async () => false,
  protectLocal: async () => false,
  unprotectLocal: async () => false,
  exportLocalKey: async () => null,
  startLocal: () => false,
  stopLocal: () => {},
  retryLocal: () => {},
  removeSamples: async () => false,
  clearLocalData: async () => false,
  pendingOfflineCount: 0,
  syncingOfflineQueue: false,
  syncOfflineQueue: async () => ({ synced: 0, failed: 0 }),
});

const UnifiedTransactionContext = createContext({ ...INERT_VALUE, loading: true });

// The writes and the few flags most screens need, without the transaction
// list: components reading only these do not re-render when movements change,
// and the functions keep the same identity for the life of the data source.
const ACTION_KEYS = [
  "addTransaction", "updateTransaction", "deleteTransaction", "startLocal", "stopLocal", "retryLocal",
  "removeSamples", "clearLocalData", "syncOfflineQueue", "getTotalTransactionCount",
  "unlockLocal", "unlockLocalWithKey", "protectLocal", "unprotectLocal", "exportLocalKey",
];
const STATUS_KEYS = [
  "loading", "ownerId", "isLocal", "isAuthenticated", "localError", "sampleCount", "localItemCount",
  "localLocked", "localProtected", "localPersistent",
  "canAddMoreTransactions", "maxTransactions", "pendingOfflineCount",
];

const pickStatus = (value) => Object.fromEntries(STATUS_KEYS.map((key) => [key, value[key]]));

const TransactionActionsContext = createContext({ ...pickStatus({ ...INERT_VALUE, loading: true }),
  ...Object.fromEntries(ACTION_KEYS.map((key) => [key, INERT_VALUE[key]])) });

export const useUnifiedTransactions = () => useContext(UnifiedTransactionContext);
export const useTransactionActions = () => useContext(TransactionActionsContext);

/** Publishes `value` on both contexts; the actions call the latest functions. */
const TransactionContexts = ({ value, children }) => {
  const latest = useRef(value);
  useLayoutEffect(() => { latest.current = value; });
  const actions = useMemo(
    () => Object.fromEntries(ACTION_KEYS.map((key) => [key, (...args) => latest.current[key](...args)])),
    []
  );
  const statusKey = STATUS_KEYS.map((key) => String(value[key])).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `statusKey` stands for the status fields.
  const status = useMemo(() => pickStatus(value), [statusKey]);
  const actionsValue = useMemo(() => ({ ...status, ...actions }), [status, actions]);
  return (
    <UnifiedTransactionContext.Provider value={value}>
      <TransactionActionsContext.Provider value={actionsValue}>
        {children}
      </TransactionActionsContext.Provider>
    </UnifiedTransactionContext.Provider>
  );
};

TransactionContexts.propTypes = {
  value: PropTypes.object.isRequired,
  children: PropTypes.node,
};

// Wrapper for the signed-in (Supabase) provider
const AccountTransactionWrapper = ({ children, startLocal, stopLocal }) => {
  const { currentUser } = useAuth();
  const {
    transactions: serverTransactions,
    loading,
    recentRevision: serverRevision,
    fetchAllTransactions: fetchAllServer,
    readCachedTransactions: readCachedServer,
    fetchTransactionPage: fetchPageServer,
    getTotalTransactionCount: getTotalCountServer,
    getTransactionTotals: getTotalsServer,
    getFirstTransactionDate,
  } = useTransactions();
  const [isProcessing, setIsProcessing] = useState(false);
  const [pendingTransactions, setPendingTransactions] = useState([]);
  const [pendingMutations, setPendingMutations] = useState([]);
  const [syncingOfflineQueue, setSyncingOfflineQueue] = useState(false);
  const [offlineSyncFailed, setOfflineSyncFailed] = useState(false);
  const [lastOfflineSync, setLastOfflineSync] = useState(null);
  const [queueRevision, setQueueRevision] = useState(0);
  // Several writes can overlap: only the last one finishing turns the flag off.
  const processingRef = useRef(0);
  const syncingRef = useRef(false);
  const beginProcessing = useCallback(() => {
    processingRef.current += 1;
    setIsProcessing(true);
  }, []);
  const endProcessing = useCallback(() => {
    processingRef.current = Math.max(0, processingRef.current - 1);
    if (processingRef.current === 0) setIsProcessing(false);
  }, []);
  const notification = useNotification();
  const { t } = useTranslation();
  // Movements of the date ranges already shown (see useTransactionRange). It
  // lives as long as this provider: signing out or locking the archive drops it.
  const [rangeCache] = useState(() => new Map());

  useEffect(() => {
    setOfflineSyncFailed(false);
    setLastOfflineSync(null);
  }, [currentUser?.uid]);

  const refreshPending = useCallback(async (uid) => {
    if (!hasStoredOfflineQueue(uid)) {
      setPendingTransactions([]);
      setPendingMutations([]);
      return [];
    }
    const { readOfflineQueue, readOfflineMutations, queuedItemToTransaction } = await loadOfflineQueue();
    const { items, mutations } = await runQueue(uid, (storage) => ({
      items: readOfflineQueue(uid, storage), mutations: readOfflineMutations(uid, storage),
    }));
    const mapped = items.map((item) => queuedItemToTransaction(uid, item));
    setPendingTransactions(mapped);
    setPendingMutations(mutations);
    return items;
  }, []);

  useEffect(() => {
    refreshPending(currentUser?.uid).catch((error) => console.error("Unable to read offline queue", error));
  }, [currentUser?.uid, refreshPending]);

  const { effectiveServerTransactions, transactions, withPending } = usePendingTransactions(
    serverTransactions, pendingTransactions, pendingMutations,
  );
  const recentRevision = serverRevision + queueRevision;

  const fetchAllTransactions = useCallback(async (options = {}) => {
    let remote = [];
    try {
      remote = await fetchAllServer(options);
    } catch (error) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        // Offline: the saved copy of this very range beats the short recent list.
        remote = (await readCachedServer(options).catch(() => null)) ?? serverTransactions;
      } else {
        throw error;
      }
    }
    return withPending(remote, options);
  }, [fetchAllServer, readCachedServer, withPending, serverTransactions]);

  // A head start for screens that would otherwise wait for the network: the
  // saved copy of a range, with the queued offline changes applied. Null when
  // there is none.
  const readCachedTransactions = useCallback(async (options = {}) => {
    const remote = await readCachedServer(options);
    return remote ? withPending(remote, options) : null;
  }, [readCachedServer, withPending]);

  const fetchTransactionPage = useCallback(async (options = {}) => {
    try {
      const page = await fetchPageServer(options);
      if (!pendingTransactions.length && !pendingMutations.length) return page;
      const { applyOfflineMutations, mergePendingTransactions } = await loadOfflineQueue();
      const mutated = applyOfflineMutations(page.items, pendingMutations);
      return {
        ...page,
        items: options.cursor ? mutated : mergePendingTransactions(mutated, pendingTransactions, options),
      };
    } catch (error) {
      if (!isDeviceOffline()) throw error;
      const { buildOfflinePage } = await loadOfflineQueue();
      return buildOfflinePage(effectiveServerTransactions, pendingTransactions, options);
    }
  }, [fetchPageServer, pendingTransactions, pendingMutations, effectiveServerTransactions]);

  const getVaultTotalsWithPending = useCallback(async (options) => {
    const { applyOfflineMutations, computeOfflineTotals } = await loadOfflineQueue();
    const server = await fetchAllServer();
    return computeOfflineTotals(applyOfflineMutations(server, pendingMutations), pendingTransactions, options);
  }, [fetchAllServer, pendingMutations, pendingTransactions]);

  const getTotalTransactionCount = useCallback(async (options = {}) => {
    try {
      if (currentVault(currentUser?.uid) && (pendingTransactions.length || pendingMutations.length)) {
        return (await getVaultTotalsWithPending(options)).count;
      }
      const count = await getTotalCountServer(options);
      if (!pendingTransactions.length && !pendingMutations.length) return count;
      const { mergePendingTotals } = await loadOfflineQueue();
      const deletedCount = pendingMutations.filter((item) => item.op === "delete").length;
      const base = Math.max(0, count - deletedCount);
      return mergePendingTotals({ count: base, incomeMinor: 0, expenseMinor: 0 }, effectiveServerTransactions, pendingTransactions, options).count;
    } catch (error) {
      if (!isDeviceOffline()) throw error;
      const { computeOfflineTotals } = await loadOfflineQueue();
      return computeOfflineTotals(effectiveServerTransactions, pendingTransactions, options).count;
    }
  }, [currentUser?.uid, getVaultTotalsWithPending, getTotalCountServer, pendingTransactions, pendingMutations, effectiveServerTransactions]);

  const getTransactionTotals = useCallback(async (options = {}) => {
    try {
      if (currentVault(currentUser?.uid) && (pendingTransactions.length || pendingMutations.length)) {
        return getVaultTotalsWithPending(options);
      }
      const totals = await getTotalsServer(options);
      if (!pendingTransactions.length && !pendingMutations.length) return totals;
      if (pendingMutations.length) {
        const { computeOfflineTotals } = await loadOfflineQueue();
        return computeOfflineTotals(effectiveServerTransactions, pendingTransactions, options);
      }
      const { mergePendingTotals } = await loadOfflineQueue();
      return mergePendingTotals(totals, effectiveServerTransactions, pendingTransactions, options);
    } catch (error) {
      if (!isDeviceOffline()) throw error;
      const { computeOfflineTotals } = await loadOfflineQueue();
      return computeOfflineTotals(effectiveServerTransactions, pendingTransactions, options);
    }
  }, [currentUser?.uid, getVaultTotalsWithPending, getTotalsServer, pendingTransactions, pendingMutations, effectiveServerTransactions]);

  const syncOfflineQueue = useCallback(async () => {
    if (!currentUser || syncingRef.current || (typeof navigator !== "undefined" && navigator.onLine === false)) {
      return { synced: 0, failed: 0 };
    }
    if (!hasStoredOfflineQueue(currentUser.uid)) {
      setPendingTransactions([]);
      setPendingMutations([]);
      return { synced: 0, failed: 0 };
    }
    const archive = currentVault(currentUser.uid);
    syncingRef.current = true;
    setSyncingOfflineQueue(true);
    setOfflineSyncFailed(false);
    try {
      const [{ flushOfflineQueue, flushOfflineMutations }, { TransactionService }] = await Promise.all([
        loadOfflineQueue(),
        import("../services/transactionService.jsx"),
      ]);
      const addResult = await flushOfflineQueue(
        currentUser.uid,
        (entry) => TransactionService.add(currentUser.uid, entry.payload, { requestId: entry.clientRequestId }),
        (remaining) => {
          setPendingTransactions(remaining);
          setQueueRevision((value) => value + 1);
        },
        (operation) => runQueue(currentUser.uid, operation, archive),
      );
      const mutResult = await flushOfflineMutations(
        currentUser.uid,
        {
          update: (id, patch) => TransactionService.update(id, patch),
          remove: (id) => TransactionService.delete(id),
        },
        (remaining) => {
          setPendingMutations(remaining);
          setQueueRevision((value) => value + 1);
        },
        (operation) => runQueue(currentUser.uid, operation, archive),
      );
      const totalSynced = addResult.synced + mutResult.synced;
      setOfflineSyncFailed(addResult.failed + mutResult.failed > 0);
      if (totalSynced > 0) setLastOfflineSync(Date.now());
      return { synced: totalSynced, failed: addResult.failed + mutResult.failed };
    } catch (error) {
      setOfflineSyncFailed(true);
      throw error;
    } finally {
      syncingRef.current = false;
      setSyncingOfflineQueue(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return undefined;
    if (hasStoredOfflineQueue(currentUser.uid) && (typeof navigator === "undefined" || navigator.onLine !== false)) {
      syncOfflineQueue().catch((error) => console.error("Unable to sync offline queue", error));
    }
    const handleOnline = () => {
      syncOfflineQueue().catch((error) => console.error("Unable to sync offline queue", error));
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [currentUser, syncOfflineQueue]);

  // Changes queued after a failed request while the device looked online get
  // no "online" event: retry when the app comes back to the foreground and
  // periodically while something is waiting.
  const hasPendingChanges = pendingTransactions.length + pendingMutations.length > 0;
  useEffect(() => {
    if (!currentUser || !hasPendingChanges) return undefined;
    const retry = () => {
      if (isDeviceOffline() || document.visibilityState === "hidden") return;
      syncOfflineQueue().catch((error) => console.error("Unable to sync offline queue", error));
    };
    const timer = setInterval(retry, OFFLINE_RETRY_INTERVAL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") retry(); };
    window.addEventListener("focus", retry);
    window.addEventListener("ducat:app-active", retry);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", retry);
      window.removeEventListener("ducat:app-active", retry);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [currentUser, hasPendingChanges, syncOfflineQueue]);

  // Queues a new transaction on the device; it is sent by syncOfflineQueue.
  const queueAdd = useCallback(async (payload, requestId) => {
    try {
      const { enqueueOfflineTransaction } = await loadOfflineQueue();
      const result = await runQueue(currentUser.uid, (storage) => enqueueOfflineTransaction(currentUser.uid, payload, { requestId }, storage));
      if (!result.ok) {
        notification.error(t(result.reason === "queue-full" ? "offline.queueFull" : "notifications.addError"));
        return false;
      }
      setPendingTransactions(result.pending);
      setQueueRevision((value) => value + 1);
      return true;
    } catch (error) {
      console.error("Error queuing offline transaction:", error);
      notification.error(error.issues ? t("validation.invalidTransaction") : t("notifications.addError"));
      return false;
    }
  }, [currentUser, notification, t]);

  // Adds a transaction. Without a connection, or when the request cannot reach
  // the server, it is queued on the device instead of being lost.
  const addTransaction = useCallback(async (transactionData, { silent = false } = {}) => {
    if (!currentUser) return false;
    // The id is fixed before the first attempt: if that attempt did reach the
    // server, the queued replay finds the row instead of duplicating it.
    const { clientRequestId = crypto.randomUUID(), ...payload } = transactionData;

    if (isDeviceOffline()) return queueAdd(payload, clientRequestId);

    beginProcessing();
    try {
      const { TransactionService } = await import("../services/transactionService.jsx");
      await TransactionService.add(currentUser.uid, payload, { requestId: clientRequestId });
      if (!silent) {
        if (import.meta.env.MODE === "mobile") {
          import("../platform/appReview.js")
            .then(({ recordPositiveSaveAndMaybeRequestReview }) => recordPositiveSaveAndMaybeRequestReview())
            .catch(() => {});
        }
      }
      return true;
    } catch (error) {
      if (isNetworkFailure(error)) return queueAdd(payload, clientRequestId);
      console.error("Error adding transaction:", error);
      // Zod validation errors carry English technical messages; show a localized one.
      if (error.issues) {
         notification.error(t('validation.invalidTransaction'));
      } else {
         notification.error(t('notifications.addError'));
      }
      return false;
    } finally {
      endProcessing();
    }
  }, [currentUser, notification, t, beginProcessing, endProcessing, queueAdd]);

  // Bulk insert for CSV imports (single chunked upsert on Supabase).
  const addTransactionsBatch = useCallback(async (items = [], { onProgress } = {}) => {
    if (!currentUser || !items.length) return { imported: 0, failed: [] };
    if (isDeviceOffline()) {
      const failed = [];
      let imported = 0;
      for (const [index, item] of items.entries()) {
        if (await addTransaction(item, { silent: true })) imported += 1;
        else failed.push(item);
        onProgress?.(Math.round(((index + 1) / items.length) * 100));
      }
      return { imported, failed };
    }
    beginProcessing();
    try {
      const { TransactionService } = await import("../services/transactionService.jsx");
      if (typeof TransactionService.addBatch === "function") {
        return await TransactionService.addBatch(currentUser.uid, items, { onProgress });
      }
      const failed = [];
      let imported = 0;
      for (const [index, item] of items.entries()) {
        if (await addTransaction(item, { silent: true })) imported += 1;
        else failed.push(item);
        onProgress?.(Math.round(((index + 1) / items.length) * 100));
      }
      return { imported, failed };
    } finally {
      endProcessing();
    }
  }, [currentUser, addTransaction, beginProcessing, endProcessing]);

  // Updates a transaction (edits local queue in-place if pendingSync, or queues an offline edit)
  const updateTransaction = useCallback(async (transactionId, updatedData, { silent = false } = {}) => {
    if (!currentUser) return false;

    if (pendingTransactions.some((item) => item.id === transactionId)) {
      try {
        const { updateOfflineTransaction } = await loadOfflineQueue();
        const result = await runQueue(currentUser.uid, (storage) => updateOfflineTransaction(currentUser.uid, transactionId, updatedData, storage));
        if (!result.ok) {
          if (!silent) notification.error(t("notifications.updateError"));
          return false;
        }
        setPendingTransactions(result.pending);
        setQueueRevision((value) => value + 1);
        return true;
      } catch (error) {
        console.error("Error updating offline transaction:", error);
        if (!silent) notification.error(error.issues ? t("validation.invalidTransaction") : t("notifications.updateError"));
        return false;
      }
    }

    const queueUpdate = async () => {
      try {
        const { enqueueOfflineUpdate } = await loadOfflineQueue();
        const result = await runQueue(currentUser.uid, (storage) => enqueueOfflineUpdate(currentUser.uid, transactionId, updatedData, storage));
        if (!result.ok) {
          if (!silent) notification.error(t(result.reason === "queue-full" ? "offline.queueFull" : "notifications.updateError"));
          return false;
        }
        setPendingMutations(result.mutations);
        setQueueRevision((value) => value + 1);
        return true;
      } catch (error) {
        console.error("Error queuing offline update:", error);
        if (!silent) notification.error(error.issues ? t("validation.invalidTransaction") : t("notifications.updateError"));
        return false;
      }
    };

    if (isDeviceOffline()) return queueUpdate();

    beginProcessing();
    try {
      const { TransactionService } = await import("../services/transactionService.jsx");
      await TransactionService.update(transactionId, updatedData);
      return true;
    } catch (error) {
      if (isNetworkFailure(error)) return queueUpdate();
      console.error("Error updating transaction:", error);
      if (!silent) notification.error(t('notifications.updateError'));
      return false;
    } finally {
      endProcessing();
    }
  }, [currentUser, pendingTransactions, notification, t, beginProcessing, endProcessing]);

  // Deletes a transaction; `silent` lets the caller show its own (undo) toast.
  const deleteTransaction = useCallback(async (transactionId, { silent = false } = {}) => {
    if (!currentUser) return false;

    if (pendingTransactions.some((item) => item.id === transactionId)) {
      try {
        const { removeOfflineTransactionById } = await loadOfflineQueue();
        const result = await runQueue(currentUser.uid, (storage) => removeOfflineTransactionById(currentUser.uid, transactionId, storage));
        if (!result.removed) return false;
        setPendingTransactions(result.pending);
        setQueueRevision((value) => value + 1);
        return true;
      } catch (error) {
        console.error("Error deleting offline transaction:", error);
        notification.error(t("notifications.deleteError"));
        return false;
      }
    }

    const queueDelete = async () => {
      try {
        const { enqueueOfflineDelete } = await loadOfflineQueue();
        const result = await runQueue(currentUser.uid, (storage) => enqueueOfflineDelete(currentUser.uid, transactionId, storage));
        if (!result.ok) {
          if (!silent) notification.error(t(result.reason === "queue-full" ? "offline.queueFull" : "notifications.deleteError"));
          return false;
        }
        setPendingMutations(result.mutations);
        setQueueRevision((value) => value + 1);
        return true;
      } catch (error) {
        console.error("Error queuing offline delete:", error);
        notification.error(t("notifications.deleteError"));
        return false;
      }
    };

    if (isDeviceOffline()) return queueDelete();

    beginProcessing();
    try {
      const { TransactionService } = await import("../services/transactionService.jsx");
      await TransactionService.delete(transactionId);
      return true;
    } catch (error) {
      if (isNetworkFailure(error)) return queueDelete();
      console.error("Error deleting transaction:", error);
      if (!silent) notification.error(t('notifications.deleteError'));
      return false;
    } finally {
      endProcessing();
    }
  }, [currentUser, pendingTransactions, notification, t, beginProcessing, endProcessing]);

  const value = useMemo(() => ({
    ...INERT_VALUE,
    transactions,
    loading,
    isProcessing,
    addTransaction,
    addTransactionsBatch,
    updateTransaction,
    deleteTransaction,
    fetchAllTransactions, // Expose specifically for analytics
    readCachedTransactions,
    fetchTransactionPage,
    getTotalTransactionCount,
    getTransactionTotals,
    getFirstTransactionDate,
    recentRevision,
    rangeCache,
    canAddMoreTransactions: true,
    maxTransactions: Infinity,
    ownerId: currentUser.uid,
    isAuthenticated: true,
    // Lets the import end the local mode once its data reached the account,
    // and the account deletion continue in it with a copy of the data.
    startLocal,
    stopLocal,
    pendingOfflineCount: pendingTransactions.length + pendingMutations.length,
    syncingOfflineQueue,
    offlineSyncFailed,
    lastOfflineSync,
    syncOfflineQueue,
  }), [
    transactions, loading, isProcessing, addTransaction, addTransactionsBatch, updateTransaction, deleteTransaction,
    fetchAllTransactions, readCachedTransactions, fetchTransactionPage, getTotalTransactionCount, getTransactionTotals,
    getFirstTransactionDate, recentRevision, rangeCache, currentUser.uid, startLocal, stopLocal, pendingTransactions.length, pendingMutations.length, syncingOfflineQueue, offlineSyncFailed, lastOfflineSync, syncOfflineQueue,
  ]);

  return <TransactionContexts value={value}>{children}</TransactionContexts>;
};

const loadTransactionService = () => import("../services/transactionService.jsx").then((module) => module.TransactionService);

/**
 * The local mode: the same readers as an account (TransactionProvider with the
 * local owner id), with writes that go straight to the store on this device.
 * Nothing waits for the network, so there is no offline queue.
 */
// Face ID keeps a copy of the data key on the device (iOS app only): it
// follows the code, and goes away with it.
const syncRememberedKey = async (store) => {
  try {
    const keychain = await import("../platform/localKeychain.js");
    if (!keychain.isLocalBiometricEnabled()) return;
    const key = await store.exportKey();
    if (key) await keychain.rememberLocalKey(key);
    else await keychain.forgetLocalKey();
  } catch (error) {
    console.warn("Unable to update the key remembered for Face ID", error);
  }
};

const LocalTransactionWrapper = ({ children, store, persistent, startLocal, stopLocal, clearLocalData }) => {
  const {
    transactions,
    loading,
    recentRevision,
    fetchAllTransactions,
    readCachedTransactions,
    fetchTransactionPage,
    getTotalTransactionCount,
    getTransactionTotals,
    getFirstTransactionDate,
  } = useTransactions();
  const notification = useNotification();
  const { t } = useTranslation();
  const [rangeCache] = useState(() => new Map());
  const [sampleCount, setSampleCount] = useState(0);
  // Movements and recurring items the person entered: the backup reminder
  // waits for something worth saving.
  const [localItemCount, setLocalItemCount] = useState(0);
  const [localProtected, setLocalProtected] = useState(() => store.isProtected());

  useEffect(() => {
    let active = true;
    store.summary().then((summary) => {
      if (!active) return;
      setSampleCount(summary.samples);
      setLocalItemCount(summary.transactions + summary.recurring);
    }).catch(() => {});
    return () => { active = false; };
  }, [store, recentRevision]);

  const addTransaction = useCallback(async (transactionData, { silent = false } = {}) => {
    const { clientRequestId = crypto.randomUUID(), ...payload } = transactionData;
    try {
      const TransactionService = await loadTransactionService();
      await TransactionService.add(LOCAL_USER_ID, payload, { requestId: clientRequestId });
      if (!silent && import.meta.env.MODE === "mobile") {
        import("../platform/appReview.js")
          .then(({ recordPositiveSaveAndMaybeRequestReview }) => recordPositiveSaveAndMaybeRequestReview())
          .catch(() => {});
      }
      return true;
    } catch (error) {
      console.error("Error adding a local transaction:", error);
      notification.error(error.issues ? t("validation.invalidTransaction") : t("local.saveError"));
      return false;
    }
  }, [notification, t]);

  const addTransactionsBatch = useCallback(async (items = [], { onProgress } = {}) => {
    if (!items.length) return { imported: 0, duplicates: 0, failed: [] };
    const TransactionService = await loadTransactionService();
    return TransactionService.addBatch(LOCAL_USER_ID, items, { onProgress });
  }, []);

  const updateTransaction = useCallback(async (transactionId, updatedData, { silent = false } = {}) => {
    try {
      const TransactionService = await loadTransactionService();
      await TransactionService.update(transactionId, updatedData);
      return true;
    } catch (error) {
      console.error("Error updating a local transaction:", error);
      if (!silent) notification.error(error.issues ? t("validation.invalidTransaction") : t("notifications.updateError"));
      return false;
    }
  }, [notification, t]);

  const deleteTransaction = useCallback(async (transactionId, { silent = false } = {}) => {
    try {
      const TransactionService = await loadTransactionService();
      await TransactionService.delete(transactionId);
      return true;
    } catch (error) {
      // Already gone (a double tap, or another tab): nothing left to do.
      if (error?.code === "permission-denied") return true;
      console.error("Error deleting a local transaction:", error);
      if (!silent) notification.error(t("notifications.deleteError"));
      return false;
    }
  }, [notification, t]);

  const removeSamples = useCallback(async () => {
    try {
      const { removeSamples: remove } = await import("../services/localData.js");
      await remove(store);
      return true;
    } catch (error) {
      console.error("Unable to remove the examples", error);
      notification.error(t("local.saveError"));
      return false;
    }
  }, [store, notification, t]);

  // The code that encrypts the data on this device. Changing or removing it
  // asks for the current one first.
  const protectLocal = useCallback(async (passcode, currentPasscode) => {
    if (store.isProtected()) await store.verifyPasscode(currentPasscode);
    await store.protect(passcode);
    setLocalProtected(store.isProtected());
    await syncRememberedKey(store);
    return true;
  }, [store]);

  const unprotectLocal = useCallback(async (currentPasscode) => {
    await store.verifyPasscode(currentPasscode);
    await store.unprotect();
    setLocalProtected(store.isProtected());
    await syncRememberedKey(store);
    return true;
  }, [store]);

  const exportLocalKey = useCallback(() => store.exportKey(), [store]);

  // Another tab may have added or removed the code.
  useEffect(() => { setLocalProtected(store.isProtected()); }, [store, recentRevision]);

  const value = useMemo(() => ({
    ...INERT_VALUE,
    transactions,
    loading,
    addTransaction,
    addTransactionsBatch,
    updateTransaction,
    deleteTransaction,
    fetchAllTransactions,
    readCachedTransactions,
    fetchTransactionPage,
    getTotalTransactionCount,
    getTransactionTotals,
    getFirstTransactionDate,
    recentRevision,
    rangeCache,
    canAddMoreTransactions: true,
    maxTransactions: Infinity,
    ownerId: LOCAL_USER_ID,
    isLocal: true,
    sampleCount,
    localItemCount,
    localProtected,
    localPersistent: persistent,
    protectLocal,
    unprotectLocal,
    exportLocalKey,
    startLocal,
    stopLocal,
    removeSamples,
    clearLocalData,
  }), [
    transactions, loading, addTransaction, addTransactionsBatch, updateTransaction, deleteTransaction,
    fetchAllTransactions, readCachedTransactions, fetchTransactionPage, getTotalTransactionCount, getTransactionTotals,
    getFirstTransactionDate, recentRevision, rangeCache, sampleCount, localItemCount, localProtected, persistent,
    protectLocal, unprotectLocal, exportLocalKey, startLocal, stopLocal, removeSamples, clearLocalData,
  ]);

  return <TransactionContexts value={value}>{children}</TransactionContexts>;
};

/**
 * Opens the local store while `active`, converts the data of the old demo,
 * adds the examples when asked, and makes the store the current archive so
 * the services read and write it.
 */
const useLocalStore = (active, seedRequested, onSeeded) => {
  const [state, setState] = useState({ store: null, error: false, locked: false });
  const [persistent, setPersistent] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const seedRef = useRef(seedRequested);
  seedRef.current = seedRequested;
  const onSeededRef = useRef(onSeeded);
  onSeededRef.current = onSeeded;
  const { t } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!active) {
      setState((current) => (current.store || current.error || current.locked ? { store: null, error: false, locked: false } : current));
      return undefined;
    }
    let cancelled = false;
    let opened = null;
    (async () => {
      const { getLocalStore } = await import("../services/localStore.js");
      const store = await getLocalStore();
      const { migrateLegacyDemo, seedSamples } = await import("../services/localData.js");
      await migrateLegacyDemo(store);
      if (seedRef.current) {
        await seedSamples(store, tRef.current);
        onSeededRef.current?.();
      }
      // Without the browser's promise the data can be evicted: the backup
      // reminder then asks more often (see LocalModeNotices).
      store.requestPersistence()
        .then((granted) => { if (!cancelled) setPersistent(Boolean(granted)); })
        .catch(() => { if (!cancelled) setPersistent(false); });
      if (cancelled) return;
      opened = store;
      setCurrentVault(store);
      setState({ store, error: false, locked: false });
    })().catch((error) => {
      if (cancelled) return;
      // Protected by a code: the unlock screen asks for it.
      if (error?.code === "local-locked") {
        setState({ store: null, error: false, locked: true });
        return;
      }
      console.error("Unable to open the local data", error);
      setState({ store: null, error: true, locked: false });
    });
    return () => {
      cancelled = true;
      if (opened && currentVault(LOCAL_USER_ID) === opened) setCurrentVault(null);
    };
  }, [active, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  // Opens the protected data with its code; a wrong code throws
  // `local-wrong-passcode`. The shared store then opens for everyone.
  const unlock = useCallback(async (passcode) => {
    const { getLocalStore } = await import("../services/localStore.js");
    await getLocalStore({ passcode });
    setAttempt((value) => value + 1);
    return true;
  }, []);
  // The same with the data key remembered for Face ID; one that no longer
  // fits throws `local-wrong-key`.
  const unlockWithKey = useCallback(async (key) => {
    const { getLocalStore } = await import("../services/localStore.js");
    await getLocalStore({ key });
    setAttempt((value) => value + 1);
    return true;
  }, []);
  return { ...state, persistent, retry, unlock, unlockWithKey };
};

// Main unified provider
export const UnifiedTransactionProvider = ({ children }) => {
  const { currentUser, loading: authLoading } = useAuth();
  const [wasReady, setWasReady] = useState(() => !authLoading);
  const isReady = wasReady || !authLoading;
  const [localEnabled, setLocalEnabled] = useState(() => isLocalModeEnabled() || wasLegacyDemoEnabled());
  const [seedRequested, setSeedRequested] = useState(false);

  // `seed: false` skips the example movements, for a store the onboarding has
  // already filled with the visitor's own numbers.
  const startLocal = useCallback((options) => {
    setLocalModeEnabled(true);
    setLocalEnabled(true);
    setSeedRequested(options?.seed !== false);
    return true;
  }, []);

  const stopLocal = useCallback(() => {
    setLocalModeEnabled(false);
    setLocalEnabled(false);
    setSeedRequested(false);
  }, []);

  // Removes every local movement, rule and setting from this device. The
  // local mode ends only once the data is gone: after a failure it stays open.
  const clearLocalData = useCallback(async () => {
    try {
      const { deleteLocalData } = await import("../services/localStore.js");
      await deleteLocalData({ onCleared: stopLocal });
      return true;
    } catch (error) {
      console.error("Unable to delete the local data", error);
      return false;
    }
  }, [stopLocal]);

  useEffect(() => {
    window.addEventListener(LOGOUT_EVENT, stopLocal);
    return () => window.removeEventListener(LOGOUT_EVENT, stopLocal);
  }, [stopLocal]);

  // The local mode ended in another tab (data deleted, or moved into an account).
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== LOCAL_MODE_KEY && event.key !== null) return;
      if (isLocalModeEnabled()) return;
      setLocalEnabled(false);
      setSeedRequested(false);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    // Remember once authentication has completed so later refreshes do not reset it.
    if (!authLoading && !wasReady) {
      setWasReady(true);
    }
  }, [authLoading, wasReady]);

  // The local mode is for whoever has no verified account on this device:
  // signed out, or signed up and waiting for the confirmation email (there is
  // no session yet, so nothing can reach the account until they sign in).
  const localActive = isReady && localEnabled && (!currentUser || Boolean(currentUser.pending));
  const local = useLocalStore(localActive, seedRequested, () => setSeedRequested(false));

  // The data entered here belongs to whoever is confirming a sign-up from the
  // local mode, or signs in from it: the offer to move it is addressed to them.
  const claimEmail = currentUser?.email;
  const claimPending = Boolean(currentUser?.pending);
  const claimVerified = Boolean(currentUser?.emailVerified);
  useEffect(() => {
    if (!localEnabled || !claimEmail) return;
    if (claimPending) claimLocalOwner(claimEmail, { replace: true });
    else if (claimVerified) claimLocalOwner(claimEmail);
  }, [localEnabled, claimEmail, claimPending, claimVerified]);

  const hasUser = Boolean(currentUser);
  const inertValue = useMemo(() => {
    const base = { ...INERT_VALUE, startLocal, stopLocal, clearLocalData };
    if (!isReady) return { ...base, loading: true };
    if (localActive) {
      if (local.locked) {
        return {
          ...base, isLocal: true, localLocked: true, localProtected: true, unlockLocal: local.unlock, unlockLocalWithKey: local.unlockWithKey,
        };
      }
      return local.error
        ? { ...base, isLocal: true, localError: true, retryLocal: local.retry }
        : { ...base, isLocal: true, loading: true };
    }
    // Signed in but unverified: row level security would deny every read, so no
    // listener is opened and the UI sees an empty, authenticated state.
    if (hasUser) return { ...base, isAuthenticated: true };
    return base;
  }, [isReady, localActive, local.locked, local.unlock, local.unlockWithKey, local.error, local.retry, hasUser, startLocal, stopLocal, clearLocalData]);

  if (isReady && currentUser?.emailVerified) {
    return (
      <TransactionProvider>
        <AccountTransactionWrapper startLocal={startLocal} stopLocal={stopLocal}>
          {children}
        </AccountTransactionWrapper>
      </TransactionProvider>
    );
  }

  if (localActive && local.store) {
    return (
      <TransactionProvider userId={LOCAL_USER_ID}>
        <LocalTransactionWrapper
          store={local.store}
          persistent={local.persistent}
          startLocal={startLocal}
          stopLocal={stopLocal}
          clearLocalData={clearLocalData}
        >
          {children}
        </LocalTransactionWrapper>
      </TransactionProvider>
    );
  }

  return <TransactionContexts value={inertValue}>{children}</TransactionContexts>;
};

AccountTransactionWrapper.propTypes = {
  children: PropTypes.node.isRequired,
  startLocal: PropTypes.func.isRequired,
  stopLocal: PropTypes.func.isRequired,
};

LocalTransactionWrapper.propTypes = {
  children: PropTypes.node.isRequired,
  store: PropTypes.object.isRequired,
  persistent: PropTypes.bool,
  startLocal: PropTypes.func.isRequired,
  stopLocal: PropTypes.func.isRequired,
  clearLocalData: PropTypes.func.isRequired,
};

UnifiedTransactionProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default UnifiedTransactionProvider;
