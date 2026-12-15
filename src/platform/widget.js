import { addDays, differenceInCalendarDays, startOfDay } from "date-fns";
import { registerPlugin } from "@capacitor/core";
import { MOBILE, runtime } from "./index.js";
import { dateKeyToDate, localDateKey } from "../utils/dateUtils.js";
import { getTransactionAmountMinor, minorToMajor } from "../utils/money.js";
import { occurrenceDateKey } from "../utils/recurrence.js";

/**
 * The iOS Home Screen / Lock Screen widgets and the "how much can I spend
 * today" shortcut read a small summary of the current month that the app
 * writes into the App Group shared with the widget extension.
 *
 * Only what the app already shows on its own screens leaves the encrypted
 * archive, already formatted: the month's figures, the daily expense totals,
 * the recurring movements due in the coming weeks (description and amount),
 * the budgets (category, spent and limit) and the savings goals. Never single
 * movements. With amounts hidden in the app the summary carries no amounts,
 * names or ratios at all, and signing out or deleting the device data clears it.
 *
 * One entry per remaining day of the month lets the widget move on at
 * midnight without the app (what is left split over the days still to go).
 * The fields after the first version are optional, so an older native shell
 * still accepts the summary and a newer widget still reads an older one.
 */
export const WIDGET_SNAPSHOT_VERSION = 1;

/** How far ahead the "coming up" widget looks, in days. */
export const WIDGET_UPCOMING_DAYS = 35;
const MAX_UPCOMING = 24;
const MAX_PER_RULE = 6;
const MAX_BUDGETS = 12;
const MAX_GOALS = 10;
const MAX_TITLE = 60;

let plugin;
const widgetPlugin = () => (runtime() === MOBILE ? (plugin ??= registerPlugin("NativeFeatures")) : null);

/**
 * Occurrences of the active recurring rules from `todayKey` to `untilKey`,
 * several per rule (a weekly one shows up every week), so the widget can move
 * on day by day without the app. A rule that asks before registering keeps its
 * overdue occurrence; one registered automatically never shows as overdue.
 */
export const widgetOccurrences = (rules = [], todayKey, untilKey) => {
  const items = [];
  for (const rule of rules) {
    if (!rule || rule.paused) continue;
    const confirm = rule.mode === "confirm";
    for (let index = rule.nextIndex, count = 0; count < MAX_PER_RULE; index += 1) {
      let dateKey;
      try {
        dateKey = occurrenceDateKey(rule.anchorDateKey, rule.frequency, index);
      } catch {
        break;
      }
      if (dateKey > untilKey) break;
      if (dateKey < todayKey && !(confirm && index === rule.nextIndex)) continue;
      items.push({ dateKey, description: rule.description, amountMinor: rule.amountMinor, type: rule.type, confirm });
      count += 1;
    }
  }
  return items
    .sort((first, second) => first.dateKey.localeCompare(second.dateKey))
    .slice(0, MAX_UPCOMING);
};

/** Expenses of each day from `startDate` to `todayKey`, in major units. */
export const dailyExpenses = (transactions = [], startDate, todayKey) => {
  const start = startOfDay(startDate);
  const length = Math.max(0, differenceInCalendarDays(dateKeyToDate(todayKey), start) + 1);
  const totals = new Array(length).fill(0);
  for (const item of transactions) {
    if (item?.type !== "expense" || !item.date) continue;
    const key = item.dateKey || localDateKey(item.date instanceof Date ? item.date : new Date(item.date));
    const index = differenceInCalendarDays(dateKeyToDate(key), start);
    if (index < 0 || index >= length) continue;
    try {
      totals[index] += getTransactionAmountMinor(item);
    } catch {
      // An unreadable amount is left out, as in the month's totals.
    }
  }
  return totals.map((minor) => minorToMajor(minor));
};

const clampRatio = (value) => (Number.isFinite(value) ? Math.max(0, Math.round(value * 1000) / 1000) : 0);
const title = (value) => String(value ?? "").trim().slice(0, MAX_TITLE);

/**
 * @param {object} input
 * @param {number} input.balance        what is left this month (major units)
 * @param {number} input.spent          expenses so far this month (major units)
 * @param {number} [input.income]       income so far this month (major units)
 * @param {number|null} input.spendable what can still be spent once the expected
 *                                      income and expenses arrive (major units)
 * @param {Date} [input.startDate]      first day of the current month (cycle)
 * @param {Date} input.endDate          last day of the current month (cycle)
 * @param {Date} [input.today]
 * @param {boolean} input.hidden        amounts hidden in the app
 * @param {string} input.monthLabel
 * @param {number[]} [input.daily]      expenses of each day of the month so far
 * @param {string|null} [input.comparison] "Expenses −12% vs 1–15 Nov"
 * @param {Array} [input.upcoming]      from `widgetOccurrences`
 * @param {Array} [input.budgets]       rows from `budgetRows`, with `label`
 * @param {Array} [input.goals]         the savings goals
 * @param {(value: number) => string} input.format  account currency formatter
 * @param {(value: number) => string} [input.formatShort] without cents
 * @param {(dateKey: string) => string} [input.formatDay] "Fri 19 Dec"
 * @param {(dateKey: string) => string} [input.formatMonth] "March 2027"
 * @param {(key: string, options?: object) => string} input.t
 */
export const buildWidgetSnapshot = ({
  balance = 0,
  spent = 0,
  income = null,
  spendable = null,
  startDate = null,
  endDate,
  today = new Date(),
  hidden = false,
  monthLabel = "",
  daily = null,
  comparison = null,
  upcoming = null,
  budgets = null,
  goals = null,
  format,
  formatShort = format,
  formatDay = (dateKey) => dateKey,
  formatMonth = (dateKey) => dateKey.slice(0, 7),
  t,
}) => {
  const start = startOfDay(today);
  const end = startOfDay(endDate);
  const todayKey = localDateKey(start);
  const remainingDays = Math.max(0, differenceInCalendarDays(end, start)) + 1;
  const snapshot = {
    v: WIDGET_SNAPSHOT_VERSION,
    updatedAt: new Date(today).toISOString(),
    endDate: localDateKey(end),
    monthLabel,
    hidden: Boolean(hidden),
    labels: {
      remaining: t("widget.remaining"),
      perDay: t("widget.perDay"),
      spent: t("widget.spent"),
      expense: t("widget.expense"),
      income: t("widget.income"),
      hidden: t("widget.hidden"),
      stale: t("widget.stale"),
      overspent: t("widget.overspent"),
      incomeTotal: t("widget.incomeTotal"),
      daily: t("widget.daily"),
      upcoming: t("widget.upcoming"),
      noUpcoming: t("widget.noUpcoming"),
      today: t("widget.today"),
      tomorrow: t("widget.tomorrow"),
      toConfirm: t("widget.toConfirm"),
      budgets: t("widget.budgets"),
      noBudgets: t("widget.noBudgets"),
      goals: t("widget.goals"),
      noGoals: t("widget.noGoals"),
    },
  };
  if (startDate) snapshot.startDate = localDateKey(startOfDay(startDate));
  if (hidden) return snapshot;

  const days = [];
  for (let index = 0; index < remainingDays; index += 1) {
    const daysLeft = remainingDays - index;
    const perDay = spendable !== null && spendable > 0 ? spendable / daysLeft : null;
    days.push({
      date: localDateKey(addDays(start, index)),
      perDay: perDay === null ? null : format(perDay),
      perDayShort: perDay === null ? null : formatShort(Math.floor(perDay)),
      caption: t("widget.daysLeft", { count: daysLeft }),
    });
  }
  const result = {
    ...snapshot,
    balance: format(balance),
    negative: balance < 0,
    spent: format(spent),
    days,
  };
  if (income !== null) {
    result.income = format(income);
    result.spentShare = income > 0 ? clampRatio(spent / income) : null;
  }
  if (Array.isArray(daily)) result.daily = daily.slice(0, 31).map((value) => Math.max(0, Math.round(value * 100) / 100));
  if (comparison) result.comparison = comparison;

  if (Array.isArray(upcoming)) {
    result.upcomingUntil = localDateKey(addDays(start, WIDGET_UPCOMING_DAYS));
    result.upcoming = upcoming.map((item) => ({
      date: item.dateKey,
      day: formatDay(item.dateKey),
      title: title(item.description),
      amount: `${item.type === "income" ? "+" : "−"}${format(minorToMajor(Math.abs(item.amountMinor)))}`,
      income: item.type === "income",
      confirm: Boolean(item.confirm),
    }));
  }

  if (Array.isArray(budgets)) {
    result.budgets = budgets.slice(0, MAX_BUDGETS).map((row) => {
      const leftMinor = row.limitMinor - row.spentMinor;
      return {
        id: row.category,
        name: title(row.label ?? row.category),
        spent: formatShort(minorToMajor(row.spentMinor)),
        limit: formatShort(minorToMajor(row.limitMinor)),
        ratio: clampRatio(row.ratio),
        status: row.status,
        caption: leftMinor < 0
          ? t("budgets.over", { amount: formatShort(minorToMajor(-leftMinor)) })
          : t("widget.budgetLeft", { amount: formatShort(minorToMajor(leftMinor)) }),
      };
    });
  }

  if (Array.isArray(goals)) {
    result.goals = goals.slice(0, MAX_GOALS).map((goal) => {
      const saved = Math.min(goal.savedMinor, goal.targetMinor);
      const remainingMinor = Math.max(0, goal.targetMinor - goal.savedMinor);
      const reached = remainingMinor === 0;
      let due = null;
      if (goal.targetDateKey && !reached) {
        const date = formatMonth(goal.targetDateKey);
        due = goal.targetDateKey < todayKey ? t("goals.overdue", { date }) : t("goals.by", { date });
      }
      return {
        id: goal.id,
        name: title(goal.name),
        emoji: goal.emoji || null,
        saved: formatShort(minorToMajor(goal.savedMinor)),
        target: formatShort(minorToMajor(goal.targetMinor)),
        ratio: goal.targetMinor ? clampRatio(saved / goal.targetMinor) : 0,
        reached,
        caption: reached ? t("widget.goalReached") : t("goals.missing", { amount: formatShort(minorToMajor(remainingMinor)) }),
        due,
      };
    });
  }
  return result;
};

/** Writes the summary for the widget; a no-op outside the iOS app. */
export const updateWidgetSnapshot = async (snapshot) => {
  const native = widgetPlugin();
  if (!native || !snapshot) return false;
  try {
    await native.updateWidget({ snapshot: JSON.stringify(snapshot) });
    return true;
  } catch {
    // Older native shells have no widget.
    return false;
  }
};

/** Removes the summary (sign out, device data deleted). */
export const clearWidgetSnapshot = async () => {
  const native = widgetPlugin();
  if (!native) return;
  try {
    await native.clearWidget();
  } catch {
    // Older native shells have no widget.
  }
};
