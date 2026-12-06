import { saveFile } from "./saveFile.js";
import { getTransactionAmountMinor, minorToMajor } from "./money.js";
import { coerceDateKey } from "./dateUtils.js";
import { z } from "zod";
import { currentVault } from "../services/vaultSession.js";
import { LOCAL_USER_ID } from "./localMode.js";
import { isSealedBackup, openSealedBackup } from "./localSeal.js";
import { transactionV2InputSchema } from "../schemas/transaction.jsx";
import { DEFAULT_PREFERENCES, budgetLimitsSchema, preferencesSchema, recurringInputSchema } from "../schemas/planning.js";

const backupSchema = z.object({
  schemaVersion: z.literal(2),
  account: z.object({ uid: z.string().min(1) }),
  transactions: z.array(transactionV2InputSchema.extend({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
  })).max(100000),
  recurring: z.array(recurringInputSchema.extend({ id: z.uuid() })).max(10000).default([]),
  budgets: budgetLimitsSchema.default({}),
  preferences: preferencesSchema.partial().nullable().default(null),
});

/**
 * Validate before writing: a backup can only be restored into its original
 * account. With `allowLocal`, an account also accepts a backup saved without
 * an account (the local mode), which joins it like the local data does.
 */
export const parseAccountBackup = (raw, userId, { allowLocal = false } = {}) => {
  const parsed = backupSchema.parse(typeof raw === "string" ? JSON.parse(raw) : raw);
  const accepted = parsed.account.uid === userId || (allowLocal && parsed.account.uid === LOCAL_USER_ID);
  if (!accepted) throw Object.assign(new Error("Backup belongs to another account"), { code: "backup/wrong-account" });
  for (const rows of [parsed.transactions, parsed.recurring]) {
    if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error("Duplicate backup ids");
  }
  parsed.preferences = preferencesSchema.parse({ ...DEFAULT_PREFERENCES, ...parsed.preferences });
  return parsed;
};

/**
 * Reads a backup file for `userId`. A backup of local data protected by a code
 * opens with this device's key when it still fits, otherwise with `passcode`
 * (`local-locked` without it, `local-wrong-passcode` when wrong).
 */
export const parseAccountBackupFile = async (raw, userId, { passcode = null } = {}) => {
  const backup = JSON.parse(raw);
  if (isSealedBackup(backup)) {
    const local = currentVault(LOCAL_USER_ID);
    const content = local?.openBackup ? await local.openBackup(backup, passcode) : await openSealedBackup(backup, { passcode });
    return parseAccountBackup(content, userId, { allowLocal: true });
  }
  if (backup?.format !== "ducat-encrypted-backup") return parseAccountBackup(backup, userId, { allowLocal: true });
  const vault = currentVault(userId);
  if (!vault?.open || backup.version !== 1 || typeof backup.ciphertext !== "string") throw new Error("Invalid encrypted backup");
  return parseAccountBackup(await vault.open(backup.ciphertext, "backup"), userId);
};

export const buildAccountExport = ({ user, profileName, transactions, recurring = [], budgets = {}, preferences = null, exportedAt = new Date() }) => ({
  schemaVersion: 2,
  exportedAt: exportedAt.toISOString(),
  account: {
    uid: user.uid,
    email: user.email || null,
    displayName: profileName || user.displayName || null,
    emailVerified: Boolean(user.emailVerified),
    createdAt: user.metadata?.creationTime || null,
  },
  recurring: recurring.map(({ id, type, amountMinor, currency, description, category, frequency, anchorDateKey, nextIndex, mode, paused }) => ({
    id, type, amountMinor, currency, description, category, frequency, anchorDateKey, nextIndex, mode, paused,
  })),
  budgets,
  preferences,
  transactions: transactions.map((transaction) => {
    const amountMinor = getTransactionAmountMinor(transaction);
    return {
      id: transaction.id,
      amountMinor,
      amount: minorToMajor(amountMinor),
      currency: transaction.currency || "EUR",
      description: transaction.description,
      dateKey: transaction.dateKey || coerceDateKey(transaction.date),
      category: transaction.category,
      type: transaction.type,
      schemaVersion: transaction.schemaVersion || 1,
    };
  }),
});

export const downloadJson = (value, filename) => {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json;charset=utf-8" });
  return saveFile(blob, filename);
};
