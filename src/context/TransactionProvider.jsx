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

export const TransactionProvider = ({ children }) => {
  const { currentUser } = useAuth();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [recentRevision, setRecentRevision] = useState(0);

  // Fetch recent transactions for the UI (limit 50)
  useEffect(() => {
    if (!currentUser) {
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
      unsubscribe = TransactionService.subscribeToRecent(currentUser.uid, 50,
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
  }, [currentUser]);

  // Expose a way to fetch all transactions for analytics if needed
  const fetchAllTransactions = useCallback(async (options = {}) => {
    if (!currentUser) return [];
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.fetchAll(currentUser.uid, options);
  }, [currentUser]);

  // The copy of a range saved by the last launch, if any (see TransactionService.readRangeCopy).
  const readCachedTransactions = useCallback(async (options = {}) => {
    if (!currentUser) return null;
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.readRangeCopy(currentUser.uid, options);
  }, [currentUser]);

  const getTotalTransactionCount = useCallback(async (options = {}) => {
    if (!currentUser) return 0;
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.getTotalCount(currentUser.uid, options);
  }, [currentUser]);

  const getTransactionTotals = useCallback(async (options = {}) => {
    if (!currentUser) return EMPTY_TOTALS;
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.getTotals(currentUser.uid, options);
  }, [currentUser]);

  const getFirstTransactionDate = useCallback(async () => {
    if (!currentUser) return null;
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.getFirstDate(currentUser.uid);
  }, [currentUser]);

  const fetchTransactionPage = useCallback(async (options = {}) => {
    if (!currentUser) return { items: [], nextCursor: null, hasMore: false };
    const { TransactionService } = await import("../services/transactionService.jsx");
    return TransactionService.fetchPage(currentUser.uid, options);
  }, [currentUser]);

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
};
