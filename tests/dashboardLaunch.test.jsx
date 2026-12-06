import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { format } from "date-fns";
import { enqueueOfflineTransaction } from "../src/utils/offlineQueue.js";

vi.mock("../src/utils/supabaseClient.js", async (importOriginal) => {
  const { createFakeSupabase } = await import("./helpers/fakeSupabase.js");
  return { ...await importOriginal(), supabase: createFakeSupabase() };
});
// Like the real provider, the signed-in user keeps its identity between renders.
const auth = vi.hoisted(() => ({
  value: { currentUser: { uid: "owner", emailVerified: true }, loading: false, profileName: "Ada", profileNameLoading: false },
}));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => auth.value }));
vi.mock("../src/utils/notificationUtils.jsx", () => ({
  useNotification: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}));
vi.mock("react-i18next", () => {
  const value = { t: (key, options) => (options?.name ? `${key} ${options.name}` : key), i18n: { language: "it", resolvedLanguage: "it" } };
  return { useTranslation: () => value };
});
vi.mock("../src/components/Layout/HeaderProfileButton.jsx", () => ({ default: () => null }));
vi.mock("../src/components/Dashboard/QuickAddForm.jsx", () => ({ default: () => null }));
vi.mock("../src/components/Transaction/TransactionModal.jsx", () => ({ default: () => null }));
vi.mock("../src/components/Transaction/DeleteTransactionDialog.jsx", () => ({ default: () => null }));
vi.mock("../src/components/ui/PullToRefresh.jsx", () => ({ default: ({ children }) => children }));

const today = format(new Date(), "yyyy-MM-dd");
const row = (id, amountMinor, type = "expense") => ({
  id, user_id: "owner", type, amount_minor: amountMinor, currency: "EUR", description: `voce ${id}`, category: "altro",
  date_key: today, schema_version: 2, created_at: `${today}T10:00:00Z`, updated_at: `${today}T10:00:00Z`,
});
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

/**
 * One launch of the app: every module starts from scratch (no in-memory caches),
 * while what the device saved in localStorage stays, exactly like a relaunch.
 */
const launch = async (respond) => {
  vi.resetModules();
  const { supabase } = await import("../src/utils/supabaseClient.js");
  supabase.respond = respond;
  const { default: UnifiedTransactionProvider } = await import("../src/context/UnifiedTransactionProvider.jsx");
  const { default: Dashboard } = await import("../src/components/Dashboard/Dashboard.jsx");
  const { RouterProvider } = await import("../src/router/RouterProvider.jsx");
  const view = render(<RouterProvider><UnifiedTransactionProvider><Dashboard /></UnifiedTransactionProvider></RouterProvider>);
  return { supabase, view };
};

const summary = () => screen.getByRole("region", { name: "dashboard.summary" });
const skeleton = () => summary().querySelector(".skeleton");
const income = () => within(summary()).queryByText(/dashboard\.income/)?.nextElementSibling?.textContent ?? null;
const isMonthCall = (call) => call.table === "transactions" && call.options?.head !== true
  && call.filters.some(([method, field]) => method === "gte" && field === "date_key");

const answer = (rows) => (call) => (call.table === "transactions" ? { data: rows, error: null } : { data: [], error: null });
const euros = (text) => text?.replace(/[^\d.]/g, "");

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Dashboard on launch", () => {
  it("first ever launch: a placeholder until the network answers, then the figures", async () => {
    const network = deferred();
    await launch((call) => (call.table === "transactions" ? network.promise : { data: [], error: null }));

    await waitFor(() => expect(skeleton()).not.toBeNull());
    expect(income()).toBeNull();

    network.resolve({ data: [row("a", 250000, "income")], error: null });
    await waitFor(() => expect(skeleton()).toBeNull());
    expect(euros(income())).toBe("2500.00");
  });

  it("next launch: the month saved last time is on screen before the network answers", async () => {
    // Launch 1 saves the month.
    await launch(answer([row("a", 250000, "income")]));
    await waitFor(() => expect(euros(income())).toBe("2500.00"));
    cleanup();

    // Launch 2: the connection is slow.
    const network = deferred();
    const { supabase } = await launch((call) => (call.table === "transactions" ? network.promise : { data: [], error: null }));

    await waitFor(() => expect(euros(income())).toBe("2500.00"));
    expect(skeleton()).toBeNull();
    expect(supabase.calls.some(isMonthCall)).toBe(true); // the refresh is under way

    // The answer replaces it in place, without going back to a placeholder.
    const seen = [];
    const watcher = new MutationObserver(() => seen.push(skeleton() ? "placeholder" : "figures"));
    watcher.observe(summary(), { childList: true, subtree: true });
    network.resolve({ data: [row("a", 250000, "income"), row("b", 100000, "income")], error: null });
    await waitFor(() => expect(euros(income())).toBe("3500.00"));
    watcher.disconnect();
    expect(seen).not.toContain("placeholder");
  });

  it("the real answer is never overwritten by the saved month arriving late", async () => {
    await launch(answer([row("a", 100000, "income")]));
    await waitFor(() => expect(euros(income())).toBe("1000.00"));
    cleanup();

    // Launch 2: the network is fast, so the answer is there almost at once.
    await launch(answer([row("a", 100000, "income"), row("b", 50000, "income")]));
    await waitFor(() => expect(euros(income())).toBe("1500.00"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(euros(income())).toBe("1500.00");
  });

  it("a month saved for a different period is not shown", async () => {
    await launch(answer([row("a", 250000, "income")]));
    await waitFor(() => expect(euros(income())).toBe("2500.00"));
    cleanup();

    // Same device, one month later: the saved range no longer matches.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(Date.now() + 40 * 24 * 60 * 60 * 1000) });
    try {
      const network = deferred();
      await launch((call) => (call.table === "transactions" ? network.promise : { data: [], error: null }));
      await waitFor(() => expect(skeleton()).not.toBeNull());
      expect(income()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the saved month, with the error, when the refresh fails", async () => {
    await launch(answer([row("a", 250000, "income")]));
    await waitFor(() => expect(euros(income())).toBe("2500.00"));
    cleanup();

    await launch((call) => (call.table === "transactions"
      ? { data: null, error: { message: "Server error", code: "XX000" } }
      : { data: [], error: null }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(skeleton()).toBeNull();
    expect(euros(income())).toBe("2500.00");
  });

  it("offline: the saved month stays, and is not replaced by the shorter recent list", async () => {
    // Launch 1: a month of two entries; the recent list only learns about one (limited on purpose).
    const month = [row("a", 250000, "income"), row("b", 100000, "income")];
    await launch((call) => (call.table === "transactions"
      ? { data: call.filters.some(([method]) => method === "limit") ? month.slice(0, 1) : month, error: null }
      : { data: [], error: null }));
    await waitFor(() => expect(euros(income())).toBe("3500.00"));
    cleanup();

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await launch(() => { throw new TypeError("Failed to fetch"); });
    await waitFor(() => expect(euros(income())).toBe("3500.00"));
    await new Promise((resolve) => setTimeout(resolve, 150)); // the failed refresh has been handled by now
    expect(euros(income())).toBe("3500.00");
    expect(skeleton()).toBeNull();
  });

  it("an entry queued offline still shows on top of the saved month", async () => {
    await launch(answer([row("a", 250000, "income")]));
    await waitFor(() => expect(euros(income())).toBe("2500.00"));
    cleanup();

    enqueueOfflineTransaction("owner", { type: "income", amountMinor: 50000, description: "in coda", category: "altro", dateKey: today });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await launch(() => { throw new TypeError("Failed to fetch"); });
    await waitFor(() => expect(euros(income())).toBe("3000.00"));
    expect(skeleton()).toBeNull();
  });

  it("greets by name, or without one, for the time of day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 5, 9, 0));
      await launch(answer([]));
      expect(await screen.findByText("dashboard.greetingMorning Ada")).toBeInTheDocument();
      cleanup();

      auth.value = { ...auth.value, profileName: "" };
      vi.setSystemTime(new Date(2026, 11, 5, 15, 0));
      await launch(answer([]));
      expect(await screen.findByText("dashboard.greetingAfternoonPlain")).toBeInTheDocument();
      cleanup();

      vi.setSystemTime(new Date(2026, 11, 5, 2, 0));
      await launch(answer([]));
      expect(await screen.findByText("dashboard.greetingEveningPlain")).toBeInTheDocument();
    } finally {
      auth.value = { ...auth.value, profileName: "Ada" };
      vi.useRealTimers();
    }
  });
});
