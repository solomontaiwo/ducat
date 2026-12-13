import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { uid: "owner" } }));

vi.mock("../src/utils/supabaseClient.js", async (importOriginal) => {
  const { createFakeSupabase } = await import("./helpers/fakeSupabase.js");
  return { ...await importOriginal(), supabase: createFakeSupabase() };
});
vi.mock("../src/context/AuthProvider.jsx", () => ({
  useAuth: () => ({ currentUser: mocks.user, loading: false }),
}));

import { supabase } from "../src/utils/supabaseClient.js";
import { TransactionProvider, useTransactions } from "../src/context/TransactionProvider.jsx";
import { TransactionService } from "../src/services/transactionService.jsx";
import { clearOffline, writeOffline } from "../src/utils/offlineCache.js";
import { transactionRow } from "./helpers/fakeSupabase.js";

const Probe = () => {
  const { loading, transactions } = useTransactions();
  return <p data-testid="state">{loading ? "loading" : "ready"}:{transactions.map((item) => item.id).join(",")}</p>;
};

const state = () => screen.getByTestId("state").textContent;
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

beforeEach(() => {
  localStorage.clear();
  supabase.reset();
  TransactionService.invalidateCache();
  mocks.user = { uid: "owner" };
});
afterEach(() => {
  cleanup();
  clearOffline();
});

describe("opening the app with saved transactions", () => {
  it("stops loading as soon as the saved copy is read, then shows the fresh rows", async () => {
    writeOffline("transactions-recent:owner:50", [transactionRow("old")]);
    const network = deferred();
    supabase.respond = () => network.promise;

    render(<TransactionProvider><Probe /></TransactionProvider>);
    await vi.waitFor(() => expect(state()).toBe("ready:old"));
    expect(supabase.calls.length).toBeGreaterThan(0); // the refresh is under way

    await act(async () => { network.resolve({ data: [transactionRow("new")], error: null }); });
    await vi.waitFor(() => expect(state()).toBe("ready:new"));
  });

  it("warms the full history after startup and reuses it for later reads", async () => {
    supabase.respond = () => ({ data: [transactionRow("new")], error: null });
    render(<TransactionProvider><Probe /></TransactionProvider>);
    await vi.waitFor(() => expect(state()).toBe("ready:new"));
    expect(supabase.calls).toHaveLength(1);
    await vi.waitFor(() => expect(supabase.calls).toHaveLength(2), { timeout: 2500 });
    expect(await TransactionService.fetchAll("owner")).toHaveLength(1);
    expect(supabase.calls).toHaveLength(2);
  });

  it("keeps loading while the network answers when nothing was saved", async () => {
    const network = deferred();
    supabase.respond = () => network.promise;

    render(<TransactionProvider><Probe /></TransactionProvider>);
    await vi.waitFor(() => expect(supabase.calls.length).toBeGreaterThan(0));
    expect(state()).toBe("loading:");

    await act(async () => { network.resolve({ data: [transactionRow("new")], error: null }); });
    await vi.waitFor(() => expect(state()).toBe("ready:new"));
  });

  it("does not show another account's copy after switching user", async () => {
    writeOffline("transactions-recent:owner:50", [transactionRow("mine")]);
    mocks.user = { uid: "someone-else" };
    const network = deferred();
    supabase.respond = () => network.promise;

    render(<TransactionProvider><Probe /></TransactionProvider>);
    await vi.waitFor(() => expect(supabase.calls.length).toBeGreaterThan(0));
    expect(state()).toBe("loading:");
  });
});
