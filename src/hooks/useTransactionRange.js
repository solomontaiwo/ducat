import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../context/AuthProvider.jsx";
import { useUnifiedTransactions } from "../context/UnifiedTransactionProvider.jsx";
import { beginSync, endSync, failSync } from "../utils/syncActivity.js";

const CACHE_LIMIT = 16;
const EMPTY = Object.freeze([]);

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

const remember = (cache, key, data) => {
  cache.delete(key);
  cache.set(key, data);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
};

/**
 * The movements of one date range, for every screen that shows a period
 * (overview, analytics, budgets in the profile).
 *
 * - A range already loaded in this session appears at once and refreshes
 *   behind the screen. The cache lives in the account's transaction provider,
 *   so signing out or locking the archive discards it.
 * - With `headStart`, the first look at a range shows the copy saved by the
 *   last launch while the network answers (never over a real answer).
 * - With `trackSync`, only the first look at a range lights the sync bar;
 *   later reloads (live updates) are silent.
 * - Answers that arrive after a newer request are ignored.
 *
 * `loading` is true only while there is nothing correct to show yet.
 * In the demo every movement is local and returned as is.
 */
export const useTransactionRange = ({ startDate, endDate, enabled = true, remember: saveCopy = false, headStart = false, trackSync = false }) => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const {
    isDemo, transactions, fetchAllTransactions, readCachedTransactions, syncOfflineQueue, recentRevision, rangeCache: sharedCache,
  } = useUnifiedTransactions();
  const localCache = useRef(new Map()).current;
  const cache = sharedCache || localCache;
  const uid = currentUser?.uid ?? null;
  const start = startDate?.getTime?.() ?? null;
  const end = endDate?.getTime?.() ?? null;
  const key = enabled && !isDemo && uid && start !== null && end !== null ? `${uid}|${start}|${end}` : null;

  const [result, setResult] = useState(() => ({ key, data: key ? cache.get(key)?.data ?? null : null }));
  const [error, setError] = useState("");
  const requestIdRef = useRef(0);
  const range = useMemo(() => (start === null || end === null ? null : { startDate: new Date(start), endDate: new Date(end) }), [start, end]);

  // Through a ref, so a new `t` never restarts a request.
  const tRef = useRef(t);
  tRef.current = t;
  const describeError = useCallback(
    (failure) => (failure?.code === "permission-denied" ? tRef.current("security.emailVerificationRequired") : tRef.current("error")),
    []
  );

  const store = useCallback((data) => remember(cache, key, { data, settled: true }), [cache, key]);

  useEffect(() => {
    if (!key) return undefined;
    const requestId = ++requestIdRef.current;
    const cached = cache.get(key);
    setError("");
    if (cached) {
      setResult((previous) => (previous.key === key && previous.data === cached.data ? previous : { key, data: cached.data }));
    } else if (headStart) {
      readCachedTransactions?.(range).then((saved) => {
        if (!saved || requestId !== requestIdRef.current) return;
        setResult((previous) => (previous.key === key && previous.data ? previous : { key, data: saved }));
      }).catch(() => {});
    }
    const syncToken = trackSync && !cached?.settled ? beginSync() : null;
    fetchAllTransactions({ ...range, remember: saveCopy }).then((data) => {
      store(data);
      if (syncToken !== null) endSync(syncToken);
      if (requestId === requestIdRef.current) setResult({ key, data });
    }).catch((failure) => {
      if (syncToken !== null) (isOffline() ? endSync : failSync)(syncToken);
      if (requestId !== requestIdRef.current) return;
      setError(describeError(failure));
      setResult((previous) => (previous.key === key && previous.data ? previous : { key, data: EMPTY }));
    });
    return () => { requestIdRef.current += 1; };
    // `transactions` and `recentRevision` change with every live update: reload then.
  }, [key, range, cache, store, fetchAllTransactions, readCachedTransactions, transactions, recentRevision, saveCopy, headStart, trackSync, describeError]);

  /** Pull to refresh: sends queued offline changes, then reloads past every cache. */
  const refresh = useCallback(async () => {
    if (!key) return;
    if (!isOffline()) {
      await syncOfflineQueue?.();
      const { TransactionService } = await import("../services/transactionService.jsx");
      TransactionService.invalidateCache();
    }
    const requestId = ++requestIdRef.current;
    try {
      const data = await fetchAllTransactions({ ...range, forceRefresh: true, remember: saveCopy });
      store(data);
      if (requestId === requestIdRef.current) {
        setResult({ key, data });
        setError("");
      }
    } catch (failure) {
      if (requestId === requestIdRef.current) setError(describeError(failure));
    }
  }, [key, range, syncOfflineQueue, fetchAllTransactions, saveCopy, store, describeError]);

  /** Drops a deleted movement at once, then reloads the range quietly. */
  const removeLocally = useCallback((id) => {
    if (!key) return;
    const requestId = ++requestIdRef.current;
    setResult((previous) => (previous.key === key && previous.data
      ? { key, data: previous.data.filter((item) => item.id !== id) }
      : previous));
    fetchAllTransactions({ ...range, forceRefresh: true, remember: saveCopy }).then((data) => {
      store(data);
      if (requestId === requestIdRef.current) setResult({ key, data });
    }).catch((failure) => {
      if (requestId === requestIdRef.current) setError(describeError(failure));
    });
  }, [key, range, fetchAllTransactions, saveCopy, store, describeError]);

  if (isDemo) {
    return { data: enabled ? transactions : EMPTY, loading: false, error: "", refresh: async () => {}, removeLocally: () => {} };
  }
  if (!key) return { data: EMPTY, loading: false, error: "", refresh, removeLocally };
  const visible = result.key === key ? result.data : cache.get(key)?.data ?? null;
  return { data: visible ?? EMPTY, loading: visible === null, error, refresh, removeLocally };
};
