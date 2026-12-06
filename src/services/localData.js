import { LOCAL_USER_ID, SAMPLE_PREFIX, isSampleId, setLocalModeEnabled } from "../utils/localMode.js";
import { vaultRecord } from "./vaultSession.js";
import { TransactionService, toTransactionRow, transactionRecord } from "./transactionService.jsx";
import { PlanningService, fromRecurringRow, toRecurringRow } from "./planningService.js";
import { transactionV2InputSchema } from "../schemas/transaction.jsx";
import { budgetLimitsSchema, preferencesSchema, recurringInputSchema } from "../schemas/planning.js";
import { getTransactionAmountMinor } from "../utils/money.js";
import { coerceDateKey, todayDateKey } from "../utils/dateUtils.js";
import { getAccountCurrency } from "../utils/currency.js";
import { deviceCurrency } from "../utils/currencyRegions.js";
import { LEGACY_DEMO_KEYS, readLegacyDemo } from "../utils/legacyDemo.js";
import { removeLocalValue } from "../utils/storage.js";

/**
 * What can happen to the local data besides the everyday writes: the first
 * examples, the onboarding plan, the conversion of the old demo and the move
 * into an account.
 */

const RECURRING = "recurring";
const PREFERENCES = "preferences";
const BUDGETS = "budgets";
const TRANSACTIONS = "transactions";
const OWNER_PREFIX = `${LOCAL_USER_ID}_`;

const safeId = (value) => String(value || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
const localId = (requestId) => `${OWNER_PREFIX}${safeId(requestId)}`;

const recurringRecord = (id, input, timestamp = new Date().toISOString()) => vaultRecord(RECURRING, id, {
  ...toRecurringRow(input), id, user_id: LOCAL_USER_ID, created_at: timestamp, updated_at: timestamp,
});

const SAMPLES = [
  { key: "salary", type: "income", amountMinor: 250000, label: "local.samples.salary", category: "stipendio" },
  { key: "groceries", type: "expense", amountMinor: 5000, label: "local.samples.groceries", category: "supermercato" },
  { key: "fuel", type: "expense", amountMinor: 2500, label: "local.samples.fuel", category: "trasporti" },
];

/** Adds three example movements dated today, unless the store already holds movements. */
export const seedSamples = (store, t) => store.change(({ list, get }) => {
  if (list(TRANSACTIONS).length) return { changes: [], result: false };
  const dateKey = todayDateKey();
  // The currency the person will see: the one chosen, or the one of the device region.
  const currency = get(PREFERENCES, "settings")?.currency || deviceCurrency();
  const changes = SAMPLES.map((sample) => transactionRecord(`${SAMPLE_PREFIX}${sample.key}`, LOCAL_USER_ID, toTransactionRow(
    transactionV2InputSchema.parse({
      type: sample.type, amountMinor: sample.amountMinor, currency, description: t(sample.label), category: sample.category, dateKey,
    }),
  )));
  return { changes, result: true };
});

/** Removes the example movements, leaving everything the person entered. */
export const removeSamples = (store) => store.change(({ list }) => ({
  changes: list(TRANSACTIONS).filter((row) => isSampleId(row.id)).map((row) => vaultRecord(TRANSACTIONS, row.id, null)),
}));

/**
 * Writes the onboarding choices (payday, currency, income and fixed costs,
 * first expense). Returns whether the store now holds anything of the person's.
 */
export const applyPlanToLocal = (store, plan) => store.change(({ get }) => {
  const timestamp = new Date().toISOString();
  const changes = [vaultRecord(PREFERENCES, "settings", { ...(get(PREFERENCES, "settings") || {}), ...plan.preferences })];
  for (const { input } of plan.rules) changes.push(recurringRecord(crypto.randomUUID(), input, timestamp));
  if (plan.transaction) {
    const { id, ...input } = plan.transaction;
    const transactionId = localId(`onboarding-${id}`);
    if (!get(TRANSACTIONS, transactionId)) changes.push(transactionRecord(transactionId, LOCAL_USER_ID, toTransactionRow(input)));
  }
  return { changes, result: plan.rules.length > 0 || Boolean(plan.transaction) };
});

const parseOr = (schema, value) => {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/**
 * Moves the data of the old demo (local storage) into the store, then forgets
 * it. Rows already in the store are kept, so running it twice changes nothing.
 * Returns whether the demo had anything.
 */
export const migrateLegacyDemo = async (store) => {
  const legacy = readLegacyDemo();
  if (!legacy) return false;
  await store.change(({ get }) => {
    const changes = [];
    const timestamp = new Date().toISOString();
    for (const item of legacy.transactions) {
      // A damaged entry is skipped, never allowed to stop the rest.
      let input = null;
      try {
        input = parseOr(transactionV2InputSchema, {
          amountMinor: getTransactionAmountMinor(item),
          currency: item.currency || getAccountCurrency(),
          description: item.description,
          dateKey: item.dateKey || coerceDateKey(item.date),
          category: item.category,
          type: item.type,
        });
      } catch {
        input = null;
      }
      if (!input || !item.id) continue;
      const sample = item.isSample ? String(item.id).replace(/^demo-/, "") : null;
      const id = sample ? `${SAMPLE_PREFIX}${safeId(sample)}` : localId(item.id);
      if (!get(TRANSACTIONS, id)) changes.push(transactionRecord(id, LOCAL_USER_ID, toTransactionRow(input)));
    }
    for (const rule of legacy.recurring) {
      const input = parseOr(recurringInputSchema, rule);
      if (!input || typeof rule.id !== "string" || get(RECURRING, rule.id)) continue;
      changes.push(recurringRecord(rule.id, input, timestamp));
    }
    const budgets = parseOr(budgetLimitsSchema, legacy.budgets);
    if (budgets && Object.keys(budgets).length && !get(BUDGETS, "settings")) changes.push(vaultRecord(BUDGETS, "settings", budgets));
    const preferences = parseOr(preferencesSchema.partial(), legacy.preferences);
    if (preferences && Object.keys(preferences).length) {
      changes.push(vaultRecord(PREFERENCES, "settings", { ...preferences, ...(get(PREFERENCES, "settings") || {}) }));
    }
    return { changes };
  });
  if (legacy.enabled) setLocalModeEnabled(true);
  LEGACY_DEMO_KEYS.forEach(removeLocalValue);
  return true;
};

/** Everything the person entered on this device, in the shapes the services use. */
export const readLocalSnapshot = (store) => store.read(({ list, get }) => ({
  transactions: list(TRANSACTIONS).filter((row) => !isSampleId(row.id)).flatMap((row) => {
    try { return [TransactionService.normalizeRow(row)]; } catch { return []; }
  }),
  recurring: list(RECURRING).flatMap((row) => {
    const rule = fromRecurringRow(row);
    const input = parseOr(recurringInputSchema, rule);
    return input ? [{ ...input, id: rule.id }] : [];
  }),
  budgets: parseOr(budgetLimitsSchema, get(BUDGETS, "settings") || {}) || {},
  preferences: parseOr(preferencesSchema.partial(), get(PREFERENCES, "settings") || {}) || {},
}));

/**
 * Copies `snapshot` (in the shapes of readLocalSnapshot) into the account
 * `uid`. Every movement and rule keeps its id, so a retry after a failure
 * never duplicates anything. `settings`: "merge" keeps what the account
 * already has, "replace" writes the snapshot's, "skip" leaves them alone.
 */
const importSnapshot = async ({ uid, snapshot, onProgress, settings = "merge" }) => {
  const items = snapshot.transactions.map((row) => ({
    type: row.type,
    amountMinor: row.amountMinor,
    currency: row.currency,
    description: row.description,
    category: row.category,
    dateKey: row.dateKey,
    // `local_rec-…` stays `<uid>_rec-…`: the movement remains tied to its rule.
    clientRequestId: row.id.startsWith(OWNER_PREFIX) ? row.id.slice(OWNER_PREFIX.length) : row.id,
  }));
  const result = items.length
    ? await TransactionService.addBatch(uid, items, { onProgress })
    : { imported: 0, duplicates: 0, failed: [] };
  let failedRules = 0;
  for (const rule of snapshot.recurring) {
    try {
      await PlanningService.importRecurring(uid, rule);
    } catch (error) {
      console.error("Unable to import a recurring rule", error);
      failedRules += 1;
    }
  }
  let settingsFailed = false;
  try {
    if (settings === "merge") {
      if (Object.keys(snapshot.budgets).length) await PlanningService.mergeBudgets(uid, snapshot.budgets);
      if (Object.keys(snapshot.preferences).length) await PlanningService.mergePreferences(uid, snapshot.preferences);
    } else if (settings === "replace") {
      await PlanningService.saveBudgets(uid, snapshot.budgets);
      if (Object.keys(snapshot.preferences).length) await PlanningService.savePreferences(uid, snapshot.preferences);
    }
  } catch (error) {
    console.error("Unable to import the local settings", error);
    settingsFailed = true;
  }
  return {
    imported: result.imported,
    duplicates: result.duplicates,
    failed: result.failed.length + failedRules + (settingsFailed ? 1 : 0),
    recurring: snapshot.recurring.length - failedRules,
  };
};

/**
 * Copies the local data into the account `uid`. Settings the account already
 * has win over the local ones. Returns what is still missing (`failed`), so
 * the caller removes the local copy only when nothing is.
 */
export const importLocalData = async ({ uid, store, onProgress }) => importSnapshot({
  uid, snapshot: await readLocalSnapshot(store), onProgress,
});

/**
 * Restores into the account `uid` a backup saved without an account (its
 * owner is LOCAL_USER_ID), the same way the local data moves into it: the
 * examples stay out and a retry duplicates nothing. Throws when something
 * could not be restored, so the person can simply try again.
 */
export const importBackupIntoAccount = async ({ uid, backup, restoreSettings = false }) => {
  const snapshot = {
    transactions: backup.transactions.filter((row) => !isSampleId(row.id)),
    recurring: backup.recurring,
    budgets: backup.budgets || {},
    preferences: backup.preferences || {},
  };
  const result = await importSnapshot({ uid, snapshot, settings: restoreSettings ? "replace" : "skip" });
  if (result.failed) throw new Error(`${result.failed} items of the backup could not be restored`);
  return { transactions: result.imported, recurring: result.recurring };
};

/**
 * Copies the data of the account `uid` (`snapshot`, as BackupService.read
 * returns it) into the local store, for whoever leaves the account and keeps
 * using Ducat on this device. Movements and rules keep their ids, so moving
 * them back into an account later duplicates nothing; the account's settings
 * win over those already on the device. Returns the changes that undo the
 * copy (see undoLocalCopy). Throws, writing nothing, when a row is invalid.
 */
export const copyAccountToLocal = ({ uid, store, snapshot }) => store.change(({ get }) => {
  const accountPrefix = `${safeId(uid)}_`;
  const timestamp = new Date().toISOString();
  const changes = [];
  const undo = [];
  const add = (kind, id, value) => {
    undo.push(vaultRecord(kind, id, get(kind, id) ?? null));
    changes.push(vaultRecord(kind, id, value));
  };
  for (const row of snapshot.transactions) {
    const id = localId(row.id.startsWith(accountPrefix) ? row.id.slice(accountPrefix.length) : row.id);
    if (get(TRANSACTIONS, id)) continue;
    const input = transactionV2InputSchema.parse({
      type: row.type, amountMinor: row.amountMinor, currency: row.currency,
      description: row.description, category: row.category, dateKey: row.dateKey,
    });
    add(TRANSACTIONS, id, transactionRecord(id, LOCAL_USER_ID, toTransactionRow(input)).value);
  }
  for (const rule of snapshot.recurring) {
    if (get(RECURRING, rule.id)) continue;
    const input = recurringInputSchema.parse(rule);
    add(RECURRING, rule.id, recurringRecord(rule.id, input, timestamp).value);
  }
  if (Object.keys(snapshot.budgets || {}).length) {
    const merged = budgetLimitsSchema.safeParse({ ...(get(BUDGETS, "settings") || {}), ...snapshot.budgets });
    add(BUDGETS, "settings", merged.success ? merged.data : budgetLimitsSchema.parse(snapshot.budgets));
  }
  if (snapshot.preferences && Object.keys(snapshot.preferences).length) {
    add(PREFERENCES, "settings", { ...(get(PREFERENCES, "settings") || {}), ...preferencesSchema.partial().parse(snapshot.preferences) });
  }
  return { changes, result: undo };
});

/** Puts back what copyAccountToLocal changed, when the account could not be left after all. */
export const undoLocalCopy = (store, undo) => store.change(() => ({ changes: undo || [] }));
