import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/utils/supabaseClient.js", async (importOriginal) => {
  const { createFakeSupabase } = await import("./helpers/fakeSupabase.js");
  return { ...await importOriginal(), supabase: createFakeSupabase() };
});

import { supabase } from "../src/utils/supabaseClient.js";
import { TransactionService as service } from "../src/services/transactionService.jsx";
import {
  clearOffline,
  clearOfflineForUser,
  readOffline,
  writeOffline,
} from "../src/utils/offlineCache.js";
import { transactionRow } from "./helpers/fakeSupabase.js";
import { emitLocalChange } from "../src/services/changeEvents.js";
import { setCurrentVault } from "../src/services/vaultSession.js";

const recentCache = (userId, limit = 50) => readOffline(`transactions-recent:${userId}:${limit}`);

beforeEach(() => {
  localStorage.clear();
  supabase.reset();
  service.invalidateCache();
});

afterEach(() => {
  clearOffline();
  vi.restoreAllMocks();
});

describe("offline cache", () => {
  it("round-trips a value with its timestamp", () => {
    const now = 1_700_000_000_000;
    expect(writeOffline("budgets:u1", { food: 300 }, now)).toBe(true);
    expect(readOffline("budgets:u1", { now })).toEqual({ food: 300 });
  });

  it("expires old entries and rejects a different version", () => {
    const now = 1_700_000_000_000;
    writeOffline("budgets:u1", { food: 300 }, now);
    expect(readOffline("budgets:u1", { now: now + 1000 })).toEqual({ food: 300 });
    expect(readOffline("budgets:u1", { now: now + 1000, maxAgeMs: 500 })).toBeNull();

    localStorage.setItem("ducat-cache:budgets:u1", JSON.stringify({ v: 99, at: now, value: { food: 1 } }));
    expect(readOffline("budgets:u1", { now })).toBeNull();
  });

  it("survives corrupted entries and a full quota", () => {
    localStorage.setItem("ducat-cache:budgets:u1", "{broken");
    expect(readOffline("budgets:u1")).toBeNull();

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });
    expect(writeOffline("budgets:u1", { food: 1 })).toBe(false);
  });
});

describe("recent transactions offline fallback", () => {
  it("serves the cached list when the request fails", async () => {
    writeOffline("transactions-recent:owner:50", [transactionRow("cached")]);
    supabase.respond = () => ({ data: null, error: { message: "Failed to fetch", code: "" } });

    const onUpdate = vi.fn();
    const onError = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate, onError);

    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][0].map((item) => item.id)).toEqual(["cached"]);
    expect(onError).not.toHaveBeenCalled();
    stop();
  });

  it("refreshes the cache after a successful read", async () => {
    supabase.respond = () => ({ data: [transactionRow("fresh")], error: null });

    const onUpdate = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate);

    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(recentCache("owner").map((row) => row.id)).toEqual(["fresh"]);
    stop();
  });

  it("still reports the error when there is no cached copy", async () => {
    supabase.respond = () => ({ data: null, error: { message: "Failed to fetch", code: "" } });

    const onUpdate = vi.fn();
    const onError = vi.fn();
    const stop = service.subscribeToRecent("nobody", 50, onUpdate, onError);

    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onUpdate).not.toHaveBeenCalled();
    stop();
  });
});

describe("recent transactions: saved copy first, network after", () => {
  const ids = (call) => call[0].map((item) => item.id);
  const deferred = () => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
  };

  it("shows the saved copy before the request answers, then the fresh rows", async () => {
    writeOffline("transactions-recent:owner:50", [transactionRow("old")]);
    const network = deferred();
    supabase.respond = () => network.promise;

    const onUpdate = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate);

    // Synchronous: nothing waits for the network.
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(ids(onUpdate.mock.calls[0])).toEqual(["old"]);

    network.resolve({ data: [transactionRow("new")], error: null });
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));
    expect(ids(onUpdate.mock.calls[1])).toEqual(["new"]);
    expect(recentCache("owner").map((row) => row.id)).toEqual(["new"]);
    stop();
  });

  it("delivers only the fresh rows when nothing was saved yet", async () => {
    supabase.respond = () => ({ data: [transactionRow("new")], error: null });
    const onUpdate = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate);

    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(ids(onUpdate.mock.calls[0])).toEqual(["new"]);
    stop();
  });

  it("never brings the saved copy back on later reloads", async () => {
    writeOffline("transactions-recent:owner:50", [transactionRow("old")]);
    supabase.respond = () => ({ data: [transactionRow("new")], error: null });
    const onUpdate = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate);
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));

    // A later change: the cache now holds "new", and the next answer is slow.
    const network = deferred();
    supabase.respond = () => network.promise;
    writeOffline("transactions-recent:owner:50", [transactionRow("older-than-network")]);
    emitLocalChange("transactions");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(onUpdate).toHaveBeenCalledTimes(2);

    network.resolve({ data: [transactionRow("newest")], error: null });
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(3));
    expect(ids(onUpdate.mock.calls[2])).toEqual(["newest"]);
    stop();
  });

  it("keeps the saved copy on screen, without errors, when the request then fails", async () => {
    writeOffline("transactions-recent:owner:50", [transactionRow("old")]);
    supabase.respond = () => ({ data: null, error: { message: "Failed to fetch", code: "" } });
    const onUpdate = vi.fn();
    const onError = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate, onError);

    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));
    expect(onUpdate.mock.calls.map(ids)).toEqual([["old"], ["old"]]);
    expect(onError).not.toHaveBeenCalled();
    stop();
  });

  it("drops the damaged entries of a copy and still loads from the network", async () => {
    writeOffline("transactions-recent:owner:50", [null, { id: "broken" }, transactionRow("old")]);
    supabase.respond = () => ({ data: [transactionRow("new")], error: null });
    const onUpdate = vi.fn();
    const onError = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate, onError);

    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));
    expect(onUpdate.mock.calls.map(ids)).toEqual([["old"], ["new"]]);
    expect(onError).not.toHaveBeenCalled();
    stop();
  });

  it("ignores a copy that is not a list", async () => {
    localStorage.setItem("ducat-cache:transactions-recent:owner:50", JSON.stringify({ v: 1, at: Date.now(), value: { not: "a list" } }));
    supabase.respond = () => ({ data: [transactionRow("new")], error: null });
    const onUpdate = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate);

    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(ids(onUpdate.mock.calls[0])).toEqual(["new"]);
    stop();
  });

  it("does not serve copies of another account, another page size or expired ones", async () => {
    writeOffline("transactions-recent:someone-else:50", [transactionRow("theirs")]);
    writeOffline("transactions-recent:owner:20", [transactionRow("other-size")]);
    writeOffline("transactions-recent:owner:50", [transactionRow("expired")], Date.now() - 31 * 24 * 60 * 60 * 1000);
    const network = deferred();
    supabase.respond = () => network.promise;

    const onUpdate = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onUpdate).not.toHaveBeenCalled();
    network.resolve({ data: [], error: null });
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    stop();
  });

  it("leaves encrypted accounts alone: plain copies are never shown for them", async () => {
    writeOffline("transactions-recent:owner:50", [transactionRow("plain")]);
    const archive = {
      uid: "owner",
      read: vi.fn(async () => []),
      watch: (reload) => { reload(); return () => {}; },
      close: vi.fn(),
    };
    setCurrentVault(archive);
    try {
      const onUpdate = vi.fn();
      const stop = service.subscribeToRecent("owner", 50, onUpdate);
      await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
      expect(onUpdate.mock.calls[0][0]).toEqual([]);
      expect(supabase.calls).toEqual([]);
      stop();
    } finally {
      setCurrentVault(null);
    }
  });

  it("offline still answers from the saved copy, once, without a request", async () => {
    writeOffline("transactions-recent:owner:50", [transactionRow("old")]);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const onUpdate = vi.fn();
    const stop = service.subscribeToRecent("owner", 50, onUpdate);

    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(ids(onUpdate.mock.calls[0])).toEqual(["old"]);
    expect(supabase.calls).toEqual([]);
    stop();
  });
});

describe("saved copy of a range (the month shown on launch)", () => {
  const month = { startDate: new Date(2026, 8, 1), endDate: new Date(2026, 8, 30, 23, 59, 59, 999) };
  const copyKeys = () => Object.keys(localStorage).filter((key) => key.startsWith("ducat-cache:transactions-range:"));
  const monthRows = (...names) => ({ data: names.map((id) => transactionRow(id)), error: null });

  it("is written only when asked, and read back as ready-to-use transactions", async () => {
    supabase.respond = () => monthRows("a", "b");
    await service.fetchAll("owner", month);
    expect(copyKeys()).toEqual([]);
    expect(service.readRangeCopy("owner", month)).toBeNull();

    const live = await service.fetchAll("owner", { ...month, remember: true, forceRefresh: true });
    expect(copyKeys()).toHaveLength(1);
    const saved = service.readRangeCopy("owner", month);
    expect(saved).toEqual(live); // exactly what the request returned, in the same order
    expect(saved.map((item) => item.id).sort()).toEqual(["a", "b"]);
    expect(saved[0]).toMatchObject({ amountMinor: 100, dateKey: "2026-09-06" });
    expect(saved[0].date).toBeInstanceOf(Date);
  });

  it("is also written when the answer comes from the in-memory cache", async () => {
    supabase.respond = () => monthRows("a");
    await service.fetchAll("owner", month); // someone else loaded it first, without saving
    expect(copyKeys()).toEqual([]);
    await service.fetchAll("owner", { ...month, remember: true });
    expect(service.readRangeCopy("owner", month).map((item) => item.id)).toEqual(["a"]);
    expect(supabase.calls).toHaveLength(1);
  });

  it("follows the latest answer", async () => {
    supabase.respond = () => monthRows("a");
    await service.fetchAll("owner", { ...month, remember: true });
    supabase.respond = () => monthRows("b", "c");
    const live = await service.fetchAll("owner", { ...month, remember: true, forceRefresh: true });
    expect(service.readRangeCopy("owner", month)).toEqual(live);
    expect(live.map((item) => item.id).sort()).toEqual(["b", "c"]);
  });

  it("belongs to one account, one range and one kind of query", async () => {
    supabase.respond = () => monthRows("a");
    await service.fetchAll("owner", { ...month, remember: true });
    expect(service.readRangeCopy("someone-else", month)).toBeNull();
    expect(service.readRangeCopy("owner", { startDate: new Date(2026, 9, 1), endDate: new Date(2026, 9, 31) })).toBeNull();
    expect(service.readRangeCopy("owner", { ...month, type: "expense" })).toBeNull();
    expect(service.readRangeCopy("owner")).toBeNull();
  });

  it("keeps only the four most recent ranges of an account", async () => {
    supabase.respond = () => monthRows("a");
    for (let index = 0; index < 6; index += 1) {
      await service.fetchAll("owner", { startDate: new Date(2026, index, 1), endDate: new Date(2026, index, 28), remember: true });
    }
    await service.fetchAll("other", { ...month, remember: true });
    expect(copyKeys().filter((key) => key.includes(":owner:"))).toHaveLength(4);
    expect(service.readRangeCopy("owner", { startDate: new Date(2026, 0, 1), endDate: new Date(2026, 0, 28) })).toBeNull();
    expect(service.readRangeCopy("owner", { startDate: new Date(2026, 1, 1), endDate: new Date(2026, 1, 28) })).toBeNull();
    expect(service.readRangeCopy("owner", { startDate: new Date(2026, 5, 1), endDate: new Date(2026, 5, 28) })).not.toBeNull();
    expect(service.readRangeCopy("other", month)).not.toBeNull(); // another account is never evicted
  });

  it("skips very large ranges and survives a full storage", async () => {
    const everything = Array.from({ length: 1501 }, (_, index) => transactionRow(`t${index}`));
    supabase.respond = ({ filters }) => {
      const [, from, to] = filters.find(([method]) => method === "range");
      return { data: everything.slice(from, to + 1), error: null };
    };
    await service.fetchAll("owner", { ...month, remember: true });
    expect(copyKeys()).toEqual([]);

    supabase.respond = () => monthRows("a");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("QuotaExceededError"); });
    await expect(service.fetchAll("owner", { ...month, remember: true, forceRefresh: true })).resolves.toHaveLength(1);
  });

  it("is dropped with the rest of the account's saved data", async () => {
    supabase.respond = () => monthRows("a");
    await service.fetchAll("owner", { ...month, remember: true });
    clearOfflineForUser("owner");
    expect(service.readRangeCopy("owner", month)).toBeNull();
    expect(Object.keys(localStorage).filter((key) => key.startsWith("ducat-cache:"))).toEqual([]);
  });

  it("ignores a damaged copy and never exists for encrypted accounts", async () => {
    supabase.respond = () => monthRows("a");
    await service.fetchAll("owner", { ...month, remember: true });
    const [key] = copyKeys();
    localStorage.setItem(key, "{broken");
    expect(service.readRangeCopy("owner", month)).toBeNull();
    localStorage.setItem(key, JSON.stringify({ v: 1, at: Date.now(), value: { not: "a list" } }));
    expect(service.readRangeCopy("owner", month)).toBeNull();

    await service.fetchAll("owner", { ...month, remember: true, forceRefresh: true });
    expect(service.readRangeCopy("owner", month)).not.toBeNull();
    setCurrentVault({ uid: "owner", read: vi.fn(), watch: () => () => {}, close: vi.fn() });
    try {
      expect(service.readRangeCopy("owner", month)).toBeNull();
    } finally {
      setCurrentVault(null);
    }
  });
});
