import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fsMocks = vi.hoisted(() => ({
  deleteFile: vi.fn(),
  stat: vi.fn(),
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Library: "LIBRARY" },
  Encoding: { UTF8: "utf8" },
  Filesystem: {
    deleteFile: (...args) => fsMocks.deleteFile(...args),
    stat: (...args) => fsMocks.stat(...args),
  },
}));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => ({ currentUser: null, loading: false }) }));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key) => key, i18n: { language: "it" } }) }));

import { createMemoryBackend, fileBackend, setLocalBackend } from "../src/utils/localArchive.js";
import { createLocalStore, deleteLocalData, getLocalStore, releaseLocalStore } from "../src/services/localStore.js";
import { copyAccountToLocal, importBackupIntoAccount, undoLocalCopy } from "../src/services/localData.js";
import { setCurrentVault, vaultRecord } from "../src/services/vaultSession.js";
import { BackupService } from "../src/services/backupService.js";
import { TransactionService } from "../src/services/transactionService.jsx";
import { PlanningService } from "../src/services/planningService.js";
import { buildAccountExport, parseAccountBackup, parseAccountBackupFile } from "../src/utils/accountExport.js";
import {
  MIN_PASSCODE_LENGTH, SEALED_BACKUP_FORMAT, createSeal, exportSealKey, isSealed, openSealWithKey, openSealedBackup,
  passcodeProblem, sealBackup, sealSnapshot,
} from "../src/utils/localSeal.js";
import {
  IMPORT_DECLINED_PREFIX, IMPORT_SNOOZE_PREFIX, LOCAL_IMPORT_SIGNUP_KEY, LOCAL_MODE_KEY, LOCAL_OWNER_KEY, LOCAL_USER,
  canImportLocalFor, claimLocalOwner, isLocalOwner, markLocalImportSignup,
} from "../src/utils/localMode.js";
import { BACKUP_SNOOZE_KEY, BACKUP_MIN_ITEMS, VOLATILE_STALE_DAYS, needsBackupReminder } from "../src/utils/backupReminder.js";
import { UNLOCK_FAILURES_KEY } from "../src/utils/localUnlockThrottle.js";
import { UnifiedTransactionProvider, useUnifiedTransactions } from "../src/context/UnifiedTransactionProvider.jsx";

const CODE = "orange-boat";
const SLOW = 30_000;
const RULE_ID = "00000000-0000-4000-8000-00000000000a";
const ACCOUNT = { uid: "00000000-0000-4000-8000-0000000000aa", email: "ada@example.com", emailVerified: true, metadata: {} };
const row = (id, extra = {}) => ({
  id, user_id: "local", type: "expense", amount_minor: 1250, currency: "EUR", description: `Movement ${id}`,
  category: "altro", date_key: "2026-11-20", schema_version: 2, created_at: "2026-11-20T10:00:00.000Z", ...extra,
});
const rejection = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("Expected a rejection");
};
const localBackup = (transactions = [], extra = {}) => buildAccountExport({
  user: LOCAL_USER, profileName: "", recurring: [], budgets: {}, preferences: null,
  transactions: transactions.map((id) => ({
    id, type: "expense", amountMinor: 1250, currency: "EUR", description: id, category: "altro", dateKey: "2026-11-20",
  })),
  ...extra,
});

let backend;
beforeEach(() => {
  localStorage.clear();
  backend = createMemoryBackend();
  setLocalBackend(backend);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  cleanup();
  setCurrentVault(null);
  await releaseLocalStore();
  setLocalBackend(null);
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("codes for the local data", () => {
  it("asks for at least eight characters, not only digits", async () => {
    expect(MIN_PASSCODE_LENGTH).toBe(8);
    expect(passcodeProblem("abc12")).toBe("too-short");
    expect(passcodeProblem("12345678")).toBe("only-digits");
    expect(passcodeProblem("1234567a")).toBeNull();
    await expect(createSeal("123456789012")).rejects.toThrow();
  });

  it("still opens data protected with a six-digit code set before the rule", async () => {
    // Written by the previous version with the code "123456".
    const legacy = {
      format: "ducat-local-sealed", version: 1, revision: 2, salt: "u3uwVkW7ECdnsrberRVv9g==",
      wrapped: "YL50OBseUQnbah8zfQjyVP6jcEHIS80eAOAki1TEOYnjFD5HLqWtyQJP7oGNVxoxCbOmxn6eq9Kl4kSZ",
      payload: "iUK3fZK3yayDhAA/lNkWBPvDah6uQDmBN0lN8sxhVdrcOvTIYmJrmzbgLDj2trM1kwpdf31hUtkFPHa1tbQDoEqPyplzzbnjXq01HlAsKVKdrJHbwtquyKBIG/T/qQ5DkBxkrKunETCyaPzGTUQWw+XXeaLRSLChW0JHrw==",
    };
    const store = await createLocalStore({ backend: createMemoryBackend(legacy), passcode: "123456" });
    expect(await store.read(({ list }) => list("transactions").map((item) => item.id))).toEqual(["local_old"]);
    // A new code follows the new rule.
    await expect(store.protect("654321")).rejects.toThrow();
    store.close();
  }, SLOW);
});

describe("Face ID key for the local data", () => {
  it("opens the protected data with the key remembered on the device", async () => {
    const store = await createLocalStore({ backend });
    await store.change(() => ({ changes: [vaultRecord("transactions", "local_a", row("local_a"))] }));
    expect(await store.exportKey()).toBeNull();
    await store.protect(CODE);
    const key = await store.exportKey();
    store.close();

    const reopened = await createLocalStore({ backend, key });
    expect(await reopened.read(({ list }) => list("transactions").map((item) => item.id))).toEqual(["local_a"]);
    reopened.close();

    expect((await rejection(createLocalStore({ backend, key: btoa("x".repeat(32)) }))).code).toBe("local-wrong-key");
  }, SLOW);

  it("refuses a key that does not fit the payload", async () => {
    const seal = await createSeal(CODE);
    const sealed = await sealSnapshot(seal, { format: "ducat-local", version: 1, revision: 3, records: {} });
    const other = await exportSealKey(await createSeal("another-code"));
    expect((await rejection(openSealWithKey(sealed, other))).code).toBe("local-wrong-key");
    expect(isSealed(sealed)).toBe(true);
    expect((await openSealWithKey(sealed, await exportSealKey(seal))).header).toEqual(seal.header);
  }, SLOW);
});

describe("backups of local data protected by a code", () => {
  it("are sealed, and open with this device's key or with the code", async () => {
    const store = await getLocalStore();
    await store.change(() => ({ changes: [vaultRecord("transactions", "local_secret", row("local_secret"))] }));
    setCurrentVault(store);
    const plain = await BackupService.fetch(LOCAL_USER, "");
    expect(plain.schemaVersion).toBe(2);

    await store.protect(CODE);
    const sealed = await BackupService.fetch(LOCAL_USER, "");
    expect(sealed.format).toBe(SEALED_BACKUP_FORMAT);
    expect(JSON.stringify(sealed)).not.toContain("local_secret");

    // Here the device key opens it without asking.
    const here = await parseAccountBackupFile(JSON.stringify(sealed), "local");
    expect(here.transactions.map(({ id }) => id)).toEqual(["local_secret"]);

    // In an account (no local key at hand) the code is needed.
    setCurrentVault(null);
    expect((await rejection(parseAccountBackupFile(JSON.stringify(sealed), ACCOUNT.uid))).code).toBe("local-locked");
    expect((await rejection(parseAccountBackupFile(JSON.stringify(sealed), ACCOUNT.uid, { passcode: "nope-nope" }))).code)
      .toBe("local-wrong-passcode");
    const opened = await parseAccountBackupFile(JSON.stringify(sealed), ACCOUNT.uid, { passcode: CODE });
    expect(opened.account.uid).toBe("local");
  }, SLOW);

  it("open with the code after the data key changed", async () => {
    const before = await createSeal(CODE);
    const backup = await sealBackup(before, { hello: "world" });
    const after = await createSeal("new-code-42");
    expect((await rejection(openSealedBackup(backup, { seal: after }))).code).toBe("local-locked");
    expect(await openSealedBackup(backup, { seal: after, passcode: CODE })).toEqual({ hello: "world" });
  }, SLOW);
});

describe("backups saved without an account", () => {
  it("are accepted by an account only on request, and never another account's", () => {
    const backup = localBackup(["local_a"]);
    expect(() => parseAccountBackup(backup, ACCOUNT.uid)).toThrow(/another account/);
    expect(parseAccountBackup(backup, ACCOUNT.uid, { allowLocal: true }).account.uid).toBe("local");
    const other = { ...backup, account: { uid: "someone-else" } };
    expect(() => parseAccountBackup(other, ACCOUNT.uid, { allowLocal: true })).toThrow(/another account/);
  });

  it("join the account like the local data, without the examples", async () => {
    const addBatch = vi.spyOn(TransactionService, "addBatch").mockResolvedValue({ imported: 1, duplicates: 0, failed: [] });
    const importRecurring = vi.spyOn(PlanningService, "importRecurring").mockResolvedValue();
    const saveBudgets = vi.spyOn(PlanningService, "saveBudgets").mockResolvedValue();
    const savePreferences = vi.spyOn(PlanningService, "savePreferences").mockResolvedValue();
    const backup = localBackup(["local_a", "local_sample-fuel"], {
      recurring: [{ id: RULE_ID, type: "expense", amountMinor: 900, currency: "EUR", description: "Gym", category: "altro", frequency: "monthly", anchorDateKey: "2026-11-01", nextIndex: 1, mode: "auto", paused: false }],
      budgets: { supermercato: 30000 },
    });

    const result = await BackupService.restore(ACCOUNT, backup);
    expect(result).toEqual({ transactions: 1, recurring: 1 });
    expect(addBatch.mock.calls[0][1].map((item) => item.clientRequestId)).toEqual(["a"]);
    expect(importRecurring).toHaveBeenCalledWith(ACCOUNT.uid, expect.objectContaining({ id: RULE_ID }));
    expect(saveBudgets).not.toHaveBeenCalled();

    await BackupService.restore(ACCOUNT, backup, { restoreSettings: true });
    expect(saveBudgets).toHaveBeenCalledWith(ACCOUNT.uid, { supermercato: 30000 });
    expect(savePreferences).toHaveBeenCalled();
  });

  it("report a partial restore as a failure to retry", async () => {
    vi.spyOn(TransactionService, "addBatch").mockResolvedValue({ imported: 0, duplicates: 0, failed: [{}] });
    await expect(importBackupIntoAccount({ uid: ACCOUNT.uid, backup: localBackup(["local_a"]) })).rejects.toThrow(/could not be restored/);
  });

  it("replace the examples when restored without an account", async () => {
    const store = await getLocalStore();
    await store.change(() => ({ changes: [vaultRecord("transactions", "local_sample-fuel", row("local_sample-fuel"))] }));
    setCurrentVault(store);
    const result = await BackupService.restore(LOCAL_USER, localBackup(["local_a"]));
    expect(result.transactions).toBe(1);
    expect(Object.keys(backend.peek().records.transactions)).toEqual(["local_a"]);
  });
});

describe("leaving an account with a copy on the device", () => {
  const snapshot = {
    transactions: [
      { id: `${ACCOUNT.uid}_abc`, type: "income", amountMinor: 5000, currency: "EUR", description: "Pay", category: "stipendio", dateKey: "2026-11-02" },
      { id: `${ACCOUNT.uid}_rec-${RULE_ID}-2026-11-01`, type: "expense", amountMinor: 900, currency: "EUR", description: "Gym", category: "altro", dateKey: "2026-11-01" },
    ],
    recurring: [{ id: RULE_ID, type: "expense", amountMinor: 900, currency: "EUR", description: "Gym", category: "altro", frequency: "monthly", anchorDateKey: "2026-11-01", nextIndex: 1, mode: "auto", paused: false }],
    budgets: { supermercato: 30000 },
    preferences: { currency: "EUR", monthStartDay: 27 },
  };

  it("copies everything with ids that lead back to the same account rows", async () => {
    const store = await getLocalStore();
    await store.change(() => ({ changes: [vaultRecord("preferences", "settings", { monthStartDay: 1, lastBackupAt: 5 })] }));
    await copyAccountToLocal({ uid: ACCOUNT.uid, store, snapshot });
    const records = backend.peek().records;
    expect(Object.keys(records.transactions).sort()).toEqual(["local_abc", `local_rec-${RULE_ID}-2026-11-01`]);
    expect(records.transactions.local_abc).toMatchObject({ user_id: "local", amount_minor: 5000 });
    expect(Object.keys(records.recurring)).toEqual([RULE_ID]);
    expect(records.budgets.settings).toEqual({ supermercato: 30000 });
    expect(records.preferences.settings).toMatchObject({ monthStartDay: 27, lastBackupAt: 5 });
  });

  it("undoes the copy, leaving what the device held before", async () => {
    const store = await getLocalStore();
    await store.change(() => ({ changes: [
      vaultRecord("transactions", "local_mine", row("local_mine")),
      vaultRecord("budgets", "settings", { trasporti: 1000 }),
    ] }));
    const undo = await copyAccountToLocal({ uid: ACCOUNT.uid, store, snapshot });
    await undoLocalCopy(store, undo);
    const records = backend.peek().records;
    expect(Object.keys(records.transactions)).toEqual(["local_mine"]);
    expect(records.recurring).toEqual({});
    expect(records.budgets.settings).toEqual({ trasporti: 1000 });
    expect(records.preferences).toEqual({});
  });

  it("writes nothing when a row is invalid", async () => {
    const store = await getLocalStore();
    const broken = { ...snapshot, transactions: [...snapshot.transactions, { id: `${ACCOUNT.uid}_bad`, type: "nope" }] };
    await expect(copyAccountToLocal({ uid: ACCOUNT.uid, store, snapshot: broken })).rejects.toThrow();
    expect(backend.peek()).toBeNull();
  });
});

describe("deleting the local data", () => {
  it("forgets what only made sense with it, once the data is gone", async () => {
    const store = await getLocalStore();
    await store.change(() => ({ changes: [vaultRecord("transactions", "local_a", row("local_a"))] }));
    for (const key of [BACKUP_SNOOZE_KEY, UNLOCK_FAILURES_KEY, LOCAL_OWNER_KEY, LOCAL_IMPORT_SIGNUP_KEY, `${IMPORT_SNOOZE_PREFIX}u1`, `${IMPORT_DECLINED_PREFIX}u2`, LOCAL_MODE_KEY]) {
      localStorage.setItem(key, "1");
    }
    localStorage.setItem("ducat-unrelated", "kept");
    const order = [];
    await deleteLocalData({ onCleared: () => order.push(store.isOpen() ? "cleared-open" : "cleared-closed") });
    expect(order).toEqual(["cleared-open"]);
    expect(store.isOpen()).toBe(false);
    expect(backend.peek()).toBeNull();
    expect(Object.keys(localStorage)).toEqual(["ducat-unrelated"]);
  });

  it("changes nothing when the data cannot be deleted", async () => {
    const store = await getLocalStore();
    localStorage.setItem(LOCAL_OWNER_KEY, "ada@example.com");
    backend.clear = vi.fn().mockRejectedValue(new Error("disk"));
    const onCleared = vi.fn();
    await expect(deleteLocalData({ onCleared })).rejects.toThrow("disk");
    expect(onCleared).not.toHaveBeenCalled();
    expect(store.isOpen()).toBe(true);
    expect(localStorage.getItem(LOCAL_OWNER_KEY)).toBe("ada@example.com");
  });
});

describe("who the local data belongs to", () => {
  it("keeps the first claim, unless a sign-up waiting for confirmation replaces it", () => {
    expect(isLocalOwner("anyone@example.com")).toBe(true);
    claimLocalOwner(" Ada@Example.com ");
    claimLocalOwner("bob@example.com");
    expect(isLocalOwner("ada@example.com")).toBe(true);
    expect(isLocalOwner("bob@example.com")).toBe(false);
    claimLocalOwner("bob@example.com", { replace: true });
    expect(isLocalOwner("bob@example.com")).toBe(true);
  });

  it("allows local import only for an account newly registered on this device", () => {
    expect(canImportLocalFor("ada@example.com")).toBe(false);
    claimLocalOwner("ada@example.com");
    expect(canImportLocalFor("ada@example.com")).toBe(false);
    markLocalImportSignup(" Ada@Example.com ");
    expect(canImportLocalFor("ada@example.com")).toBe(true);
    expect(canImportLocalFor("bob@example.com")).toBe(false);
  });
});

describe("mobile local archive deletion", () => {
  beforeEach(() => {
    fsMocks.deleteFile.mockReset();
    fsMocks.stat.mockReset();
  });

  it("ignores a missing temp file even when native deleteFile returns a generic localized error", async () => {
    fsMocks.deleteFile.mockImplementation(async ({ path }) => {
      if (path.endsWith(".tmp.json")) {
        throw Object.assign(new Error("'deleteFile' failed with: Non è stato possibile rimuovere il file."), { code: "OS-PLUG-FILE-0013" });
      }
    });
    fsMocks.stat.mockRejectedValue(Object.assign(new Error("missing"), { code: "OS-PLUG-FILE-0008" }));
    await expect(fileBackend.clear()).resolves.toBeUndefined();
    expect(fsMocks.deleteFile).toHaveBeenCalledTimes(2);
    expect(fsMocks.stat).toHaveBeenCalledTimes(1);
  });

  it("still fails clear when the file remains on disk", async () => {
    fsMocks.deleteFile.mockRejectedValue(Object.assign(new Error("permission denied"), { code: "OS-PLUG-FILE-0013" }));
    fsMocks.stat.mockResolvedValue({ type: "file", size: 10 });
    await expect(fileBackend.clear()).rejects.toThrow("permission denied");
  });
});

describe("backup reminder when the browser may evict the data", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 5);

  it("asks for a new backup every week instead of every month", () => {
    expect(needsBackupReminder({ itemCount: BACKUP_MIN_ITEMS - 1, lastBackupAt: null, volatile: true, now })).toBe(false);
    expect(needsBackupReminder({ itemCount: BACKUP_MIN_ITEMS, lastBackupAt: null, volatile: true, now })).toBe(true);
    expect(needsBackupReminder({ itemCount: 3, lastBackupAt: now - (VOLATILE_STALE_DAYS + 1) * DAY, volatile: true, now })).toBe(true);
    expect(needsBackupReminder({ itemCount: 3, lastBackupAt: now - (VOLATILE_STALE_DAYS - 1) * DAY, volatile: true, now })).toBe(false);
    expect(needsBackupReminder({ itemCount: 3, lastBackupAt: now - (VOLATILE_STALE_DAYS + 1) * DAY, now })).toBe(false);
  });

  it("knows whether the browser promised to keep the data", async () => {
    backend.requestPersistence = async () => false;
    localStorage.setItem(LOCAL_MODE_KEY, "true");
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.ownerId).toBe("local"));
    await waitFor(() => expect(result.current.localPersistent).toBe(false));
    await act(async () => { await Promise.resolve(); });
  });
});
