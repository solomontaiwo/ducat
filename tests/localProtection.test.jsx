import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: null,
  stopLocal: vi.fn(),
  stubUnified: false,
  notification: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  t: (key, options) => (options && Object.keys(options).length ? `${key}:${JSON.stringify(options)}` : key),
}));

vi.mock("../src/context/AuthProvider.jsx", () => ({
  useAuth: () => ({ currentUser: mocks.user, loading: false }),
}));
vi.mock("../src/context/AuthProvider", () => ({
  useAuth: () => ({ currentUser: mocks.user, loading: false }),
}));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => mocks.notification }));
vi.mock("../src/utils/notificationUtils", () => ({ useNotification: () => mocks.notification }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t, i18n: { language: "it" } }) }));
vi.mock("../src/context/UnifiedTransactionProvider", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useTransactionActions: () => (mocks.stubUnified ? { stopLocal: mocks.stopLocal } : actual.useTransactionActions()),
  };
});

import { createMemoryBackend, setLocalBackend } from "../src/utils/localArchive.js";
import { createLocalStore, getLocalStore, releaseLocalStore } from "../src/services/localStore.js";
import { setCurrentVault, vaultRecord } from "../src/services/vaultSession.js";
import { UnifiedTransactionProvider, useUnifiedTransactions } from "../src/context/UnifiedTransactionProvider.jsx";
import LocalImportPrompt from "../src/components/Layout/LocalImportPrompt.jsx";
import { markLocalImportSignup } from "../src/utils/localMode.js";
import { SEALED_FORMAT, isSealed } from "../src/utils/localSeal.js";
import {
  BACKUP_MIN_ITEMS, BACKUP_SNOOZE_DAYS, BACKUP_STALE_DAYS, needsBackupReminder, snoozeUntil,
} from "../src/utils/backupReminder.js";
import {
  FREE_ATTEMPTS, clearUnlockFailures, recordUnlockFailure, unlockWaitMs, waitAfter,
} from "../src/utils/localUnlockThrottle.js";

const CODE = "orange-boat";
// Opening the data derives a key on purpose slowly; a busy CI runner needs more than the default second.
const SLOW = { timeout: 10_000 };
const row = (id, extra = {}) => ({
  id, user_id: "local", type: "expense", amount_minor: 1250, currency: "EUR", description: `Movement ${id}`,
  category: "altro", date_key: "2026-11-20", schema_version: 2, created_at: "2026-11-20T10:00:00.000Z", ...extra,
});
const addRow = (store, id) => store.change(() => ({ changes: [vaultRecord("transactions", id, row(id))] }));
const rejection = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("Expected a rejection");
};

let backend;
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.user = null;
  mocks.stubUnified = false;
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

describe("local data protected by a code", () => {
  it("encrypts what is on the device and opens only with the code", async () => {
    const store = await createLocalStore({ backend });
    await addRow(store, "local_secret");
    expect(store.isProtected()).toBe(false);

    await store.protect(CODE);
    expect(store.isProtected()).toBe(true);
    const sealed = backend.peek();
    expect(isSealed(sealed)).toBe(true);
    expect(sealed.format).toBe(SEALED_FORMAT);
    expect(sealed.records).toBeUndefined();
    expect(JSON.stringify(sealed)).not.toContain("local_secret");

    // Later writes stay encrypted.
    await addRow(store, "local_more");
    expect(JSON.stringify(backend.peek())).not.toContain("local_more");
    store.close();

    expect((await rejection(createLocalStore({ backend }))).code).toBe("local-locked");
    expect((await rejection(createLocalStore({ backend, passcode: "wrong-code" }))).code).toBe("local-wrong-passcode");
    const reopened = await createLocalStore({ backend, passcode: CODE });
    expect(reopened.isProtected()).toBe(true);
    expect(await reopened.read(({ list }) => list("transactions").map((item) => item.id).sort())).toEqual(["local_more", "local_secret"]);
    reopened.close();
  }, 20_000);

  it("refuses a code shorter than six characters", async () => {
    const store = await createLocalStore({ backend });
    await expect(store.protect("12345")).rejects.toThrow();
    expect(store.isProtected()).toBe(false);
    store.close();
  });

  it("changes the code without losing data, and removes it on request", async () => {
    const store = await createLocalStore({ backend });
    await addRow(store, "local_a");
    await store.protect(CODE);
    await store.protect("new-code-42");
    expect((await rejection(store.verifyPasscode(CODE))).code).toBe("local-wrong-passcode");
    expect(await store.verifyPasscode("new-code-42")).toBe(true);

    await store.unprotect();
    expect(store.isProtected()).toBe(false);
    expect(backend.peek().format).toBe("ducat-local");
    expect(Object.keys(backend.peek().records.transactions)).toEqual(["local_a"]);
    store.close();
  }, 20_000);

  it("keeps another tab's new code when writing from a tab opened earlier", async () => {
    const first = await createLocalStore({ backend });
    await first.protect(CODE);
    const second = await createLocalStore({ backend, passcode: CODE });
    await second.protect("second-code");
    await addRow(first, "local_from_first");
    first.close();
    second.close();

    expect((await rejection(createLocalStore({ backend, passcode: CODE }))).code).toBe("local-wrong-passcode");
    const reopened = await createLocalStore({ backend, passcode: "second-code" });
    expect(await reopened.read(({ get }) => Boolean(get("transactions", "local_from_first")))).toBe(true);
    reopened.close();
  }, 30_000);

  it("stops a tab without the key from writing over data protected elsewhere", async () => {
    const first = await createLocalStore({ backend });
    const second = await createLocalStore({ backend });
    await first.protect(CODE);
    expect((await rejection(addRow(second, "local_plain"))).code).toBe("local-locked");
    expect(isSealed(backend.peek())).toBe(true);
    first.close();
    second.close();
  }, 20_000);

  it("asks for the code in the app, then opens the data", async () => {
    const store = await createLocalStore({ backend });
    await addRow(store, "local_a");
    await store.protect(CODE);
    store.close();
    localStorage.setItem("ducat-local-mode", "true");

    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.localLocked).toBe(true), SLOW);
    expect(result.current.isLocal).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.ownerId).toBeNull();

    let failure;
    await act(async () => { failure = await rejection(result.current.unlockLocal("not-the-code")); });
    expect(failure.code).toBe("local-wrong-passcode");
    expect(result.current.localLocked).toBe(true);

    await act(async () => { await result.current.unlockLocal(CODE); });
    await waitFor(() => expect(result.current.ownerId).toBe("local"), SLOW);
    expect(result.current.localLocked).toBe(false);
    expect(result.current.localProtected).toBe(true);

    await act(async () => { await result.current.unprotectLocal(CODE); });
    expect(result.current.localProtected).toBe(false);
    expect(backend.peek().format).toBe("ducat-local");
  }, 30_000);

  it("sets the code from the app only after checking the current one", async () => {
    localStorage.setItem("ducat-local-mode", "true");
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.ownerId).toBe("local"), SLOW);
    await act(async () => { await result.current.protectLocal(CODE); });
    expect(result.current.localProtected).toBe(true);
    expect(isSealed(backend.peek())).toBe(true);

    let failure;
    await act(async () => { failure = await rejection(result.current.protectLocal("another-code", "wrong-code")); });
    expect(failure.code).toBe("local-wrong-passcode");
    await act(async () => { await result.current.protectLocal("another-code", CODE); });
    await releaseLocalStore();
    expect((await rejection(createLocalStore({ backend, passcode: CODE }))).code).toBe("local-wrong-passcode");
  }, 30_000);

  it("asks for the code before offering the data to an account", async () => {
    const store = await getLocalStore();
    await addRow(store, "local_a");
    await store.protect(CODE);
    await releaseLocalStore();
    mocks.user = { uid: "owner-protected", email: "ada@example.com", emailVerified: true, metadata: {} };
    mocks.stubUnified = true;
    markLocalImportSignup("ada@example.com");

    render(<LocalImportPrompt />);
    expect(await screen.findByText("local.import.lockedDescription")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("local.lock.field"), { target: { value: "nope-nope" } });
    fireEvent.click(screen.getByRole("button", { name: "local.lock.unlock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("local.lock.wrong");

    fireEvent.change(screen.getByLabelText("local.lock.field"), { target: { value: CODE } });
    fireEvent.click(screen.getByRole("button", { name: "local.lock.unlock" }));
    expect(await screen.findByText(/local\.import\.description/, {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(localStorage.getItem("ducat-local-unlock-failures")).toBeNull();
  }, 30_000);

  it("limits the attempts at the code from the offer too", async () => {
    const store = await getLocalStore();
    await addRow(store, "local_a");
    await store.protect(CODE);
    await releaseLocalStore();
    mocks.user = { uid: "owner-throttled", email: "ada@example.com", emailVerified: true, metadata: {} };
    mocks.stubUnified = true;
    markLocalImportSignup("ada@example.com");

    render(<LocalImportPrompt />);
    await screen.findByText("local.import.lockedDescription");
    for (let attempt = 0; attempt < FREE_ATTEMPTS; attempt += 1) {
      fireEvent.change(screen.getByLabelText("local.lock.field"), { target: { value: `guess-${attempt}-x` } });
      fireEvent.click(screen.getByRole("button", { name: "local.lock.unlock" }));
      await waitFor(() => expect(screen.getByLabelText("local.lock.field")).not.toBeDisabled(), SLOW);
    }
    expect(await screen.findByText(/local\.lock\.wait/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "local.lock.unlock" })).toBeDisabled();
  }, 60_000);
});

describe("backup reminder without an account", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 5);

  it("waits for data worth saving before the first backup", () => {
    expect(needsBackupReminder({ itemCount: BACKUP_MIN_ITEMS - 1, lastBackupAt: null, now })).toBe(false);
    expect(needsBackupReminder({ itemCount: BACKUP_MIN_ITEMS, lastBackupAt: null, now })).toBe(true);
  });

  it("asks again once the last backup is old", () => {
    expect(needsBackupReminder({ itemCount: 3, lastBackupAt: now - (BACKUP_STALE_DAYS - 1) * DAY, now })).toBe(false);
    expect(needsBackupReminder({ itemCount: 3, lastBackupAt: now - (BACKUP_STALE_DAYS + 1) * DAY, now })).toBe(true);
    expect(needsBackupReminder({ itemCount: 0, lastBackupAt: now - 90 * DAY, now })).toBe(false);
  });

  it("stays quiet while postponed", () => {
    const until = snoozeUntil(now);
    expect(until - now).toBe(BACKUP_SNOOZE_DAYS * DAY);
    expect(needsBackupReminder({ itemCount: 20, lastBackupAt: null, snoozedUntil: until, now })).toBe(false);
    expect(needsBackupReminder({ itemCount: 20, lastBackupAt: null, snoozedUntil: until, now: until + 1 })).toBe(true);
  });
});

describe("unlock attempts", () => {
  it("lets a few wrong codes through, then waits longer each time", () => {
    const now = 1_000_000;
    for (let attempt = 0; attempt < FREE_ATTEMPTS - 1; attempt += 1) recordUnlockFailure(now);
    expect(unlockWaitMs(now)).toBe(0);
    recordUnlockFailure(now);
    expect(unlockWaitMs(now)).toBe(waitAfter(FREE_ATTEMPTS));
    expect(waitAfter(FREE_ATTEMPTS + 1)).toBe(2 * waitAfter(FREE_ATTEMPTS));
    expect(waitAfter(100)).toBe(15 * 60_000);
    clearUnlockFailures();
    expect(unlockWaitMs(now)).toBe(0);
  });
});
