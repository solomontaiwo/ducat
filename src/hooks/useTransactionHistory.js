import { useEffect, useMemo, useState } from "react";
import { mergeTransactions, MIN_SEARCH_LENGTH } from "../utils/transactionSearch.js";

export const useTransactionHistory = ({
  searchTerm, isDemo, userId, recentRevision, transactions, visibleTransactions,
  removedIds, startDate, endDate, reloadKey, fetchAllTransactions, setLoadError, t,
}) => {
  const [historyIndex, setHistoryIndex] = useState(null);
  const [historyRevision, setHistoryRevision] = useState(null);
  const [historyScope, setHistoryScope] = useState(null);
  const [historyOwner, setHistoryOwner] = useState(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const hasSearch = Boolean(searchTerm.trim());
  const isSearching = searchTerm.trim().length >= MIN_SEARCH_LENGTH;
  const searchScope = isSearching ? "history" : `${startDate?.getTime() ?? "start"}:${endDate?.getTime() ?? "end"}`;
  const historyReady = historyOwner === userId && historyRevision === recentRevision && historyScope === searchScope;
  const searchSource = useMemo(() => {
    if (isDemo) return visibleTransactions;
    return mergeTransactions(historyOwner === userId && historyRevision === recentRevision ? historyIndex || [] : [], transactions, removedIds);
  }, [isDemo, visibleTransactions, historyIndex, historyOwner, userId, historyRevision, recentRevision, transactions, removedIds]);

  useEffect(() => {
    if (!hasSearch || isDemo || !userId) {
      setIsLoadingHistory(false);
      return undefined;
    }
    if (historyIndex && historyReady) {
      setIsLoadingHistory(false);
      return undefined;
    }
    let cancelled = false;
    setIsLoadingHistory(true);
    setLoadError("");
    fetchAllTransactions({ forceRefresh: true, ...(!isSearching && { startDate, endDate }) })
      .then((data) => {
        if (!cancelled) {
          setHistoryIndex(data);
          setHistoryScope(searchScope);
          setHistoryOwner(userId);
          setHistoryRevision(recentRevision);
          setIsLoadingHistory(false);
        }
      })
      .catch(() => { if (!cancelled) setLoadError(t("transactions.loadError")); })
      .finally(() => { if (!cancelled) setIsLoadingHistory(false); });
    return () => { cancelled = true; };
  }, [hasSearch, isSearching, isDemo, userId, historyIndex, historyReady, searchScope, startDate, endDate, recentRevision, reloadKey, fetchAllTransactions, setLoadError, t]);

  return { searchSource, historyReady, isLoadingHistory, setHistoryIndex };
};
