import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import formatCurrency from "../utils/formatCurrency.jsx";
import { computeDailyAllowance } from "../utils/projection.js";
import { upcomingOccurrences } from "../utils/recurrence.js";
import { isMobile } from "../platform/index.js";
import { buildWidgetSnapshot, updateWidgetSnapshot } from "../platform/widget.js";

const WRITE_DELAY_MS = 800;

/**
 * Keeps the iOS widget's summary of the current month in step with the
 * overview. Runs only in the iOS app, only for the current month and only
 * once the month is fully loaded; the same summary is never written twice.
 */
export const useWidgetSync = ({
  enabled,
  stats,
  projection,
  recurring,
  todayKey,
  startDate,
  endDate,
  hideAmounts,
  monthLabel,
}) => {
  const { t, i18n } = useTranslation();
  const lastWritten = useRef("");

  useEffect(() => {
    if (!enabled || !stats || !isMobile()) return undefined;
    const balance = stats.balance || 0;
    const { daysLeft } = computeDailyAllowance({ startDate, endDate });
    const due = upcomingOccurrences(recurring, todayKey, daysLeft - 1);
    const allowance = computeDailyAllowance({ balance, projection, due, startDate, endDate });
    const snapshot = buildWidgetSnapshot({
      balance,
      spent: stats.totalExpense || 0,
      spendable: allowance?.spendable ?? null,
      endDate,
      today: new Date(),
      hidden: hideAmounts,
      monthLabel,
      format: (value) => formatCurrency(value),
      t,
    });
    // updatedAt changes on every render: compare what the widget shows.
    const key = JSON.stringify({ ...snapshot, updatedAt: undefined });
    if (key === lastWritten.current) return undefined;
    const timer = window.setTimeout(() => {
      updateWidgetSnapshot(snapshot).then((written) => {
        if (written) lastWritten.current = key;
      });
    }, WRITE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // i18n.language: labels follow the app language.
  }, [enabled, stats, projection, recurring, todayKey, startDate, endDate, hideAmounts, monthLabel, t, i18n.language]);
};
