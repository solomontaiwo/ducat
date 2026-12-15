import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { addDays, format as formatDate } from "date-fns";
import formatCurrency, { formatCompactCurrency } from "../utils/formatCurrency.jsx";
import { computeDailyAllowance } from "../utils/projection.js";
import { upcomingOccurrences } from "../utils/recurrence.js";
import { budgetRows } from "../utils/budgets.js";
import { dateKeyToDate, localDateKey } from "../utils/dateUtils.js";
import { dateLocale, datePattern, withoutMonthDot } from "../utils/dateLocale.js";
import { isMobile } from "../platform/index.js";
import {
  WIDGET_UPCOMING_DAYS,
  buildWidgetSnapshot,
  dailyExpenses,
  updateWidgetSnapshot,
  widgetOccurrences,
} from "../platform/widget.js";

const WRITE_DELAY_MS = 800;
const EMPTY = Object.freeze([]);

/**
 * Keeps the iOS widgets' summary of the current month in step with the
 * overview. Runs only in the iOS app, only for the current month and only
 * once the month is fully loaded; the same summary is never written twice.
 */
export const useWidgetSync = ({
  enabled,
  stats,
  projection,
  recurring,
  budgets,
  goals = EMPTY,
  transactions = EMPTY,
  comparison = null,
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
    const language = i18n.language;
    const locale = dateLocale(language);
    const balance = stats.balance || 0;
    const { daysLeft } = computeDailyAllowance({ startDate, endDate });
    const due = upcomingOccurrences(recurring, todayKey, daysLeft - 1);
    const allowance = computeDailyAllowance({ balance, projection, due, startDate, endDate });
    const untilKey = localDateKey(addDays(dateKeyToDate(todayKey), WIDGET_UPCOMING_DAYS));
    const categoryLabel = (category) => t(`categories.${category}`, { defaultValue: category });
    const snapshot = buildWidgetSnapshot({
      balance,
      spent: stats.totalExpense || 0,
      income: stats.totalIncome || 0,
      spendable: allowance?.spendable ?? null,
      startDate,
      endDate,
      today: new Date(),
      hidden: hideAmounts,
      monthLabel,
      daily: dailyExpenses(transactions, startDate, todayKey),
      comparison: comparison ? t(`dashboard.compare.${comparison.direction}`, { pct: comparison.pct, ref: comparison.ref }) : null,
      upcoming: widgetOccurrences(recurring, todayKey, untilKey),
      budgets: budgetRows(budgets || {}, stats.categoryBreakdown || {}, categoryLabel),
      goals,
      format: (value) => formatCurrency(value),
      formatShort: (value) => formatCompactCurrency(value, language),
      formatDay: (dateKey) => withoutMonthDot(formatDate(dateKeyToDate(dateKey), `EEE ${datePattern(language, "shortDay")}`, { locale })),
      formatMonth: (dateKey) => withoutMonthDot(formatDate(dateKeyToDate(dateKey), "LLL yyyy", { locale })),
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
    // i18n.language: labels and dates follow the app language.
  }, [
    enabled, stats, projection, recurring, budgets, goals, transactions, comparison,
    todayKey, startDate, endDate, hideAmounts, monthLabel, t, i18n.language,
  ]);
};
