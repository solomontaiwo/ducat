import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
} from "react";
  import { useAuth } from "./AuthProvider";
  import { beginSync, endSync, failSync } from "../utils/syncActivity.js";
  import PropTypes from "prop-types";
  
  const TransactionContext = createContext();
const EMPTY_TOTALS = Object.freeze({ count: 0, incomeMinor: 0, expenseMinor: 0 });
export const useTransactions = () => useContext(TransactionContext);

/**
 * The recent movements and the readers of one owner: the signed-in account,
 * or `userId` when given (the local mode, see services/localStore.js).
 */
/** How many recent movements stay subscribed; offline, a longer range may need more. */
export const RECENT_LIMIT = 50;

export const TransactionProvider = ({ children, userId }) => {
  const { currentUser } = useAuth();
  const uid = userId ?? currentUser?.uid ?? null;
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [recentRevision, setRecentRevision] = useState(0);

  // Fetch recent transactions for the UI (limit 50)
  useEffect(() => {
    if (!uid) {
      setLoading(false);
      setTransactions([]);
      return;
    }

    setLoading(true);
    
    // Use service to subscribe to recent transactions
    let unsubscribe = () => {};
    let cancelled = false;
    // The saved copy appears first; the bar tells that fresh rows are on the way.
    let syncToken = beginSync();
    const settle = (failed) => {
      if (syncToken === null) return;
      (failed ? failSync : endSync)(syncToken);
      syncToken = null;
    };
    import("../services/transactionService.jsx").then(({ TransactionService }) => {
      if (cancelled) return;
      unsubscribe = TransactionService.subscribeToRecent(uid, RECENT_LIMIT,
        (data, _unused, meta) => {
          setTransactions(data);
          setRecentRevision((revision) => revision + 1);
          setLoading(false);
          // A saved copy keeps the bar going; the answer from the server (or a failed one) ends it.
          if (!meta || meta.fresh) settle(false);
          else if (meta.failed) settle(true);
          else if (typeof navigator !== "undefined" && navigator.onLine === false) settle(false);
        },
        (error) => { console.error("Error fetching transactions:", error); setLoading(false); settle(true); }
      );
    }).catch((error) => { console.error("Error loading transaction service:", error); setLoading(false); settle(true); });

    return () => { cancelled = true; unsubscribe(); settle(false); };
  }, [uid]);

  // Expose a way to fetch all transactions for analytics if needed
  const fetchAllTransactions = useCallback(async (options = {}) => {
    if (!uid) return [];
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.fetchAll(uid, options);
  }, [uid]);

  // The copy of a range saved by the last launch, if any (see TransactionService.readRangeCopy).
  const readCachedTransactions = useCallback(async (options = {}) => {
    if (!uid) return null;
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.readRangeCopy(uid, options);
  }, [uid]);

  const getTotalTransactionCount = useCallback(async (options = {}) => {
    if (!uid) return 0;
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.getTotalCount(uid, options);
  }, [uid]);

  const getTransactionTotals = useCallback(async (options = {}) => {
    if (!uid) return EMPTY_TOTALS;
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.getTotals(uid, options);
  }, [uid]);

  const getFirstTransactionDate = useCallback(async () => {
    if (!uid) return null;
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.getFirstDate(uid);
  }, [uid]);

  const fetchTransactionPage = useCallback(async (options = {}) => {
    if (!uid) return { items: [], nextCursor: null, hasMore: false };
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.fetchPage(uid, options);
  }, [uid]);

  const value = useMemo(
    () => ({ transactions, loading, recentRevision, fetchAllTransactions, readCachedTransactions, fetchTransactionPage, getTotalTransactionCount, getTransactionTotals, getFirstTransactionDate }),
    [transactions, loading, recentRevision, fetchAllTransactions, readCachedTransactions, fetchTransactionPage, getTotalTransactionCount, getTransactionTotals, getFirstTransactionDate]
  );

  return (
    <TransactionContext.Provider value={value}>
      {children}
    </TransactionContext.Provider>
  );
};

TransactionProvider.propTypes = {
  children: PropTypes.node.isRequired,
  userId: PropTypes.string,
};
