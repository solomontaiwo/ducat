import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TransactionList from "../src/components/Transaction/TransactionList.jsx";

const mocks = vi.hoisted(() => ({
  user: { uid: "owner" },
  transactions: [],
  fetch: vi.fn(), observers: [],
  t: (key, options) => options?.returnObjects ? [] : key === "transactions.bulk.selected" ? String(options.count) + " selected" : key,
}));
vi.mock("../src/components/Layout/HeaderProfileButton.jsx", () => ({ default: () => null }));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => ({ currentUser: mocks.user, loading: false }) }));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({ useUnifiedTransactions: () => ({
  transactions: mocks.transactions, loading: false, get ownerId() { return mocks.user?.uid ?? null; }, isLocal: false,
  fetchAllTransactions: mocks.fetch, recentRevision: 0,
}) , useTransactionActions: () => ({
  transactions: mocks.transactions, loading: false, get ownerId() { return mocks.user?.uid ?? null; }, isLocal: false,
  fetchAllTransactions: mocks.fetch, recentRevision: 0,
})}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t, i18n: { language: "it" } }) }));
vi.mock("../src/components/Transaction/TransactionModal.jsx", () => ({ default: () => null }));

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const item = (id) => ({ id, description: id, date: new Date(), amount: 5, category: "altro", type: "expense" });
const intersect = () => act(() => {
  mocks.observers.filter((observer) => observer.active).forEach((observer) => observer.callback([{ isIntersecting: true }]));
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetch.mockReset();
  mocks.transactions = [];
  mocks.observers = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback) { this.callback = callback; mocks.observers.push(this); }
    observe() { this.active = true; }
    unobserve() { this.active = false; }
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each(["success", "failure"])("ignores stale period %s after changing dates", async (outcome) => {
  const old = deferred();
  mocks.fetch.mockReturnValueOnce(old.promise).mockResolvedValueOnce([item("current")]);
  render(<TransactionList />);
  fireEvent.click(screen.getByRole("button", { name: "transactions.filters.allTime" }));
  await screen.findByText("current");
  await act(async () => {
    if (outcome === "success") old.resolve([item("obsolete")]);
    else old.reject(new Error("offline"));
  });
  expect(screen.queryByText("obsolete")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("filters and selects the entire period before rendering the next batch", async () => {
  const rows = Array.from({ length: 47 }, (_, i) => ({ ...item("row-" + i), amount: i + 1 }));
  mocks.fetch.mockResolvedValue(rows);
  render(<TransactionList />);
  await screen.findByText("47");
  expect(screen.queryByText("transactions.loadAll")).not.toBeInTheDocument();
  const hidden = rows.filter(row => !screen.queryByText(row.description));
  expect(hidden).toHaveLength(7);
  fireEvent.click(screen.getByTestId("toggle-bulk-select"));
  fireEvent.click(screen.getByText("transactions.bulk.selectAll"));
  expect(screen.getByText("47 selected")).toBeInTheDocument();
  fireEvent.click(screen.getByTestId("toggle-advanced-filters"));
  fireEvent.change(screen.getByLabelText("transactions.filters.minAmount"), { target: { value: "5" } });
  expect(screen.getByText("0 selected")).toBeInTheDocument();
  fireEvent.click(screen.getByText("transactions.bulk.selectAll"));
  expect(screen.getByText("43 selected")).toBeInTheDocument();
  intersect();
  await waitFor(() => expect(rows.filter(row => screen.queryByText(row.description))).toHaveLength(43));
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it("warns about partial offline data and prevents select all", async () => {
  mocks.fetch.mockResolvedValue(Object.assign([item("recent")], { partial: true }));
  render(<TransactionList />);
  await screen.findByText("offline.partialData");
  fireEvent.click(screen.getByTestId("toggle-bulk-select"));
  expect(screen.queryByText("transactions.bulk.selectAll")).not.toBeInTheDocument();
});
