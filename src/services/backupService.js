import { supabase, unwrap } from "../utils/supabaseClient.js";
import { buildAccountExport, parseAccountBackup } from "../utils/accountExport.js";
import { TransactionService, toTransactionRow, transactionRecord } from "./transactionService.jsx";
import { fromRecurringRow, toRecurringRow } from "./planningService.js";
import { budgetLimitsSchema, normalizePreferences } from "../schemas/planning.js";
import { currentVault, vaultRecord } from "./vaultSession.js";
import { emitLocalChange } from "./changeEvents.js";
import { LOCAL_USER_ID, isSampleId } from "../utils/localMode.js";

const assertVerified = (user) => {
  if (!user?.uid || !user.emailVerified) throw new Error("Verified account required");
};

/** Every movement, rule and setting of `user`, read fresh from its source. */
const readSnapshot = async (user) => {
  const vault = currentVault(user.uid);
  const snapshot = vault ? await vault.read(({ list, get }) => ({
    transactions: list("transactions"),
    recurring: list("recurring"),
    budgets: get("budgets", "settings"),
    preferences: get("preferences", "settings"),
  }), true) : unwrap(await supabase.rpc("read_account_backup"));
  // Legacy or partially invalid settings must not make the whole backup fail.
  const storedBudgets = budgetLimitsSchema.safeParse(snapshot.budgets);
  return {
    transactions: snapshot.transactions.map(TransactionService.normalizeRow),
    recurring: snapshot.recurring.map(fromRecurringRow),
    budgets: storedBudgets.success ? storedBudgets.data : {},
    preferences: normalizePreferences(snapshot.preferences),
  };
};

export const BackupService = {
  read: async (user) => {
    assertVerified(user);
    return readSnapshot(user);
  },

  fetch: async (user, profileName) => {
    assertVerified(user);
    const vault = currentVault(user.uid);
    const payload = buildAccountExport({ user, profileName, ...(await readSnapshot(user)) });
    parseAccountBackup(payload, user.uid);
    if (vault?.seal) return { format: "ducat-encrypted-backup", version: 1, ciphertext: await vault.seal(payload, "backup") };
    // The local mode seals its backup like its data when a code protects it; otherwise it is plain.
    return (await vault?.sealBackup?.(payload)) || payload;
  },

  restore: async (user, raw, { restoreSettings = false } = {}) => {
    assertVerified(user);
    const backup = parseAccountBackup(raw, user.uid, { allowLocal: true });
    // Saved without an account: it joins the account the way the local data does.
    if (backup.account.uid === LOCAL_USER_ID && user.uid !== LOCAL_USER_ID) {
      const { importBackupIntoAccount } = await import("./localData.js");
      return importBackupIntoAccount({ uid: user.uid, backup, restoreSettings });
    }
    const vault = currentVault(user.uid);
    if (vault) return vault.change(({ get, list }) => {
      const transactions = backup.transactions.filter(({ id }) => !get("transactions", id));
      const recurring = backup.recurring.filter(({ id }) => !get("recurring", id));
      const timestamp = new Date().toISOString();
      const changes = [
        ...transactions.map((item) => transactionRecord(item.id, user.uid, toTransactionRow(item))),
        ...recurring.map((item) => vaultRecord("recurring", item.id, {
          ...toRecurringRow(item), id: item.id, user_id: user.uid, created_at: timestamp, updated_at: timestamp,
        })),
      ];
      // Without an account, the person's own data takes the place of the examples shown at the start.
      if (vault.isLocal && (backup.transactions.length || backup.recurring.length)) {
        const restored = new Set(backup.transactions.map(({ id }) => id));
        for (const row of list("transactions")) {
          if (isSampleId(row.id) && !restored.has(row.id)) changes.push(vaultRecord("transactions", row.id, null));
        }
      }
      if (restoreSettings) changes.push(vaultRecord("budgets", "settings", backup.budgets), vaultRecord("preferences", "settings", backup.preferences));
      return { changes, result: { transactions: transactions.length, recurring: recurring.length } };
    });
    const result = unwrap(await supabase.rpc("restore_account_backup", {
      p_backup: backup, p_restore_settings: restoreSettings,
    }));
    TransactionService.invalidateCache();
    for (const topic of ["transactions", "recurring", "budgets", "preferences"]) emitLocalChange(topic);
    return result;
  },
};
