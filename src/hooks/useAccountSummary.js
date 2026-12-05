import { useEffect, useMemo, useState } from "react";
import { differenceInCalendarMonths } from "date-fns";
import { useUnifiedTransactions } from "../context/UnifiedTransactionProvider.jsx";
import { usePlanning } from "../context/PlanningProvider.jsx";
import { currentVault } from "../services/vaultSession.js";
import { readOffline, writeOffline } from "../utils/offlineCache.js";
import { minorToMajor } from "../utils/money.js";
import { calculateStats } from "../utils/statsUtils.jsx";
import { budgetRows } from "../utils/budgets.js";
import { cycleMonthFor, cycleRange } from "../utils/monthCycle.js";
import { useTransactionRange } from "./useTransactionRange.js";

const readCachedSummary = (uid) => {
  if (!uid || currentVault(uid)) return null;
  const cached = readOffline(`account-summary:${uid}`);
  if (!cached || typeof cached.count !== "number") return null;
  return {
    count: cached.count,
    months: cached.months || 0,
    firstDate: cached.firstDate ? new Date(cached.firstDate) : null,
    averageSaving: cached.averageSaving || 0,
  };
};

/** Movements, months tracked and average monthly saving across the whole history. */
export const useAccountSummary = () => {
  const { ownerId, getTotalTransactionCount, getTransactionTotals, getFirstTransactionDate, recentRevision } = useUnifiedTransactions();
  const uid = ownerId ?? null;
  const [summary, setSummary] = useState(() => readCachedSummary(uid));

  useEffect(() => {
    let cancelled = false;
    if (uid) {
      const cached = readCachedSummary(uid);
      if (cached) setSummary((previous) => previous ?? cached);
    }
    const load = async () => {
      try {
        if (!uid) return;
        const [totals, firstDate] = await Promise.all([getTransactionTotals({}), getFirstTransactionDate()]);
        const { count, incomeMinor, expenseMinor } = totals;
        const months = firstDate ? Math.max(1, differenceInCalendarMonths(new Date(), firstDate) + 1) : 0;
        const next = { count, months, firstDate, averageSaving: months ? minorToMajor(Math.round((incomeMinor - expenseMinor) / months)) : 0 };
        if (!currentVault(uid)) {
          writeOffline(`account-summary:${uid}`, {
            count: next.count,
            months: next.months,
            firstDate: next.firstDate ? next.firstDate.toISOString() : null,
            averageSaving: next.averageSaving,
          });
        }
        if (!cancelled) {
          setSummary(next);
        }
      } catch (error) {
        console.error("Unable to load the account summary", error);
        if (!cancelled) setSummary((previous) => previous ?? null);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [uid, getTotalTransactionCount, getTransactionTotals, getFirstTransactionDate, recentRevision]);

  return summary;
};

/** "2 su 4 sotto controllo" for the current cycle (the overview's month, already loaded). */
export const useBudgetStatus = () => {
  const { budgets, preferences } = usePlanning();
  const hasBudgets = Object.values(budgets).some((value) => value > 0);
  const startDay = preferences.monthStartDay || 1;
  const { startDate, endDate } = cycleRange(cycleMonthFor(new Date(), startDay), startDay);
  const { data } = useTransactionRange({ startDate, endDate, enabled: hasBudgets, headStart: true });
  return useMemo(
    () => (hasBudgets ? budgetRows(budgets, calculateStats(data, startDate, endDate).categoryBreakdown) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasBudgets, budgets, data, startDate.getTime(), endDate.getTime()]
  );
};
