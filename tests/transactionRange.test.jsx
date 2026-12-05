import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: {},
  user: { uid: "owner" },
  beginSync: vi.fn(() => 1),
  endSync: vi.fn(),
  failSync: vi.fn(),
  invalidateCache: vi.fn(),
}));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key) => key }) }));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => ({ currentUser: mocks.user }) }));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({ useUnifiedTransactions: () => mocks.context , useTransactionActions: () => mocks.context}));
vi.mock("../src/utils/syncActivity.js", () => ({ beginSync: mocks.beginSync, endSync: mocks.endSync, failSync: mocks.failSync }));
vi.mock("../src/services/transactionService.jsx", () => ({ TransactionService: { invalidateCache: mocks.invalidateCache } }));

import { useTransactionRange } from "../src/hooks/useTransactionRange.js";

const startDate = new Date(2026, 10, 1);
const endDate = new Date(2026, 10, 30, 23, 59, 59);
const range = { startDate, endDate };
const recent = [];

const account = (overrides = {}) => ({
  get ownerId() { return mocks.user?.uid ?? null; },
  isLocal: false,
  transactions: recent,
  recentRevision: 1,
  rangeCache: new Map(),
  fetchAllTransactions: vi.fn(async () => [{ id: "fresh" }]),
  readCachedTransactions: vi.fn(async () => null),
  syncOfflineQueue: vi.fn(async () => ({ synced: 0, failed: 0 })),
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user = { uid: "owner" };
  mocks.context = account();
});

describe("useTransactionRange", () => {
  it("loads the range once and shows it at once on the next screen of the same session", async () => {
    const first = renderHook(() => useTransactionRange(range));
    expect(first.result.current.loading).toBe(true);
    await waitFor(() => expect(first.result.current.data).toEqual([{ id: "fresh" }]));
    expect(mocks.context.fetchAllTransactions).toHaveBeenCalledWith(expect.objectContaining({ startDate, endDate, remember: false }));
    first.unmount();

    mocks.context.fetchAllTransactions.mockImplementation(() => new Promise(() => {}));
    const second = renderHook(() => useTransactionRange(range));
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.data).toEqual([{ id: "fresh" }]);
  });

  it("forgets everything with the provider that owns the cache (sign-out, archive lock)", async () => {
    const first = renderHook(() => useTransactionRange(range));
    await waitFor(() => expect(first.result.current.data).toEqual([{ id: "fresh" }]));
    first.unmount();

    mocks.context = account({ fetchAllTransactions: vi.fn(() => new Promise(() => {})) });
    const second = renderHook(() => useTransactionRange(range));
    expect(second.result.current.loading).toBe(true);
    expect(second.result.current.data).toEqual([]);
  });

  it("never shows the previous account's data", async () => {
    const { result, rerender } = renderHook(() => useTransactionRange(range));
    await waitFor(() => expect(result.current.data).toEqual([{ id: "fresh" }]));
    mocks.user = { uid: "someone-else" };
    mocks.context.fetchAllTransactions.mockImplementation(() => new Promise(() => {}));
    rerender();
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toEqual([]);
  });

  it("ignores an answer that arrives after a newer request", async () => {
    let resolveOld;
    mocks.context.fetchAllTransactions
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce([{ id: "new" }]);
    const { result, rerender } = renderHook(() => useTransactionRange(range));
    // A live update starts a second request before the first one answers.
    mocks.context = { ...mocks.context, recentRevision: 2 };
    rerender();
    await waitFor(() => expect(result.current.data).toEqual([{ id: "new" }]));
    await act(async () => resolveOld([{ id: "old" }]));
    expect(result.current.data).toEqual([{ id: "new" }]);
  });

  it("shows the copy saved by the last launch, but never over the real answer", async () => {
    let resolveFetch;
    mocks.context.fetchAllTransactions.mockImplementation(() => new Promise((resolve) => { resolveFetch = resolve; }));
    mocks.context.readCachedTransactions.mockResolvedValue([{ id: "saved" }]);
    const { result } = renderHook(() => useTransactionRange({ ...range, headStart: true, remember: true }));
    await waitFor(() => expect(result.current.data).toEqual([{ id: "saved" }]));
    expect(result.current.loading).toBe(false);
    await act(async () => resolveFetch([{ id: "fresh" }]));
    expect(result.current.data).toEqual([{ id: "fresh" }]);
    expect(mocks.context.fetchAllTransactions).toHaveBeenCalledWith(expect.objectContaining({ remember: true }));
  });

  it("lights the sync bar only on the first look at a range", async () => {
    const first = renderHook(() => useTransactionRange({ ...range, trackSync: true }));
    await waitFor(() => expect(mocks.endSync).toHaveBeenCalledTimes(1));
    expect(mocks.beginSync).toHaveBeenCalledTimes(1);
    first.unmount();
    const second = renderHook(() => useTransactionRange({ ...range, trackSync: true }));
    await waitFor(() => expect(mocks.context.fetchAllTransactions).toHaveBeenCalledTimes(2));
    expect(mocks.beginSync).toHaveBeenCalledTimes(1);
    second.unmount();
  });

  it("explains a failure and stops loading", async () => {
    mocks.context.fetchAllTransactions.mockRejectedValue(Object.assign(new Error("denied"), { code: "permission-denied" }));
    const { result } = renderHook(() => useTransactionRange({ ...range, trackSync: true }));
    await waitFor(() => expect(result.current.error).toBe("security.emailVerificationRequired"));
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual([]);
    expect(mocks.failSync).toHaveBeenCalledTimes(1);
  });

  it("refreshes past every cache after sending queued offline changes", async () => {
    const { result } = renderHook(() => useTransactionRange(range));
    await waitFor(() => expect(result.current.data).toEqual([{ id: "fresh" }]));
    mocks.context.fetchAllTransactions.mockResolvedValueOnce([{ id: "refreshed" }]);
    await act(async () => { await result.current.refresh(); });
    expect(mocks.context.syncOfflineQueue).toHaveBeenCalledTimes(1);
    expect(mocks.invalidateCache).toHaveBeenCalledTimes(1);
    expect(mocks.context.fetchAllTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ forceRefresh: true }));
    expect(result.current.data).toEqual([{ id: "refreshed" }]);
  });

  it("drops a deleted movement at once and reloads quietly", async () => {
    mocks.context.fetchAllTransactions.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    const { result } = renderHook(() => useTransactionRange(range));
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    mocks.context.fetchAllTransactions.mockImplementation(() => new Promise(() => {}));
    act(() => result.current.removeLocally("a"));
    expect(result.current.data).toEqual([{ id: "b" }]);
    expect(mocks.context.fetchAllTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ forceRefresh: true }));
  });

  it("reads the local data like an account's, without the network cache", async () => {
    mocks.user = null;
    mocks.context = account({ ownerId: "local", isLocal: true });
    const { result } = renderHook(() => useTransactionRange(range));
    await waitFor(() => expect(result.current.data).toEqual([{ id: "fresh" }]));
    expect(mocks.context.fetchAllTransactions).toHaveBeenCalledTimes(1);
  });

  it("does nothing while disabled or signed out", () => {
    const disabled = renderHook(() => useTransactionRange({ ...range, enabled: false }));
    expect(disabled.result.current).toEqual(expect.objectContaining({ data: [], loading: false }));
    mocks.user = null;
    const signedOut = renderHook(() => useTransactionRange(range));
    expect(signedOut.result.current.loading).toBe(false);
    expect(mocks.context.fetchAllTransactions).not.toHaveBeenCalled();
  });
});
