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
vi.mock("../src/context/UnifiedTransactionProvider.jsx", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useTransactionActions: () => (mocks.stubUnified ? { stopLocal: mocks.stopLocal } : actual.useTransactionActions()),
  };
});
vi.mock("../src/context/UnifiedTransactionProvider", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useTransactionActions: () => (mocks.stubUnified ? { stopLocal: mocks.stopLocal } : actual.useTransactionActions()),
  };
});

import { createMemoryBackend, setLocalBackend } from "../src/utils/localArchive.js";
import {
  LOCAL_MODE_KEY,
  createLocalStore,
  getLocalStore,
  hasStoredLocalData,
  releaseLocalStore,
} from "../src/services/localStore.js";
import {
  applyPlanToLocal,
  importLocalData,
  migrateLegacyDemo,
  readLocalSnapshot,
  removeSamples,
  seedSamples,
} from "../src/services/localData.js";
import { setCurrentVault, vaultRecord } from "../src/services/vaultSession.js";
import { TransactionService } from "../src/services/transactionService.jsx";
import { PlanningService } from "../src/services/planningService.js";
import { UnifiedTransactionProvider, useUnifiedTransactions } from "../src/context/UnifiedTransactionProvider.jsx";
import LocalImportPrompt from "../src/components/Layout/LocalImportPrompt.jsx";
import { resolveRouteAccess } from "../src/router/accessPolicy.js";

const RULE_ID = "00000000-0000-4000-8000-00000000000a";
const row = (id, extra = {}) => ({
  id, user_id: "local", type: "expense", amount_minor: 1250, currency: "EUR", description: `Movement ${id}`,
  category: "altro", date_key: "2026-11-20", schema_version: 2, created_at: "2026-11-20T10:00:00.000Z", ...extra,
});
const snapshotWith = (records, revision = 1) => ({ format: "ducat-local", version: 1, revision, records });
const legacyMovement = (id, extra = {}) => ({
  id, type: "expense", amountMinor: 1250, amount: 12.5, currency: "EUR",
  description: `Movement ${id}`, category: "altro", dateKey: "2026-11-20", isSample: false, ...extra,
});
const pendingUser = { uid: null, email: "ada@example.com", emailVerified: false, pending: true, metadata: {} };
const verifiedUser = { uid: "owner", email: "ada@example.com", emailVerified: true, metadata: {} };

let backend;
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.user = null;
  mocks.stubUnified = false;
  backend = createMemoryBackend();
  setLocalBackend(backend);
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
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

describe("local store", () => {
  it("keeps every change on the device and finds it when opened again", async () => {
    const store = await createLocalStore({ backend });
    await store.change(() => ({ changes: [vaultRecord("transactions", "local_a", row("local_a"))] }));
    expect(store.revision()).toBe(1);
    store.close();

    const reopened = await createLocalStore({ backend });
    expect(reopened.revision()).toBe(1);
    expect(await reopened.read(({ list }) => list("transactions").map((item) => item.id))).toEqual(["local_a"]);
    expect(await hasStoredLocalData(backend)).toBe(true);
  });

  it("refuses a damaged copy instead of overwriting it", async () => {
    const damaged = createMemoryBackend({ format: "something-else", records: [] });
    await expect(createLocalStore({ backend: damaged })).rejects.toThrow(/damaged/);
    expect(damaged.peek()).toEqual({ format: "something-else", records: [] });
  });

  it("writes on top of what another tab saved meanwhile", async () => {
    const first = await createLocalStore({ backend });
    const second = await createLocalStore({ backend });
    await first.change(() => ({ changes: [vaultRecord("transactions", "local_a", row("local_a"))] }));
    await second.change(() => ({ changes: [vaultRecord("transactions", "local_b", row("local_b"))] }));
    expect(Object.keys(backend.peek().records.transactions).sort()).toEqual(["local_a", "local_b"]);
    expect(backend.peek().revision).toBe(2);
    first.close();
    second.close();
  });

  it("never writes back data deleted in another tab", async () => {
    const first = await createLocalStore({ backend });
    await first.change(() => ({ changes: [vaultRecord("transactions", "local_a", row("local_a"))] }));
    await backend.clear();
    await expect(first.change(() => ({ changes: [vaultRecord("transactions", "local_b", row("local_b"))] }))).rejects.toThrow(/deleted/);
    expect(backend.peek()).toBeNull();
    first.close();
  });

  it("refuses writes once closed", async () => {
    const store = await createLocalStore({ backend });
    store.close();
    await expect(store.change(() => ({ changes: [] }))).rejects.toThrow(/closed/);
  });

  it("reopens the shared store after it was closed", async () => {
    const store = await getLocalStore();
    store.close();
    const again = await getLocalStore();
    expect(again).not.toBe(store);
    expect(again.isOpen()).toBe(true);
  });
});

describe("local data", () => {
  it("adds the three examples only to an empty store, and removes only them", async () => {
    const store = await createLocalStore({ backend });
    expect(await seedSamples(store, (key) => key)).toBe(true);
    expect(await seedSamples(store, (key) => key)).toBe(false);
    await store.change(() => ({ changes: [vaultRecord("transactions", "local_mine", row("local_mine"))] }));
    expect(await store.summary()).toMatchObject({ transactions: 1, samples: 3 });
    const labels = await store.read(({ list }) => list("transactions").map((item) => item.description).sort());
    expect(labels).toEqual(["Movement local_mine", "local.samples.fuel", "local.samples.groceries", "local.samples.salary"]);

    await removeSamples(store);
    expect(await store.summary()).toMatchObject({ transactions: 1, samples: 0 });
  });

  it("uses the chosen currency for the examples", async () => {
    const store = await createLocalStore({ backend });
    await store.change(() => ({ changes: [vaultRecord("preferences", "settings", { currency: "USD" })] }));
    await seedSamples(store, (key) => key);
    const currencies = await store.read(({ list }) => [...new Set(list("transactions").map((item) => item.currency))]);
    expect(currencies).toEqual(["USD"]);
  });

  it("writes the onboarding plan and tells whether it holds the visitor's own data", async () => {
    const store = await createLocalStore({ backend });
    const empty = await applyPlanToLocal(store, { preferences: { monthStartDay: 27 }, rules: [], transaction: null });
    expect(empty).toBe(false);
    const filled = await applyPlanToLocal(store, {
      preferences: { currency: "EUR" },
      rules: [{ input: { type: "income", amountMinor: 200000, currency: "EUR", description: "Salary", category: "stipendio", anchorDateKey: "2026-11-27", frequency: "monthly", nextIndex: 0, mode: "auto", paused: false } }],
      transaction: { id: "first", type: "expense", amountMinor: 900, currency: "EUR", description: "Coffee", category: "altro", dateKey: "2026-11-20" },
    });
    expect(filled).toBe(true);
    const snapshot = await readLocalSnapshot(store);
    expect(snapshot.preferences).toMatchObject({ monthStartDay: 27, currency: "EUR" });
    expect(snapshot.recurring).toHaveLength(1);
    expect(snapshot.transactions.map((item) => item.id)).toEqual(["local_onboarding-first"]);
  });

  it("converts the old demo once, keeping samples recognisable, and forgets its keys", async () => {
    localStorage.setItem("ducat-demo-enabled", "true");
    localStorage.setItem("ducat-demo-transactions", JSON.stringify([
      legacyMovement("a"), legacyMovement("demo-salary", { isSample: true, type: "income" }), null, { broken: true },
    ]));
    localStorage.setItem("ducat-demo-budgets", JSON.stringify({ spesa: 30000 }));
    localStorage.setItem("ducat-demo-preferences", JSON.stringify({ monthStartDay: 10 }));
    localStorage.setItem("ducat-demo-import-owner", "ada@example.com");
    const store = await createLocalStore({ backend });

    expect(await migrateLegacyDemo(store)).toBe(true);
    const ids = await store.read(({ list }) => list("transactions").map((item) => item.id).sort());
    expect(ids).toEqual(["local_a", "local_sample-salary"]);
    expect(await store.summary()).toMatchObject({ transactions: 1, samples: 1, budgets: 1 });
    expect((await readLocalSnapshot(store)).preferences).toMatchObject({ monthStartDay: 10 });
    expect(localStorage.getItem(LOCAL_MODE_KEY)).toBe("true");
    expect(Object.keys(localStorage).filter((key) => key.startsWith("ducat-demo-"))).toEqual([]);

    expect(await migrateLegacyDemo(store)).toBe(false);
    expect(store.revision()).toBe(1);
  });

  it("never overwrites local data with the old demo", async () => {
    const store = await createLocalStore({ backend });
    await store.change(() => ({ changes: [vaultRecord("preferences", "settings", { monthStartDay: 3 })] }));
    localStorage.setItem("ducat-demo-preferences", JSON.stringify({ monthStartDay: 10, currency: "GBP" }));
    await migrateLegacyDemo(store);
    expect((await readLocalSnapshot(store)).preferences).toMatchObject({ monthStartDay: 3, currency: "GBP" });
    expect(localStorage.getItem(LOCAL_MODE_KEY)).toBeNull();
  });

  it("moves everything but the examples into the account with stable ids", async () => {
    const store = await createLocalStore({ backend: createMemoryBackend(snapshotWith({
      transactions: {
        local_a: row("local_a"),
        [`local_rec-${RULE_ID}-2026-11-20`]: row(`local_rec-${RULE_ID}-2026-11-20`),
        "local_sample-salary": row("local_sample-salary", { type: "income" }),
      },
      budgets: { settings: { spesa: 30000 } },
      preferences: { settings: { monthStartDay: 5 } },
    })) });
    const addBatch = vi.spyOn(TransactionService, "addBatch").mockResolvedValue({ imported: 1, duplicates: 1, failed: [] });
    const importRecurring = vi.spyOn(PlanningService, "importRecurring").mockResolvedValue(undefined);
    const mergeBudgets = vi.spyOn(PlanningService, "mergeBudgets").mockResolvedValue(undefined);
    const mergePreferences = vi.spyOn(PlanningService, "mergePreferences").mockResolvedValue(undefined);

    const result = await importLocalData({ uid: "owner", store });
    expect(result).toEqual({ imported: 1, duplicates: 1, failed: 0, recurring: 0 });
    const [uid, items] = addBatch.mock.calls[0];
    expect(uid).toBe("owner");
    expect(items.map((item) => item.clientRequestId).sort()).toEqual(["a", `rec-${RULE_ID}-2026-11-20`]);
    expect(items[0]).toMatchObject({ type: "expense", amountMinor: 1250, currency: "EUR", dateKey: "2026-11-20" });
    expect(importRecurring).not.toHaveBeenCalled();
    expect(mergeBudgets).toHaveBeenCalledWith("owner", { spesa: 30000 });
    expect(mergePreferences).toHaveBeenCalledWith("owner", { monthStartDay: 5 });
  });

  it("reports what could not be moved", async () => {
    const store = await createLocalStore({ backend: createMemoryBackend(snapshotWith({
      transactions: { local_a: row("local_a"), local_b: row("local_b") },
    })) });
    vi.spyOn(TransactionService, "addBatch").mockResolvedValue({ imported: 1, duplicates: 0, failed: [{}] });
    vi.spyOn(PlanningService, "mergePreferences").mockRejectedValue(new Error("network"));
    const result = await importLocalData({ uid: "owner", store });
    expect(result.failed).toBe(1);
  });
});

describe("local mode in the app", () => {
  it("starts with the examples for a visitor, and saves on the device", async () => {
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.isLocal).toBe(false);
    expect(result.current.ownerId).toBeNull();

    act(() => { result.current.startLocal(); });
    await waitFor(() => expect(result.current.ownerId).toBe("local"));
    await waitFor(() => expect(result.current.sampleCount).toBe(3));
    expect(result.current.isLocal).toBe(true);
    expect(localStorage.getItem(LOCAL_MODE_KEY)).toBe("true");

    await act(async () => {
      expect(await result.current.addTransaction({
        type: "expense", amountMinor: 700, currency: "EUR", description: "Lunch", category: "altro", dateKey: "2026-11-20", clientRequestId: "lunch",
      })).toBe(true);
    });
    expect(backend.peek().records.transactions.local_lunch).toMatchObject({ amount_minor: 700, description: "Lunch" });

    await act(async () => { expect(await result.current.removeSamples()).toBe(true); });
    await waitFor(() => expect(result.current.sampleCount).toBe(0));
    expect(Object.keys(backend.peek().records.transactions)).toEqual(["local_lunch"]);
  });

  it("opens without examples when the onboarding filled the store", async () => {
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { result.current.startLocal({ seed: false }); });
    await waitFor(() => expect(result.current.ownerId).toBe("local"));
    expect(result.current.sampleCount).toBe(0);
    expect(backend.peek()).toBeNull();
  });

  it("lets a sign-up waiting for the confirmation use it", async () => {
    mocks.user = pendingUser;
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    act(() => { result.current.startLocal(); });
    await waitFor(() => expect(result.current.ownerId).toBe("local"));
  });

  it("never runs for a verified account, even with the flag stored", async () => {
    localStorage.setItem(LOCAL_MODE_KEY, "true");
    mocks.user = verifiedUser;
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.isLocal).toBe(false);
    expect(result.current.ownerId).toBe("owner");
  });

  it("resumes the old demo as local data", async () => {
    localStorage.setItem("ducat-demo-enabled", "true");
    localStorage.setItem("ducat-demo-transactions", JSON.stringify([legacyMovement("a")]));
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.ownerId).toBe("local"));
    expect(Object.keys(backend.peek().records.transactions)).toEqual(["local_a"]);
    expect(localStorage.getItem("ducat-demo-enabled")).toBeNull();
  });

  it("records who confirms a sign-up from the local mode as the owner of its data", async () => {
    localStorage.setItem(LOCAL_MODE_KEY, "true");
    localStorage.setItem("ducat-local-owner", "old@example.com");
    mocks.user = { ...pendingUser, email: "Ada@Example.com" };
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.ownerId).toBe("local"));
    expect(localStorage.getItem("ducat-local-owner")).toBe("ada@example.com");
  });

  it("leaves the local mode on sign-out, keeping the data", async () => {
    setLocalBackend(backend = createMemoryBackend(snapshotWith({ transactions: { local_a: row("local_a") } })));
    localStorage.setItem(LOCAL_MODE_KEY, "true");
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.ownerId).toBe("local"));
    act(() => { window.dispatchEvent(new Event("ducat:logout")); });
    await waitFor(() => expect(result.current.isLocal).toBe(false));
    expect(backend.peek()).not.toBeNull();
  });

  it("leaves the local mode when another tab ends it", async () => {
    localStorage.setItem(LOCAL_MODE_KEY, "true");
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.ownerId).toBe("local"));
    localStorage.removeItem(LOCAL_MODE_KEY);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: LOCAL_MODE_KEY, newValue: null })); });
    await waitFor(() => expect(result.current.isLocal).toBe(false));
  });

  it("deletes everything from the device on request", async () => {
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { result.current.startLocal(); });
    await waitFor(() => expect(result.current.sampleCount).toBe(3));
    await act(async () => { expect(await result.current.clearLocalData()).toBe(true); });
    expect(result.current.isLocal).toBe(false);
    expect(backend.peek()).toBeNull();
    expect(localStorage.getItem(LOCAL_MODE_KEY)).toBeNull();
  });

  it("stays in the local mode when the data cannot be deleted", async () => {
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { result.current.startLocal(); });
    await waitFor(() => expect(result.current.sampleCount).toBe(3));
    backend.clear = async () => { throw new Error("disk"); };
    await act(async () => { expect(await result.current.clearLocalData()).toBe(false); });
    expect(result.current.isLocal).toBe(true);
    expect(localStorage.getItem(LOCAL_MODE_KEY)).toBe("true");
  });

  it("shows an error, with a retry, when the data cannot be opened", async () => {
    setLocalBackend(createMemoryBackend({ format: "broken" }));
    localStorage.setItem(LOCAL_MODE_KEY, "true");
    const { result } = renderHook(() => useUnifiedTransactions(), { wrapper: UnifiedTransactionProvider });
    await waitFor(() => expect(result.current.localError).toBe(true));
    expect(result.current.isLocal).toBe(true);
    expect(typeof result.current.retryLocal).toBe("function");
  });

  it("opens the app pages without an account and keeps the account pages closed", () => {
    expect(resolveRouteAccess({ access: "app", currentUser: null, isLocal: true, pathname: "/dashboard" })).toBeNull();
    expect(resolveRouteAccess({ access: "app", currentUser: null, isLocal: false, pathname: "/dashboard" })).toBe("/login");
    expect(resolveRouteAccess({ access: "app", currentUser: pendingUser, isLocal: false, pathname: "/dashboard" })).toBe("/verify-email");
    expect(resolveRouteAccess({ access: "authenticated", currentUser: pendingUser, isLocal: true, pathname: "/profile" })).toBe("/verify-email");
  });
});

describe("moving the local data into the account", () => {
  const storeLocal = async () => {
    const store = await getLocalStore();
    await store.change(() => ({
      changes: [
        vaultRecord("transactions", "local_a", row("local_a")),
        vaultRecord("transactions", "local_b", row("local_b", { type: "income" })),
        vaultRecord("transactions", "local_sample-fuel", row("local_sample-fuel")),
      ],
    }));
    return store;
  };
  // Each test uses its own account, as "Later" and "Not mine" are remembered per account.
  let account = 0;
  const renderPrompt = () => {
    account += 1;
    mocks.user = { ...verifiedUser, uid: `owner-${account}` };
    mocks.stubUnified = true;
    return render(<LocalImportPrompt />);
  };

  it("stays hidden when the device has no data", async () => {
    vi.spyOn(TransactionService, "addBatch");
    renderPrompt();
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId("local-import-prompt")).toBeNull();
  });

  it("stays hidden when the device only holds the examples", async () => {
    const store = await getLocalStore();
    await seedSamples(store, (key) => key);
    renderPrompt();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(screen.queryByTestId("local-import-prompt")).toBeNull();
  });

  it("moves the data, then removes it from the device", async () => {
    await storeLocal();
    localStorage.setItem(LOCAL_MODE_KEY, "true");
    const addBatch = vi.spyOn(TransactionService, "addBatch").mockResolvedValue({ imported: 2, duplicates: 0, failed: [] });
    renderPrompt();
    expect(await screen.findByText(/local\.import\.description/)).toHaveTextContent('local.import.movements:{\\"count\\":2}');
    fireEvent.click(screen.getByRole("button", { name: "local.import.action" }));
    await waitFor(() => expect(mocks.notification.success).toHaveBeenCalledWith('local.import.done:{"count":2}'));
    expect(addBatch.mock.calls[0][1].map((item) => item.clientRequestId).sort()).toEqual(["a", "b"]);
    expect(mocks.stopLocal).toHaveBeenCalled();
    expect(backend.peek()).toBeNull();
    expect(localStorage.getItem(LOCAL_MODE_KEY)).toBeNull();
    expect(screen.queryByTestId("local-import-prompt")).toBeNull();
  });

  it("keeps the data on the device when something is missing", async () => {
    await storeLocal();
    vi.spyOn(TransactionService, "addBatch").mockResolvedValue({ imported: 1, duplicates: 0, failed: [{}] });
    renderPrompt();
    fireEvent.click(await screen.findByRole("button", { name: "local.import.action" }));
    await waitFor(() => expect(mocks.notification.error).toHaveBeenCalledWith('local.import.partial:{"count":1}'));
    expect(mocks.stopLocal).not.toHaveBeenCalled();
    expect(Object.keys(backend.peek().records.transactions)).toHaveLength(3);
    expect(screen.getByTestId("local-import-prompt")).toBeInTheDocument();
  });

  it("does not try offline", async () => {
    await storeLocal();
    const addBatch = vi.spyOn(TransactionService, "addBatch");
    renderPrompt();
    const action = await screen.findByRole("button", { name: "local.import.action" });
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    fireEvent.click(action);
    expect(mocks.notification.error).toHaveBeenCalledWith("local.import.offline");
    expect(addBatch).not.toHaveBeenCalled();
  });

  it("deletes the local data only after confirmation", async () => {
    await storeLocal();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderPrompt();
    fireEvent.click(await screen.findByRole("button", { name: "local.import.discard" }));
    expect(backend.peek()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "local.import.discard" }));
    await waitFor(() => expect(backend.peek()).toBeNull());
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("can be postponed without touching the data", async () => {
    await storeLocal();
    renderPrompt();
    fireEvent.click(await screen.findByRole("button", { name: "local.import.later" }));
    expect(screen.queryByTestId("local-import-prompt")).toBeNull();
    expect(Object.keys(backend.peek().records.transactions)).toHaveLength(3);
  });

  it("stays postponed for a week for that account, even after a restart", async () => {
    await storeLocal();
    const { unmount } = renderPrompt();
    fireEvent.click(await screen.findByRole("button", { name: "local.import.later" }));
    unmount();
    render(<LocalImportPrompt />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(screen.queryByTestId("local-import-prompt")).toBeNull();
    const until = Number(localStorage.getItem(`ducat-local-import-snooze:${mocks.user.uid}`));
    expect(until - Date.now()).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);

    // Another account on the same device is still asked.
    mocks.user = { ...verifiedUser, uid: "someone-else" };
    render(<LocalImportPrompt />);
    expect(await screen.findByTestId("local-import-prompt")).toBeInTheDocument();
  });

  it("lets an account turn down someone else's data for good, without deleting it", async () => {
    await storeLocal();
    localStorage.setItem("ducat-local-owner", "bob@example.com");
    const { unmount } = renderPrompt();
    expect(await screen.findByText("local.import.otherOwner")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "local.import.discard" })).toBeNull();
    expect(screen.queryByRole("button", { name: "local.import.later" })).toBeNull();
    fireEvent.click(screen.getByTestId("local-import-decline"));
    expect(screen.queryByTestId("local-import-prompt")).toBeNull();
    unmount();
    render(<LocalImportPrompt />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(screen.queryByTestId("local-import-prompt")).toBeNull();
    expect(Object.keys(backend.peek().records.transactions)).toHaveLength(3);
  });

  it("is addressed normally to the account that owns the data", async () => {
    await storeLocal();
    localStorage.setItem("ducat-local-owner", "ada@example.com");
    renderPrompt();
    expect(await screen.findByRole("button", { name: "local.import.discard" })).toBeInTheDocument();
    expect(screen.queryByText("local.import.otherOwner")).toBeNull();
  });

  it("converts and offers the old demo data", async () => {
    localStorage.setItem("ducat-demo-transactions", JSON.stringify([legacyMovement("a")]));
    renderPrompt();
    expect(await screen.findByTestId("local-import-prompt")).toBeInTheDocument();
    expect(Object.keys(backend.peek().records.transactions)).toEqual(["local_a"]);
  });
});
