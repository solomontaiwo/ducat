import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MIN_SEARCH_LENGTH } from "../utils/transactionSearch.js";

const EMPTY = [];

export const useTransactionHistory = ({
  searchTerm, userId, recentRevision, removedIds, startDate, endDate, reloadKey, fetchAllTransactions, setLoadError, t,
}) => {
  const globalSearch = searchTerm.trim().length >= MIN_SEARCH_LENGTH;
  const from = globalSearch ? null : startDate;
  const to = globalSearch ? null : endDate;
  const scope = JSON.stringify([userId, from?.getTime(), to?.getTime()]);
  const [snapshot, setSnapshot] = useState(null);
  const lastReload = useRef(reloadKey);
  const [pending, setPending] = useState(false);
  const current = snapshot?.scope === scope ? snapshot : null;
  const rows = current?.rows ?? EMPTY;
  const visibleTransactions = useMemo(
    () => removedIds.size ? rows.filter((item) => !removedIds.has(item.id)) : rows,
    [rows, removedIds],
  );
  const setHistoryIndex = useCallback((update) => {
    setSnapshot((prev) => prev?.scope === scope ? { ...prev, rows: update(prev.rows) } : prev);
  }, [scope]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setPending(true);
    setLoadError("");
    const forceRefresh = lastReload.current !== reloadKey;
    lastReload.current = reloadKey;
    fetchAllTransactions({ startDate: from, endDate: to, remember: Boolean(from && to), forceRefresh })
      .then((data) => {
        if (!cancelled) setSnapshot({ scope, rows: data, partial: Boolean(data.partial) });
      })
      .catch(() => { if (!cancelled) setLoadError(t("transactions.loadError")); })
      .finally(() => { if (!cancelled) setPending(false); });
    return () => { cancelled = true; };
  }, [userId, scope, from, to, recentRevision, reloadKey, fetchAllTransactions, setLoadError, t]);

  return {
    visibleTransactions, resultsReady: Boolean(current), partial: Boolean(current?.partial),
    pending, setHistoryIndex,
  };
};
