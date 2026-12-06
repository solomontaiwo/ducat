import { addMilliseconds, differenceInCalendarDays, endOfDay, endOfMonth, format, isSameDay, startOfDay, subDays, subMonths } from "date-fns";
import { getTransactionAmountMinor, minorToMajor } from "./money";
import { readLocalValue, removeLocalValue } from "./storage.js";
import { cycleMonthFor, cycleRange } from "./monthCycle.js";

/** Category palette: theme-aware CSS variables, adjacent entries differ in lightness. */
export const CATEGORY_CHART_COLORS = [1, 2, 3, 4, 5].map((index) => `hsl(var(--cat-${index}))`);

export const PERIOD_PREFERENCE_KEY = "analytics-period";
const ALLOWED_PERIODS = ["month", "year", "custom"];
// Periods offered by older versions, now one tap away on the month switcher.
const LEGACY_PERIODS = { lastMonth: "month", last3Months: "month" };
const TREND_MONTHS = 6;

/** Reads the saved period, falling back (and clearing the key) on corrupt data. */
export const readPeriodPreference = () => {
  try {
    const parsed = JSON.parse(readLocalValue(PERIOD_PREFERENCE_KEY, "null"));
    return {
      period: ALLOWED_PERIODS.includes(parsed?.period) ? parsed.period : LEGACY_PERIODS[parsed?.period] || "month",
      customRange: parsed?.customRange && typeof parsed.customRange === "object" ? parsed.customRange : null,
    };
  } catch {
    removeLocalValue(PERIOD_PREFERENCE_KEY);
    return { period: "month", customRange: null };
  }
};

/**
 * The range the analytics view has to load: the selected period, widened so it
 * also covers the monthly trend (last six months up to the end of this month).
 */
export const getAnalyticsQueryRange = (startDate, endDate, now = new Date(), compareStart = null, startDay = 1) => {
  const trendStart = cycleRange(subMonths(cycleMonthFor(now, startDay), TREND_MONTHS - 1), startDay).startDate;
  let start = startDate < trendStart ? startDate : trendStart;
  if (compareStart && compareStart < start) start = compareStart;
  return {
    startDate: start,
    endDate: endDate > now ? endDate : endOfMonth(now),
  };
};

const PERIOD_MONTH_SHIFT = { month: 1, year: 12 };

/** The end of the period that has actually happened: never later than today. */
export const getEffectiveEnd = (endDate, now = new Date()) => (endDate > now ? endOfDay(now) : endDate);

/**
 * The period to compare against, with the same number of elapsed days: on
 * 9 October "this month" is compared with 1–9 September, not all of it.
 */
export const getComparisonRange = (period, startDate, endDate, now = new Date()) => {
  const effectiveEnd = getEffectiveEnd(endDate, now);
  const months = PERIOD_MONTH_SHIFT[period];
  if (months) {
    return {
      kind: period === "year" ? "year" : "month",
      startDate: startOfDay(subMonths(startDate, months)),
      endDate: endOfDay(subMonths(effectiveEnd, months)),
    };
  }
  const days = differenceInCalendarDays(effectiveEnd, startDate) + 1;
  return {
    kind: "previousPeriod",
    startDate: startOfDay(subDays(startDate, days)),
    endDate: addMilliseconds(startOfDay(startDate), -1),
  };
};

const monthShort = (date, locale) => format(date, "LLL", { locale }).replace(".", "");

/**
 * Names the comparison range so it can't be misread: whole months by name
 * ("agosto", "apr–giu", "2025"), anything else by its dates ("1–10 set").
 * The year appears only when it differs from the current one; `long` always
 * has it, for the explanation shown on tap.
 */
export const describeComparisonRange = ({ startDate, endDate }, { startDay = 1, locale, now = new Date() } = {}) => {
  const firstCycle = cycleRange(cycleMonthFor(startDate, startDay), startDay);
  const lastCycle = cycleRange(cycleMonthFor(endDate, startDay), startDay);
  const wholeCycles = isSameDay(startDate, firstCycle.startDate) && isSameDay(endDate, lastCycle.endDate);
  const sameYear = startDate.getFullYear() === endDate.getFullYear();
  const showYear = endDate.getFullYear() !== now.getFullYear() || !sameYear;
  const year = (date) => format(date, "yyyy", { locale });

  if (wholeCycles) {
    const first = cycleMonthFor(startDate, startDay);
    const last = cycleMonthFor(endDate, startDay);
    const months = (last.getFullYear() - first.getFullYear()) * 12 + last.getMonth() - first.getMonth() + 1;
    if (months === 12 && first.getMonth() === 0) {
      return { short: year(first), long: year(first), wholePeriod: true };
    }
    if (months === 1) {
      return {
        short: format(first, "LLLL", { locale }) + (showYear ? ` ${year(first)}` : ""),
        long: format(first, "LLLL yyyy", { locale }),
        wholePeriod: true,
      };
    }
    const sameYearMonths = first.getFullYear() === last.getFullYear();
    return {
      short: sameYearMonths
        ? `${monthShort(first, locale)}–${monthShort(last, locale)}${showYear ? ` ${year(last)}` : ""}`
        : `${monthShort(first, locale)} ${year(first)}–${monthShort(last, locale)} ${year(last)}`,
      long: sameYearMonths
        ? `${format(first, "LLLL", { locale })} – ${format(last, "LLLL yyyy", { locale })}`
        : `${format(first, "LLLL yyyy", { locale })} – ${format(last, "LLLL yyyy", { locale })}`,
      wholePeriod: true,
    };
  }

  const sameMonth = sameYear && startDate.getMonth() === endDate.getMonth();
  let short;
  let long;
  if (isSameDay(startDate, endDate)) {
    short = `${format(startDate, "d", { locale })} ${monthShort(startDate, locale)}${showYear ? ` ${year(startDate)}` : ""}`;
    long = format(startDate, "d LLLL yyyy", { locale });
  } else if (sameMonth) {
    short = `${format(startDate, "d", { locale })}–${format(endDate, "d", { locale })} ${monthShort(endDate, locale)}${showYear ? ` ${year(endDate)}` : ""}`;
    long = `${format(startDate, "d", { locale })}–${format(endDate, "d LLLL yyyy", { locale })}`;
  } else if (sameYear) {
    short = `${format(startDate, "d", { locale })} ${monthShort(startDate, locale)}–${format(endDate, "d", { locale })} ${monthShort(endDate, locale)}${showYear ? ` ${year(endDate)}` : ""}`;
    long = `${format(startDate, "d LLLL", { locale })} – ${format(endDate, "d LLLL yyyy", { locale })}`;
  } else {
    short = `${format(startDate, "d", { locale })} ${monthShort(startDate, locale)} ${year(startDate)}–${format(endDate, "d", { locale })} ${monthShort(endDate, locale)} ${year(endDate)}`;
    long = `${format(startDate, "d LLLL yyyy", { locale })} – ${format(endDate, "d LLLL yyyy", { locale })}`;
  }
  return { short, long, wholePeriod: false };
};

/**
 * Relative change between two values. `null` when there is nothing sensible to
 * compare against (previous value of zero).
 */
export const compareValues = (current, previous) => {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  if (Math.abs(pct) < 1) return { direction: "flat", pct: 0, diff: current - previous };
  return { direction: pct > 0 ? "up" : "down", pct: Math.round(Math.abs(pct)), diff: current - previous };
};

const dateMs = (value) => (value instanceof Date ? value.getTime() : new Date(value).getTime());

/** Per-category change in euro between two ranges, biggest movers first. */
export const categoryDeltas = (transactions, type, current, previous) => {
  const curStart = current.startDate.getTime();
  const curEnd = current.endDate.getTime();
  const prevStart = previous.startDate.getTime();
  const prevEnd = previous.endDate.getTime();
  const now = {};
  const before = {};
  for (let i = 0; i < transactions.length; i += 1) {
    const item = transactions[i];
    if (item.type !== type || !item.date) continue;
    const ms = dateMs(item.date);
    if (ms >= curStart && ms <= curEnd) {
      now[item.category] = (now[item.category] || 0) + getTransactionAmountMinor(item);
    }
    if (ms >= prevStart && ms <= prevEnd) {
      before[item.category] = (before[item.category] || 0) + getTransactionAmountMinor(item);
    }
  }
  const result = {};
  for (const category of Object.keys(now)) {
    result[category] = minorToMajor(now[category] - (before[category] || 0));
  }
  for (const category of Object.keys(before)) {
    if (!(category in result)) result[category] = minorToMajor(-before[category]);
  }
  return result;
};

const formatTopCategories = (totals, totalAmount, categoryList, t) => {
  const labelMap = new Map();
  for (let i = 0; i < categoryList.length; i += 1) {
    labelMap.set(categoryList[i].value, categoryList[i].label);
  }
  return Object.entries(totals)
    .sort(([, first], [, second]) => second - first)
    .slice(0, 5)
    .map(([category, amountMinor]) => {
      const amount = minorToMajor(amountMinor);
      const rawLabel = labelMap.get(category) || t(`categories.${category}`, { defaultValue: category });
      return {
        category,
        amount,
        percentage: totalAmount > 0 ? (amount / totalAmount) * 100 : 0,
        label: rawLabel.replace(/^[^\p{L}\p{N}]+/u, "").trim(),
      };
    });
};

const insertTop3 = (top, item) => {
  const itemAmount = item.amount;
  const itemTime = dateMs(item.date);
  let pos = top.length;
  while (pos > 0) {
    const prev = top[pos - 1];
    if (itemAmount > prev.amount || (itemAmount === prev.amount && itemTime > dateMs(prev.date))) {
      pos -= 1;
    } else {
      break;
    }
  }
  if (pos < 3) {
    top.splice(pos, 0, item);
    if (top.length > 3) top.length = 3;
  }
};

export const buildMonthlyTrend = (transactions, now = new Date(), startDay = 1) => {
  const current = cycleMonthFor(now, startDay);
  const buckets = new Array(TREND_MONTHS);
  for (let i = 0; i < TREND_MONTHS; i += 1) {
    const offset = TREND_MONTHS - 1 - i;
    const monthStart = subMonths(current, offset);
    const { startDate, endDate } = cycleRange(monthStart, startDay);
    buckets[i] = {
      month: format(monthStart, "MMM yyyy"),
      monthStart,
      startMs: startDate.getTime(),
      endMs: endDate.getTime(),
      incomeMinor: 0,
      expenseMinor: 0,
    };
  }
  const minMs = buckets[0].startMs;
  const maxMs = buckets[TREND_MONTHS - 1].endMs;

  for (let i = 0; i < transactions.length; i += 1) {
    const item = transactions[i];
    if (!item.date) continue;
    const ms = dateMs(item.date);
    if (ms < minMs || ms > maxMs) continue;
    for (let b = 0; b < TREND_MONTHS; b += 1) {
      const bucket = buckets[b];
      if (ms >= bucket.startMs && ms <= bucket.endMs) {
        const minor = getTransactionAmountMinor(item);
        if (item.type === "income") bucket.incomeMinor += minor;
        else if (item.type === "expense") bucket.expenseMinor += minor;
        break;
      }
    }
  }

  return buckets.map(({ month, monthStart, incomeMinor, expenseMinor }) => {
    const income = minorToMajor(incomeMinor);
    const expense = minorToMajor(expenseMinor);
    return { month, monthStart, income, expense, balance: income - expense };
  });
};

/** Everything the analytics view shows beyond the basic period totals. */
export const buildExtendedStats = ({
  analyticsData, startDate, endDate, stats, expenseCategories, incomeCategories, t, now = new Date(), startDay = 1,
}) => {
  if (!analyticsData.length) return {};

  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  const filteredTransactions = [];
  const expenseTotals = {};
  const incomeTotals = {};
  const topExpenseTransactions = [];
  const topIncomeTransactions = [];
  let sumAllMinor = 0;

  for (let i = 0; i < analyticsData.length; i += 1) {
    const item = analyticsData[i];
    if (!item.date) continue;
    const ms = dateMs(item.date);
    if (Number.isNaN(ms) || ms < startMs || ms > endMs) continue;
    filteredTransactions.push(item);
    const minor = getTransactionAmountMinor(item);
    sumAllMinor += minor;
    if (item.type === "expense") {
      expenseTotals[item.category] = (expenseTotals[item.category] || 0) + minor;
      insertTop3(topExpenseTransactions, item);
    } else if (item.type === "income") {
      incomeTotals[item.category] = (incomeTotals[item.category] || 0) + minor;
      insertTop3(topIncomeTransactions, item);
    }
  }

  return {
    topExpenseCategories: formatTopCategories(expenseTotals, stats.totalExpense, expenseCategories, t),
    topIncomeCategories: formatTopCategories(incomeTotals, stats.totalIncome, incomeCategories, t),
    topExpenseTransactions,
    topIncomeTransactions,
    monthlyTrend: buildMonthlyTrend(analyticsData, now, startDay),
    avgTransactionAmount: filteredTransactions.length > 0
      ? minorToMajor(Math.round(sumAllMinor / filteredTransactions.length))
      : 0,
    savingsRate: stats.totalIncome > 0 ? ((stats.totalIncome - stats.totalExpense) / stats.totalIncome) * 100 : 0,
    filteredTransactions, // Needed for export
  };
};

export const withChartColors = (categories = [], palette) => categories.map((category, index) => ({
  ...category,
  fill: palette[index % palette.length],
}));

/** Annual recap highlights for one calendar year (best saving month, biggest expense month, top category). */
export const buildAnnualSummary = (transactions = [], year, { expenseCategories = [], t, locale } = {}) => {
  const inYear = transactions.filter((item) => item?.date && item.date.getFullYear() === year);
  if (!inYear.length) return null;

  const byMonth = Array.from({ length: 12 }, (_, monthIndex) => ({
    monthIndex,
    label: format(new Date(year, monthIndex, 1), "LLLL", { locale }),
    incomeMinor: 0,
    expenseMinor: 0,
    count: 0,
  }));

  const expenseByCat = {};
  let incomeMinor = 0;
  let expenseMinor = 0;

  for (const item of inYear) {
    const month = byMonth[item.date.getMonth()];
    const minor = getTransactionAmountMinor(item);
    month.count += 1;
    if (item.type === "income") {
      month.incomeMinor += minor;
      incomeMinor += minor;
    } else if (item.type === "expense") {
      month.expenseMinor += minor;
      expenseMinor += minor;
      expenseByCat[item.category] = (expenseByCat[item.category] || 0) + minor;
    }
  }

  const activeMonths = byMonth.filter((m) => m.count > 0);
  const bestSavingMonth = activeMonths.reduce((best, m) => (
    !best || (m.incomeMinor - m.expenseMinor) > (best.incomeMinor - best.expenseMinor) ? m : best
  ), null);
  const highestExpenseMonth = activeMonths
    .filter((m) => m.expenseMinor > 0)
    .reduce((worst, m) => (!worst || m.expenseMinor > worst.expenseMinor ? m : worst), null);

  const topEntry = Object.entries(expenseByCat).sort(([, a], [, b]) => b - a)[0];
  const topCategory = topEntry ? {
    category: topEntry[0],
    amount: minorToMajor(topEntry[1]),
    label: expenseCategories.find((c) => c.value === topEntry[0])?.label
      || (t ? t(`categories.${topEntry[0]}`, { defaultValue: topEntry[0] }) : topEntry[0]),
  } : null;

  const netMinor = incomeMinor - expenseMinor;
  return {
    year,
    transactionCount: inYear.length,
    activeMonths: activeMonths.length,
    income: minorToMajor(incomeMinor),
    expense: minorToMajor(expenseMinor),
    net: minorToMajor(netMinor),
    savingsRate: incomeMinor > 0 ? Math.round((netMinor * 100) / incomeMinor) : null,
    bestSavingMonth: bestSavingMonth
      ? { label: bestSavingMonth.label, net: minorToMajor(bestSavingMonth.incomeMinor - bestSavingMonth.expenseMinor) }
      : null,
    highestExpenseMonth: highestExpenseMonth
      ? { label: highestExpenseMonth.label, expense: minorToMajor(highestExpenseMonth.expenseMinor) }
      : null,
    topCategory,
  };
};
