import { addDays, endOfDay, subMonths } from "date-fns";
import { getTransactionAmountMinor } from "./money.js";
import { cycleMonthFor, cycleRange } from "./monthCycle.js";

/** Share of the limit at which a budget turns amber. */
export const NEAR_LIMIT_RATIO = 0.8;
export const AVERAGE_MONTHS = 3;

/**
 * The last full cycles before `now`, used for the suggested limits. Cycles
 * follow the user's payday (`startDay`), like the dashboard and the profile.
 */
export const averageRange = (now = new Date(), months = AVERAGE_MONTHS, startDay = 1) => {
  const currentCycle = cycleMonthFor(now, startDay);
  const firstCycle = subMonths(currentCycle, months);
  const { startDate } = cycleRange(firstCycle, startDay);
  const { startDate: currentStart } = cycleRange(currentCycle, startDay);
  return { startDate, endDate: endOfDay(addDays(currentStart, -1)) };
};

/** Average monthly expense per category over the range, in cents. */
export const averageByCategory = (transactions, range, months = AVERAGE_MONTHS) => {
  const startMs = range.startDate.getTime();
  const endMs = range.endDate.getTime();
  const totals = {};
  for (let i = 0; i < transactions.length; i += 1) {
    const item = transactions[i];
    if (item.type !== "expense" || !item.date) continue;
    const ms = item.date instanceof Date ? item.date.getTime() : new Date(item.date).getTime();
    if (Number.isNaN(ms) || ms < startMs || ms > endMs) continue;
    totals[item.category] = (totals[item.category] || 0) + getTransactionAmountMinor(item);
  }
  const result = {};
  for (const [category, minor] of Object.entries(totals)) {
    result[category] = Math.round(minor / months);
  }
  return result;
};

/** A round suggestion: the average rounded up to the next 10 €. */
export const suggestLimitMinor = (averageMinor) => {
  if (!averageMinor || averageMinor <= 0) return 0;
  return Math.ceil(averageMinor / 1000) * 1000;
};

/**
 * One row per category with a limit: amount spent this month against it.
 * `breakdown` is the month's expense per category in euro.
 */
export const budgetRows = (limits = {}, breakdown = {}, labelFor = (value) => value) => Object.entries(limits)
  .filter(([, limitMinor]) => limitMinor > 0)
  .map(([category, limitMinor]) => {
    const spentMinor = Math.round((breakdown[category] || 0) * 100);
    const ratio = spentMinor / limitMinor;
    return {
      category,
      label: labelFor(category),
      spentMinor,
      limitMinor,
      ratio,
      status: ratio > 1 ? "over" : ratio >= NEAR_LIMIT_RATIO ? "near" : "ok",
    };
  })
  .sort((first, second) => second.ratio - first.ratio);
