import { readLocalValue } from "./storage.js";

/**
 * The keys of the old demo mode, which kept up to ten movements in local
 * storage. They are read once, converted into the local mode by
 * services/localData.js (migrateLegacyDemo) and removed.
 */
export const LEGACY_DEMO_FLAG_KEY = "ducat-demo-enabled";
const TRANSACTIONS_KEY = "ducat-demo-transactions";
const RECURRING_KEY = "ducat-demo-recurring";
const BUDGETS_KEY = "ducat-demo-budgets";
const PREFERENCES_KEY = "ducat-demo-preferences";
const IMPORT_OWNER_KEY = "ducat-demo-import-owner";

export const LEGACY_DEMO_KEYS = Object.freeze([
  LEGACY_DEMO_FLAG_KEY, TRANSACTIONS_KEY, RECURRING_KEY, BUDGETS_KEY, PREFERENCES_KEY, IMPORT_OWNER_KEY,
]);

const readJson = (key) => {
  try {
    return JSON.parse(readLocalValue(key) || "null");
  } catch {
    return null;
  }
};

/** Whether the old demo was in use, so the app opens in the local mode. */
export const wasLegacyDemoEnabled = () => readLocalValue(LEGACY_DEMO_FLAG_KEY) === "true";

/** The old demo's data, or null when this device never used it. */
export const readLegacyDemo = () => {
  if (!LEGACY_DEMO_KEYS.some((key) => readLocalValue(key) !== null)) return null;
  const transactions = readJson(TRANSACTIONS_KEY);
  const recurring = readJson(RECURRING_KEY);
  const budgets = readJson(BUDGETS_KEY);
  const preferences = readJson(PREFERENCES_KEY);
  return {
    enabled: wasLegacyDemoEnabled(),
    transactions: Array.isArray(transactions) ? transactions.filter((item) => item && typeof item === "object") : [],
    recurring: Array.isArray(recurring) ? recurring.filter((item) => item && typeof item === "object") : [],
    budgets: budgets && typeof budgets === "object" && !Array.isArray(budgets) ? budgets : {},
    preferences: preferences && typeof preferences === "object" && !Array.isArray(preferences) ? preferences : {},
  };
};
