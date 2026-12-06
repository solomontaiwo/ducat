import { addMonths, addWeeks, addYears, differenceInCalendarDays } from "date-fns";
import { dateKeyToDate, localDateKey } from "./dateUtils.js";

export const FREQUENCIES = ["weekly", "monthly", "yearly"];
/** Upper bound on occurrences registered in one go (e.g. after months away). */
export const MAX_CATCH_UP = 24;

const STEP = { weekly: addWeeks, monthly: addMonths, yearly: addYears };

/**
 * Date of the n-th occurrence. Always computed from the anchor so a rule set on
 * the 31st lands on the last day of shorter months and returns to the 31st.
 */
const occurrenceFromAnchor = (anchor, frequency, index) => {
  const step = STEP[frequency];
  if (!step) throw new Error(`Unknown frequency: ${frequency}`);
  return localDateKey(step(anchor, index));
};

export const occurrenceDateKey = (anchorDateKey, frequency, index) => (
  occurrenceFromAnchor(dateKeyToDate(anchorDateKey), frequency, index)
);

export const nextOccurrence = (rule) => ({
  index: rule.nextIndex,
  dateKey: occurrenceDateKey(rule.anchorDateKey, rule.frequency, rule.nextIndex),
});

/** Occurrences whose date has arrived and that have not been registered yet. */
export const dueOccurrences = (rule, todayKey, max = MAX_CATCH_UP) => {
  if (rule.paused) return [];
  const step = STEP[rule.frequency];
  if (!step) throw new Error(`Unknown frequency: ${rule.frequency}`);
  const anchor = dateKeyToDate(rule.anchorDateKey);
  const due = [];
  for (let index = rule.nextIndex; due.length < max; index += 1) {
    const dateKey = localDateKey(step(anchor, index));
    if (dateKey > todayKey) break;
    due.push({ index, dateKey });
  }
  return due;
};

/**
 * Rules that need attention soon: overdue ones waiting for confirmation and
 * every active rule due within `days`. Sorted by date.
 */
export const upcomingOccurrences = (rules, todayKey, days = 7) => {
  const today = dateKeyToDate(todayKey);
  return rules
    .filter((rule) => !rule.paused)
    .map((rule) => {
      const next = nextOccurrence(rule);
      return { rule, ...next, daysAway: differenceInCalendarDays(dateKeyToDate(next.dateKey), today) };
    })
    .filter((item) => item.daysAway <= days && (item.daysAway >= 0 || item.rule.mode === "confirm"))
    .sort((first, second) => first.dateKey.localeCompare(second.dateKey));
};

/** Average amount per month in minor units, for the "fixed per month" totals. */
export const monthlyEquivalentMinor = (rule) => {
  if (rule.frequency === "weekly") return Math.round((rule.amountMinor * 52) / 12);
  if (rule.frequency === "yearly") return Math.round(rule.amountMinor / 12);
  return rule.amountMinor;
};

/** Deterministic request id: the same occurrence never becomes two movements. */
export const occurrenceRequestId = (ruleId, dateKey) => `rec-${ruleId}-${dateKey}`;

/** True when a transaction is already linked to a recurring rule occurrence. */
export const isRecurringTransaction = (transaction) => Boolean(
  transaction
  && (
    (typeof transaction.id === "string" && transaction.id.includes("rec-"))
    || (typeof transaction.clientRequestId === "string" && transaction.clientRequestId.startsWith("rec-"))
  )
);

/** First occurrence index dated today or later: resuming a paused rule skips the gap. */
export const firstIndexFrom = (rule, todayKey, limit = 10000) => {
  const step = STEP[rule.frequency];
  if (!step) throw new Error(`Unknown frequency: ${rule.frequency}`);
  const anchor = dateKeyToDate(rule.anchorDateKey);
  let index = rule.nextIndex;
  while (index < limit && localDateKey(step(anchor, index)) < todayKey) index += 1;
  return index;
};

/**
 * Re-anchors a rule when its frequency changes so the next scheduled date stays
 * intact without lowering `nextIndex` (the database trigger only allows it to
 * move forward). Returns `null` if the shifted anchor would fall before 1970.
 */
export const reanchorForFrequency = (rule, newFrequency) => {
  if (newFrequency === rule.frequency) return rule.anchorDateKey;
  const step = STEP[newFrequency];
  if (!step) throw new Error(`Unknown frequency: ${newFrequency}`);
  const target = nextOccurrence(rule).dateKey;
  const shifted = step(dateKeyToDate(target), -rule.nextIndex);
  if (shifted.getFullYear() < 1970) return null;
  return localDateKey(shifted);
};
