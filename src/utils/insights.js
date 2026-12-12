import { subMonths } from "date-fns";
import { cycleMonthFor, cycleRange } from "./monthCycle.js";
import { getTransactionAmountMinor } from "./money.js";

/** Smallest change worth a word, in minor units, and as a share of the previous value. */
const MIN_DELTA_MINOR = 2000;
const MIN_DELTA_SHARE = 0.25;
const BUDGET_WARNING_RATIO = 0.85;
const MAX_INSIGHTS = 3;

const dateMs = (value) => (value instanceof Date ? value.getTime() : new Date(value).getTime());

const expenseByCategory = (transactions, startMs, endMs) => {
  const totals = {};
  for (const item of transactions) {
    if (item?.type !== "expense" || !item.date) continue;
    const ms = dateMs(item.date);
    if (ms < startMs || ms > endMs) continue;
    totals[item.category] = (totals[item.category] || 0) + getTransactionAmountMinor(item);
  }
  return totals;
};

/**
 * Up to three plain observations about the period, all computed on this
 * device from movements already loaded: no data leaves it.
 *
 * - a budget already used for most of its limit (current month only);
 * - the category that grew the most against the same days of the previous
 *   period, and the one that shrank the most;
 * - a category rising for three months in a row (complete months).
 *
 * Each insight carries an i18n key and its values; amounts stay in minor
 * units, so the view formats them in the account currency.
 */
export const buildInsights = ({
  transactions = [],
  current,
  comparison,
  budgets = {},
  isCurrentMonth = false,
  startDay = 1,
  now = new Date(),
}) => {
  if (!current || !transactions.length) return [];
  const insights = [];
  const nowTotals = expenseByCategory(transactions, current.startDate.getTime(), current.endDate.getTime());

  if (isCurrentMonth) {
    const warnings = Object.entries(budgets)
      .filter(([, limit]) => limit > 0)
      .map(([category, limit]) => ({ category, ratio: (nowTotals[category] || 0) / limit }))
      .filter(({ ratio }) => ratio >= BUDGET_WARNING_RATIO)
      .sort((first, second) => second.ratio - first.ratio);
    if (warnings[0]) {
      const { category, ratio } = warnings[0];
      insights.push({
        id: `budget-${category}`,
        tone: ratio > 1 ? "bad" : "warning",
        key: ratio > 1 ? "insights.budgetOver" : "insights.budgetNear",
        category,
        values: { percent: Math.round(ratio * 100) },
      });
    }
  }

  if (comparison) {
    const before = expenseByCategory(transactions, comparison.startDate.getTime(), comparison.endDate.getTime());
    const changes = [...new Set([...Object.keys(nowTotals), ...Object.keys(before)])].map((category) => {
      const previous = before[category] || 0;
      const diff = (nowTotals[category] || 0) - previous;
      return { category, diff, previous };
    }).filter(({ diff, previous }) => Math.abs(diff) >= MIN_DELTA_MINOR
      && (previous === 0 || Math.abs(diff) / previous >= MIN_DELTA_SHARE));
    const up = changes.filter(({ diff, previous }) => diff > 0 && previous > 0).sort((a, b) => b.diff - a.diff)[0];
    const down = changes.filter(({ diff }) => diff < 0).sort((a, b) => a.diff - b.diff)[0];
    if (up && !insights.some((item) => item.category === up.category)) {
      insights.push({ id: `up-${up.category}`, tone: "bad", key: "insights.categoryUp", category: up.category, amountMinor: up.diff });
    }
    if (down) {
      insights.push({ id: `down-${down.category}`, tone: "good", key: "insights.categoryDown", category: down.category, amountMinor: -down.diff });
    }
  }

  // Three complete cycles before the current one, oldest first.
  const currentCycle = cycleMonthFor(now, startDay);
  const cycles = [3, 2, 1].map((offset) => cycleRange(subMonths(currentCycle, offset), startDay));
  const monthly = cycles.map(({ startDate, endDate }) => expenseByCategory(transactions, startDate.getTime(), endDate.getTime()));
  const rising = Object.keys(monthly[2])
    .filter((category) => {
      const [first, second, third] = monthly.map((totals) => totals[category] || 0);
      return first > 0 && second > first && third > second && third - first >= MIN_DELTA_MINOR;
    })
    .sort((a, b) => (monthly[2][b] - monthly[0][b]) - (monthly[2][a] - monthly[0][a]))[0];
  if (rising && !insights.some((item) => item.category === rising)) {
    insights.push({
      id: `rising-${rising}`,
      tone: "warning",
      key: "insights.rising",
      category: rising,
      amountMinor: monthly[2][rising] - monthly[0][rising],
    });
  }

  return insights.slice(0, MAX_INSIGHTS);
};
