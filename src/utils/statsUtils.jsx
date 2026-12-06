import { differenceInDays, endOfDay, startOfDay } from "date-fns";
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  startOfYear,
  endOfYear,
  addMonths,
} from "date-fns";
import { dateKeyToDate } from "./dateUtils";
import { getTransactionAmountMinor, minorToMajor } from "./money";
import { cycleMonthFor, cycleRange } from "./monthCycle.js";

export const getPeriodRange = (period, customRange, startDay = 1) => {
  const today = new Date();
  const cycle = (offset) => {
    const { startDate, endDate } = cycleRange(addMonths(cycleMonthFor(today, startDay), offset), startDay);
    return { start: startDate, end: endDate };
  };
  switch (period) {
    case "weekly":
      return { start: startOfWeek(today, { weekStartsOn: 1 }), end: endOfWeek(today, { weekStartsOn: 1 }) };
    case "daily":
      return { start: startOfDay(today), end: endOfDay(today) };
    case "annually":
    case "year":
    case "thisYear":
      return { start: startOfYear(today), end: endOfYear(today) };
    case "all":
      return { start: new Date(0), end: endOfDay(new Date()) };
    case "custom":
      if (customRange?.from && customRange?.to) {
        return { start: startOfDay(dateKeyToDate(customRange.from)), end: endOfDay(dateKeyToDate(customRange.to)) };
      }
      return { start: startOfMonth(today), end: endOfMonth(today) };
    case "monthly":
    case "month":
    case "thisMonth":
    default:
      return cycle(0);
  }
};

export const calculateStats = (transactions = [], startDate, endDate) => {
  // Safe fallbacks if ranges are missing
  const safeStart = startDate ? startOfDay(startDate) : new Date(0);
  const safeEnd = endDate ? endOfDay(endDate) : new Date();
  const startMs = safeStart.getTime();
  const endMs = safeEnd.getTime();

  let totalIncome = 0;
  let totalExpense = 0;
  let transactionCount = 0;
  const categories = {};
  const incomeTrend = [];
  const expenseTrend = [];
  let largestExpense = null;
  let largestExpenseMinor = -1;

  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    const txDate = tx.date;
    if (!txDate) continue;
    const txMs = txDate instanceof Date ? txDate.getTime() : new Date(txDate).getTime();
    if (Number.isNaN(txMs) || txMs < startMs || txMs > endMs) continue;

    transactionCount += 1;
    if (tx.type === "income") {
      const amountMinor = getTransactionAmountMinor(tx);
      totalIncome += amountMinor;
      incomeTrend.push({ x: txDate, y: minorToMajor(amountMinor) });
    } else if (tx.type === "expense") {
      const amountMinor = getTransactionAmountMinor(tx);
      totalExpense += amountMinor;
      expenseTrend.push({ x: txDate, y: minorToMajor(amountMinor) });
      if (amountMinor > largestExpenseMinor) {
        largestExpenseMinor = amountMinor;
        largestExpense = tx;
      }
      if (tx.category) {
        categories[tx.category] = (categories[tx.category] || 0) + amountMinor;
      }
    }
  }

  const daysCount = differenceInDays(safeEnd, safeStart) + 1;
  const dailyAverageExpense = daysCount ? minorToMajor(Math.round(totalExpense / daysCount)) : 0;

  const categoryEntries = Object.entries(categories);
  const sortedCategories = categoryEntries
    .slice()
    .sort(([, a], [, b]) => b - a)
    .slice(0, 5)
    .map(([category, amount]) => ({ category, amount: minorToMajor(amount) }));

  const categoryBreakdown = {};
  for (let i = 0; i < categoryEntries.length; i += 1) {
    const [category, amount] = categoryEntries[i];
    categoryBreakdown[category] = minorToMajor(amount);
  }

  return {
    totalIncome: minorToMajor(totalIncome),
    totalExpense: minorToMajor(totalExpense),
    balance: minorToMajor(totalIncome - totalExpense),
    dailyAverageExpense,
    transactionCount,
    categoryBreakdown,
    topCategories: sortedCategories,
    incomeTrend,
    expenseTrend,
    largestExpense,
  };
};
