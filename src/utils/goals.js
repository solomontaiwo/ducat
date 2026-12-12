import { differenceInCalendarMonths } from "date-fns";
import { dateKeyToDate, todayDateKey } from "./dateUtils.js";
import { MAX_AMOUNT_MINOR } from "./money.js";
import { MAX_GOALS } from "./planningDefaults.js";
import { newItemId } from "./favorites.js";

/**
 * Where a savings goal stands: the share put aside, what is missing and, with
 * a target date, how much to set aside each month to get there in time.
 * Money put aside is not an expense: goals never move the balance.
 */
export const goalProgress = (goal, today = todayDateKey()) => {
  const saved = Math.min(goal.savedMinor, goal.targetMinor);
  const remainingMinor = Math.max(0, goal.targetMinor - goal.savedMinor);
  const ratio = goal.targetMinor ? saved / goal.targetMinor : 0;
  let monthsLeft = null;
  let monthlyMinor = null;
  let overdue = false;
  if (goal.targetDateKey && remainingMinor > 0) {
    const months = differenceInCalendarMonths(dateKeyToDate(goal.targetDateKey), dateKeyToDate(today));
    overdue = goal.targetDateKey < today;
    monthsLeft = Math.max(0, months);
    monthlyMinor = Math.ceil(remainingMinor / Math.max(1, months));
  }
  return { ratio, remainingMinor, monthsLeft, monthlyMinor, overdue, reached: remainingMinor === 0 };
};

/** A new goal at the end of the list. */
export const createGoal = (list = [], { name, emoji = null, targetMinor, savedMinor = 0, targetDateKey = null }, now = Date.now()) => {
  if (list.length >= MAX_GOALS) return list;
  return [...list, {
    id: newItemId(),
    name: String(name).trim().slice(0, 60),
    emoji: emoji ? String(emoji).trim().slice(0, 16) || null : null,
    targetMinor,
    savedMinor: Math.min(MAX_AMOUNT_MINOR, Math.max(0, savedMinor)),
    targetDateKey: targetDateKey || null,
    createdAt: now,
  }];
};

export const updateGoal = (list = [], id, patch) => list.map((goal) => (goal.id === id ? { ...goal, ...patch } : goal));

/** Puts money aside (positive) or takes it back (negative), never below zero. */
export const contributeToGoal = (list = [], id, deltaMinor) => list.map((goal) => (goal.id === id
  ? { ...goal, savedMinor: Math.min(MAX_AMOUNT_MINOR, Math.max(0, goal.savedMinor + deltaMinor)) }
  : goal));

export const deleteGoal = (list = [], id) => list.filter((goal) => goal.id !== id);
