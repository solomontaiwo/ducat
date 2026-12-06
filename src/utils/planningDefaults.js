import { DEFAULT_CURRENCY, isSupportedCurrency } from "./currency.js";
import { MAX_AMOUNT_MINOR } from "./money.js";

export const DEFAULT_QUICK_AMOUNTS = Object.freeze([5, 10, 20, 50, 100]);

/** Largest quick amount, in whole units: room for currencies with a small unit. */
export const MAX_QUICK_AMOUNT = 1_000_000_000;

export const DEFAULT_PREFERENCES = Object.freeze({
  monthStartDay: 1,
  defaultType: "last",
  defaultCategory: null,
  quickAmounts: [...DEFAULT_QUICK_AMOUNTS],
  hiddenCategories: [],
  categoryOrder: { expense: [], income: [] },
  lastBackupAt: null,
  // Accounts created before the currency setting keep their data in euro.
  currency: DEFAULT_CURRENCY,
});

const DEFAULT_TYPES = new Set(["last", "expense", "income"]);
const isCategoryArray = (value) => Array.isArray(value)
  && value.length <= 40
  && value.every((item) => typeof item === "string" && item.length >= 1 && item.length <= 60);

/** Stored data merged over the defaults; anything invalid falls back. */
export const normalizePreferences = (raw = {}) => {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const monthStartDay = Number.isInteger(source.monthStartDay) && source.monthStartDay >= 1 && source.monthStartDay <= 31
    ? source.monthStartDay
    : DEFAULT_PREFERENCES.monthStartDay;
  const defaultType = DEFAULT_TYPES.has(source.defaultType) ? source.defaultType : DEFAULT_PREFERENCES.defaultType;
  const defaultCategory = source.defaultCategory === null || (typeof source.defaultCategory === "string" && source.defaultCategory.length <= 60)
    ? source.defaultCategory
    : DEFAULT_PREFERENCES.defaultCategory;
  const quickAmounts = Array.isArray(source.quickAmounts)
    && source.quickAmounts.length >= 1
    && source.quickAmounts.length <= 6
    && source.quickAmounts.every((n) => Number.isInteger(n) && n > 0 && n <= MAX_QUICK_AMOUNT)
    ? source.quickAmounts.slice()
    : [...DEFAULT_QUICK_AMOUNTS];
  const hiddenCategories = isCategoryArray(source.hiddenCategories)
    ? source.hiddenCategories.slice()
    : [];
  const rawOrder = source.categoryOrder && typeof source.categoryOrder === "object" && !Array.isArray(source.categoryOrder)
    ? { ...DEFAULT_PREFERENCES.categoryOrder, ...source.categoryOrder }
    : DEFAULT_PREFERENCES.categoryOrder;
  const categoryOrder = isCategoryArray(rawOrder.expense) && isCategoryArray(rawOrder.income)
    ? { expense: rawOrder.expense.slice(), income: rawOrder.income.slice() }
    : { expense: [], income: [] };
  const lastBackupAt = source.lastBackupAt === null || (Number.isInteger(source.lastBackupAt) && source.lastBackupAt >= 0)
    ? source.lastBackupAt
    : DEFAULT_PREFERENCES.lastBackupAt;
  const currency = typeof source.currency === "string" && isSupportedCurrency(source.currency)
    ? source.currency
    : DEFAULT_PREFERENCES.currency;

  return {
    monthStartDay,
    defaultType,
    defaultCategory,
    quickAmounts,
    hiddenCategories,
    categoryOrder,
    lastBackupAt,
    currency,
  };
};

/** Validates a stored category -> minor-unit limit map without pulling Zod into the boot bundle. */
export const parseBudgetLimits = (raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid budget limits");
  }
  const entries = Object.entries(raw);
  if (entries.length > 40) throw new Error("Too many budgets");
  const result = {};
  for (const [key, value] of entries) {
    if (typeof key !== "string" || key.length < 1 || key.length > 60) {
      throw new Error("Invalid budget category");
    }
    if (typeof value !== "number" || !Number.isInteger(value) || value <= 0 || value > MAX_AMOUNT_MINOR) {
      throw new Error("Invalid budget limit");
    }
    Object.defineProperty(result, key, { value, enumerable: true, writable: true, configurable: true });
  }
  return result;
};
