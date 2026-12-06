import { isValidCurrency, MAX_AMOUNT_MINOR } from "./money.js";
import { isValidDateKey } from "./planning.js";
import {
  DEFAULT_PREFERENCES,
  type Frequency,
  type Ledger,
  type LedgerPreferences,
  type Movement,
  type MovementType,
  type RecurringRule,
  type RuleMode,
} from "./types.js";

export const MAX_BACKUP_BYTES = 14 * 1024 * 1024;

export interface BackupDocument {
  schemaVersion: 2;
  exportedAt: string;
  account: { uid: string; emailVerified: boolean };
  transactions: Record<string, unknown>[];
  recurring: Record<string, unknown>[];
  budgets: Record<string, number>;
  preferences: Record<string, unknown>;
}

export function encodePreferences(preferences: LedgerPreferences, currency: string): Record<string, unknown> {
  return {
    monthStartDay: preferences.monthStartDay,
    defaultType: preferences.defaultType,
    defaultCategory: preferences.defaultCategory,
    quickAmounts: preferences.quickAmounts,
    hiddenCategories: preferences.hiddenCategories,
    categoryOrder: {
      expense: preferences.expenseOrder,
      income: preferences.incomeOrder,
    },
    lastBackupAt: preferences.lastBackupAt,
    currency,
  };
}

export function encodeLedgerBackup(
  ledger: Ledger,
  owner = ledger.owner,
  exportedAt = new Date().toISOString(),
): BackupDocument {
  return {
    schemaVersion: 2,
    exportedAt,
    account: { uid: owner, emailVerified: owner !== "local" },
    transactions: ledger.movements.map((m) => ({
      id: m.id,
      type: m.type,
      amountMinor: m.amountMinor,
      amount: m.amountMinor / 100,
      description: m.description,
      dateKey: m.dateKey,
      category: m.category,
      currency: m.currency,
      schemaVersion: 2,
    })),
    recurring: ledger.recurring.map((r) => ({
      id: r.id,
      type: r.type,
      amountMinor: r.amountMinor,
      description: r.description,
      category: r.category,
      currency: r.currency,
      anchorDateKey: r.anchorDateKey,
      frequency: r.frequency,
      mode: r.mode,
      nextIndex: r.nextIndex,
      paused: r.paused,
    })),
    budgets: { ...ledger.budgets },
    preferences: encodePreferences(ledger.preferences, ledger.currency),
  };
}

function assertObject(val: unknown, label: string): Record<string, unknown> {
  if (!val || typeof val !== "object" || Array.isArray(val)) throw new Error(`Invalid ${label}`);
  return val as Record<string, unknown>;
}

function exactInt(val: unknown, label: string): number {
  if (typeof val !== "number" || !Number.isSafeInteger(val)) throw new Error(`Invalid ${label}`);
  return val;
}

export function decodeMovement(raw: unknown, defaultCurrency?: string): Movement {
  const obj = assertObject(raw, "movement");
  const id = String(obj.id ?? "");
  const type = obj.type as MovementType;
  const amountMinor = exactInt(obj.amountMinor, "amountMinor");
  const description = String(obj.description ?? "").trim();
  const dateKey = String(obj.dateKey ?? "").slice(0, 10);
  const category = String(obj.category ?? "").trim();
  const currency = String(obj.currency ?? defaultCurrency ?? "");

  if (
    !/^[A-Za-z0-9_-]{1,200}$/.test(id) ||
    (type !== "expense" && type !== "income") ||
    amountMinor < 1 || amountMinor > MAX_AMOUNT_MINOR ||
    !description || description.length > 200 ||
    !isValidDateKey(dateKey) ||
    !category || category.length > 60 ||
    !isValidCurrency(currency)
  ) {
    throw new Error("Invalid movement payload");
  }
  return { id, type, amountMinor, description, dateKey, category, currency };
}

export function decodeRecurringRule(raw: unknown): RecurringRule {
  const obj = assertObject(raw, "recurring rule");
  const id = String(obj.id ?? "");
  const type = obj.type as MovementType;
  const amountMinor = exactInt(obj.amountMinor, "amountMinor");
  const description = String(obj.description ?? "").trim();
  const category = String(obj.category ?? "").trim();
  const currency = String(obj.currency ?? "");
  const anchorDateKey = String(obj.anchorDateKey ?? "").slice(0, 10);
  const frequency = obj.frequency as Frequency;
  const mode = obj.mode as RuleMode;
  const nextIndex = exactInt(obj.nextIndex, "nextIndex");
  const paused = Boolean(obj.paused);

  if (
    !/^[0-9a-fA-F-]{36}$/.test(id) ||
    (type !== "expense" && type !== "income") ||
    amountMinor < 1 || amountMinor > MAX_AMOUNT_MINOR ||
    !description || description.length > 200 ||
    !category || category.length > 60 ||
    !isValidCurrency(currency) ||
    !isValidDateKey(anchorDateKey) ||
    !["weekly", "monthly", "yearly"].includes(frequency) ||
    !["confirm", "auto"].includes(mode) ||
    nextIndex < 0 || nextIndex > 10_000
  ) {
    throw new Error("Invalid recurring rule payload");
  }
  return { id, type, amountMinor, description, category, currency, anchorDateKey, frequency, mode, nextIndex, paused };
}

export function decodePreferences(raw: unknown): LedgerPreferences {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const monthStartDay = obj.monthStartDay != null ? exactInt(obj.monthStartDay, "monthStartDay") : 1;
  const defaultType = (obj.defaultType as LedgerPreferences["defaultType"]) ?? "last";
  const defaultCategory = obj.defaultCategory == null ? null : String(obj.defaultCategory);
  const quickAmounts = Array.isArray(obj.quickAmounts)
    ? obj.quickAmounts.map((n) => exactInt(n, "quickAmount"))
    : [...DEFAULT_PREFERENCES.quickAmounts];
  const hiddenCategories = Array.isArray(obj.hiddenCategories) ? obj.hiddenCategories.map(String) : [];
  const order = obj.categoryOrder && typeof obj.categoryOrder === "object" ? (obj.categoryOrder as Record<string, unknown>) : {};
  const expenseOrder = Array.isArray(order.expense) ? order.expense.map(String) : [];
  const incomeOrder = Array.isArray(order.income) ? order.income.map(String) : [];
  const lastBackupAt = obj.lastBackupAt == null ? null : exactInt(obj.lastBackupAt, "lastBackupAt");

  if (
    monthStartDay < 1 || monthStartDay > 31 ||
    !["last", "expense", "income"].includes(defaultType) ||
    (defaultCategory !== null && defaultCategory.length > 60) ||
    quickAmounts.length < 1 || quickAmounts.length > 6 ||
    quickAmounts.some((n) => n < 1 || n > 1_000_000_000) ||
    [hiddenCategories, expenseOrder, incomeOrder].some((arr) => arr.length > 40 || arr.some((s) => s.length < 1 || s.length > 60)) ||
    (lastBackupAt !== null && lastBackupAt < 0)
  ) {
    throw new Error("Invalid preferences payload");
  }

  return {
    monthStartDay,
    defaultType,
    defaultCategory,
    quickAmounts,
    hiddenCategories,
    expenseOrder,
    incomeOrder,
    lastBackupAt,
  };
}

export function decodeLedgerBackup(document: unknown, owner: string, acceptLocal = false): Ledger {
  const obj = assertObject(document, "backup");
  if (exactInt(obj.schemaVersion, "schemaVersion") !== 2) throw new Error("Unsupported backup schemaVersion");
  const account = assertObject(obj.account, "account");
  const source = String(account.uid ?? "");
  if (source !== owner && !(acceptLocal && source === "local")) throw new Error("Backup account mismatch");

  const settings = obj.preferences && typeof obj.preferences === "object" ? (obj.preferences as Record<string, unknown>) : {};
  const currency = typeof settings.currency === "string" && isValidCurrency(settings.currency) ? settings.currency : "EUR";

  if (!Array.isArray(obj.transactions)) throw new Error("Missing transactions");
  const rawRecurring = Array.isArray(obj.recurring) ? obj.recurring : [];
  if (obj.transactions.length > 100_000 || rawRecurring.length > 10_000) throw new Error("Backup exceeds limits");

  const movements = obj.transactions.map((t) => decodeMovement(t));
  const recurring = rawRecurring.map((r) => decodeRecurringRule(r));
  if (new Set(movements.map((m) => m.id)).size !== movements.length) throw new Error("Duplicate transaction IDs");
  if (new Set(recurring.map((r) => r.id)).size !== recurring.length) throw new Error("Duplicate recurring IDs");

  const rawBudgets = obj.budgets && typeof obj.budgets === "object" ? (obj.budgets as Record<string, unknown>) : {};
  const budgets: Record<string, number> = {};
  const budgetEntries = Object.entries(rawBudgets);
  if (budgetEntries.length > 40) throw new Error("Too many budget entries");
  for (const [key, val] of budgetEntries) {
    const limit = exactInt(val, "budget limit");
    if (key.length < 1 || key.length > 60 || limit < 1 || limit > MAX_AMOUNT_MINOR) {
      throw new Error("Invalid budget entry");
    }
    budgets[key] = limit;
  }

  return {
    currency,
    movements,
    recurring,
    budgets,
    preferences: decodePreferences(settings),
    owner,
  };
}

export function mergeLedgerBackup(target: Ledger, source: Ledger, restoreSettings: boolean): Ledger {
  const knownMoves = new Set(target.movements.map((m) => m.id));
  const knownRules = new Set(target.recurring.map((r) => r.id));
  return {
    currency: restoreSettings ? source.currency : target.currency,
    movements: [...target.movements, ...source.movements.filter((m) => !knownMoves.has(m.id))],
    recurring: [...target.recurring, ...source.recurring.filter((r) => !knownRules.has(r.id))],
    budgets: restoreSettings ? { ...source.budgets } : { ...target.budgets },
    preferences: restoreSettings ? { ...source.preferences } : { ...target.preferences },
    owner: target.owner,
  };
}
