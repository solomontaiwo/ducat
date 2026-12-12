import { monthlyEquivalentMinor, nextOccurrence } from "./recurrence.js";

export const SUBSCRIPTION_CATEGORY = "abbonamenti";

/**
 * The recurring expenses as subscriptions: what each costs per month and per
 * year whatever its frequency, and when it is due next. Paused rules are left
 * out of the totals but stay in the list.
 */
export const buildSubscriptions = (recurring = [], { onlySubscriptions = false } = {}) => {
  const items = recurring
    .filter((rule) => rule && rule.type === "expense" && (!onlySubscriptions || rule.category === SUBSCRIPTION_CATEGORY))
    .map((rule) => {
      const monthlyMinor = monthlyEquivalentMinor(rule);
      return {
        rule,
        monthlyMinor,
        yearlyMinor: rule.frequency === "yearly" ? rule.amountMinor
          : rule.frequency === "weekly" ? rule.amountMinor * 52 : rule.amountMinor * 12,
        nextDateKey: nextOccurrence(rule).dateKey,
      };
    })
    .sort((first, second) => Number(first.rule.paused) - Number(second.rule.paused) || second.monthlyMinor - first.monthlyMinor);
  const active = items.filter((item) => !item.rule.paused);
  return {
    items,
    monthlyMinor: active.reduce((sum, item) => sum + item.monthlyMinor, 0),
    yearlyMinor: active.reduce((sum, item) => sum + item.yearlyMinor, 0),
  };
};
