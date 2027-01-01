import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { uid: "owner", emailVerified: true },
  fetchAll: vi.fn(),
  deleteTransaction: vi.fn(),
  transactions: [
    { id: "t1", type: "expense", amountMinor: 4200, amount: 42, description: "Esselunga", category: "supermercato", dateKey: "2026-11-10", date: new Date(2026, 10, 10, 12) },
    { id: "t2", type: "expense", amountMinor: 1500, amount: 15, description: "Biglietto treno", category: "trasporti", dateKey: "2026-11-12", date: new Date(2026, 10, 12, 12) },
  ],
  t: (key, options) => options?.defaultValue ?? key,
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t, i18n: { language: "it" } }),
}));
vi.mock("../src/components/Layout/HeaderProfileButton.jsx", () => ({ default: () => null }));
vi.mock("../src/context/AuthProvider.jsx", () => ({
  useAuth: () => ({ currentUser: mocks.user, loading: false, profileName: "Ada", profileNameLoading: false }),
}));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({
  useUnifiedTransactions: () => ({
    transactions: mocks.transactions,
    ownerId: mocks.user.uid,
    isLocal: false,
    loading: false,
    maxTransactions: 10,
    fetchAllTransactions: mocks.fetchAll,
    deleteTransaction: mocks.deleteTransaction,
    fetchTransactionPage: async () => ({ items: mocks.transactions, nextCursor: null, hasMore: false }),
    getTotalTransactionCount: async () => mocks.transactions.length,
    recentRevision: 1,
  }), useTransactionActions: () => ({
    transactions: mocks.transactions,
    ownerId: mocks.user.uid,
    isLocal: false,
    loading: false,
    maxTransactions: 10,
    fetchAllTransactions: mocks.fetchAll,
    deleteTransaction: mocks.deleteTransaction,
    fetchTransactionPage: async () => ({ items: mocks.transactions, nextCursor: null, hasMore: false }),
    getTotalTransactionCount: async () => mocks.transactions.length,
    recentRevision: 1,
  }),
}));
vi.mock("../src/context/AddTransactionContext.jsx", () => ({
  useAddTransaction: () => ({ openAddTransaction: vi.fn(), canAdd: true }),
}));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({
    recurring: [],
    budgets: { supermercato: 10000 },
    preferences: { monthStartDay: 1, hiddenCategories: [], categoryOrder: { expense: [], income: [] } },
    ready: true,
  }),
}));
vi.mock("../src/components/Transaction/TransactionModal.jsx", () => ({
  default: ({ onDelete }) => onDelete ? <button onClick={onDelete}>Open delete confirmation</button> : null,
}));

import { RouterProvider } from "../src/router/RouterProvider.jsx";
import { PrivacyProvider } from "../src/context/PrivacyProvider.jsx";
import Dashboard from "../src/components/Dashboard/Dashboard.jsx";
import { resetSharedMonthForTests } from "../src/hooks/useMonthRange.js";
import TransactionList from "../src/components/Transaction/TransactionList.jsx";

beforeEach(() => {
  // The fixtures are dated November 2026: keep "this month" on them whatever the real date.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 20, 12) });
  resetSharedMonthForTests();
  mocks.fetchAll.mockReset().mockImplementation(async () => mocks.transactions);
  mocks.deleteTransaction.mockReset();
  localStorage.clear();
  document.documentElement.classList.remove("privacy-masked");
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} });
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Category drill-down & Dashboard privacy toggle", () => {
  it("shows the three latest transactions between the summary and spending categories", async () => {
    const originalTransactions = mocks.transactions;
    const today = new Date();
    const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
    mocks.transactions = ["Esselunga", "Biglietto treno", "Farmacia", "Cinema"].map((description, index) => ({
      ...originalTransactions[0],
      id: `t${4 - index}`,
      description,
      dateKey,
      date: new Date(today.getFullYear(), today.getMonth(), 1, 12),
      createdAt: new Date(today.getFullYear(), today.getMonth(), 1, index + 8),
    }));
    try {
      window.history.replaceState({}, "", "/dashboard");
      render(<RouterProvider><PrivacyProvider><Dashboard /></PrivacyProvider></RouterProvider>);
      const recent = await screen.findByRole("region", { name: "recentTransactions.title" });
      await within(recent).findByRole("button", { name: /Cinema/ });
      expect(within(recent).getAllByRole("listitem")).toHaveLength(3);
      expect(within(recent).queryByRole("button", { name: /Esselunga/ })).not.toBeInTheDocument();
      expect(within(recent).getByRole("link", { name: "recentTransactions.viewAll" })).toHaveAttribute("href", "/transactions");
      const summary = screen.getByRole("region", { name: "dashboard.summary" });
      const spending = screen.getByRole("region", { name: "dashboard.whereMoneyGoes" });
      expect(summary.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(recent.compareDocumentPosition(spending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      mocks.transactions = originalTransactions;
    }
  });

  it("keeps the current month visible during a refresh and hides it when changing month", async () => {
    window.history.replaceState({}, "", "/dashboard");
    const view = render(<RouterProvider><PrivacyProvider><Dashboard /></PrivacyProvider></RouterProvider>);
    await screen.findByRole("button", { name: /Esselunga/ });

    let resolveRefresh;
    mocks.fetchAll.mockReturnValueOnce(new Promise((resolve) => { resolveRefresh = resolve; }));
    mocks.transactions = [...mocks.transactions];
    view.rerender(<RouterProvider><PrivacyProvider><Dashboard /></PrivacyProvider></RouterProvider>);
    // The first render also loaded the same days of last month once, for the
    // comparison; live updates reload only the month on screen.
    await waitFor(() => expect(mocks.fetchAll).toHaveBeenCalledTimes(3));
    expect(screen.getByRole("button", { name: /Esselunga/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "dashboard.summary" })).toHaveTextContent("dashboard.overspent");
    expect(within(screen.getByRole("region", { name: "dashboard.whereMoneyGoes" })).getByRole("link", { name: /supermercato/ })).toBeInTheDocument();
    const updated = mocks.transactions.map((item) => item.id === "t1" ? { ...item, description: "Esselunga aggiornata" } : item);
    await act(async () => resolveRefresh(updated));
    expect(screen.getByRole("button", { name: /Esselunga aggiornata/ })).toBeInTheDocument();

    let resolveOldMonth;
    mocks.fetchAll.mockReturnValueOnce(new Promise((resolve) => { resolveOldMonth = resolve; }));
    mocks.transactions = [...mocks.transactions];
    view.rerender(<RouterProvider><PrivacyProvider><Dashboard /></PrivacyProvider></RouterProvider>);
    await waitFor(() => expect(mocks.fetchAll).toHaveBeenCalledTimes(4));
    mocks.fetchAll.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: "monthSwitcher.previous" }));
    expect(screen.queryByRole("button", { name: /Esselunga/ })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "dashboard.summary" })).not.toHaveTextContent("dashboard.overspent");
    await act(async () => resolveOldMonth(updated));
    expect(screen.queryByRole("button", { name: /Esselunga/ })).not.toBeInTheDocument();
  });

  it("confirms deletion from recent transactions and keeps the editor on failure", async () => {
    const originalTransactions = mocks.transactions;
    // A deleted movement leaves the recent list.
    mocks.deleteTransaction.mockResolvedValueOnce(false).mockImplementationOnce(async (id) => {
      mocks.transactions = mocks.transactions.filter((item) => item.id !== id);
      return true;
    });
    onTestFinished(() => { mocks.transactions = originalTransactions; });
    window.history.replaceState({}, "", "/dashboard");
    render(<RouterProvider><PrivacyProvider><Dashboard /></PrivacyProvider></RouterProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Esselunga/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open delete confirmation" }));
    let dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "cancel" }));
    expect(mocks.deleteTransaction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Open delete confirmation" }));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "transactions.deleteConfirm" }));
    await waitFor(() => expect(mocks.deleteTransaction).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("Esselunga")).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "transactions.deleteConfirm" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.deleteTransaction).toHaveBeenLastCalledWith("t1");
    expect(screen.queryByRole("button", { name: /Esselunga/ })).not.toBeInTheDocument();
  });

  it("renders clickable category links and privacy toggle on Dashboard", async () => {
    window.history.replaceState({}, "", "/dashboard");
    render(
      <RouterProvider>
        <PrivacyProvider>
          <Dashboard />
        </PrivacyProvider>
      </RouterProvider>
    );

    // One card for spending and budgets: the budgeted category appears once, against its limit.
    const categoryLinks = await screen.findAllByRole("link", { name: /supermercato/ });
    expect(categoryLinks).toHaveLength(1);
    expect(categoryLinks[0].getAttribute("href")).toMatch(/^\/transactions\?category=supermercato&type=expense&month=\d{4}-\d{2}$/);
    expect(categoryLinks[0].closest("[data-testid='budget-row']")).toHaveAttribute("data-status", "ok");
    expect(within(categoryLinks[0]).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42");
    const trainLink = screen.getByRole("link", { name: /trasporti/ });
    expect(trainLink.closest("[data-testid='budget-row']")).toBeNull();
    expect(trainLink).toHaveTextContent("26%");

    const privacyToggle = screen.getByRole("button", { name: "privacy.hideAmounts" });
    fireEvent.click(privacyToggle);
    expect(document.documentElement.classList.contains("privacy-masked")).toBe(true);
    expect(screen.getByRole("button", { name: "privacy.showAmounts" })).toBeInTheDocument();
  });

  it("initializes TransactionList filters from drill-down URL params and resets them", async () => {
    window.history.replaceState({}, "", "/transactions?category=supermercato&type=expense&allTime=1");
    render(
      <RouterProvider>
        <TransactionList />
      </RouterProvider>
    );

    expect(await screen.findByText("Esselunga")).toBeInTheDocument();
    expect(screen.queryByText("Biglietto treno")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("reset-filters"));
    await waitFor(() => expect(screen.getByText("Biglietto treno")).toBeInTheDocument());
  });

  it("keeps the list within the days of a drill-down", async () => {
    const originalTransactions = mocks.transactions;
    onTestFinished(() => { mocks.transactions = originalTransactions; });
    mocks.transactions = [
      { ...originalTransactions[0], id: "in", description: "Di quest'anno", dateKey: "2026-11-03", date: new Date(2026, 10, 3, 12) },
      { ...originalTransactions[0], id: "out", description: "Dell'anno scorso", dateKey: "2025-11-03", date: new Date(2025, 10, 3, 12) },
    ];
    window.history.replaceState({}, "", "/transactions?category=supermercato&type=expense&from=2026-01-01&to=2026-12-31");
    render(<RouterProvider><TransactionList /></RouterProvider>);
    expect(await screen.findByText("Di quest'anno")).toBeInTheDocument();
    expect(screen.queryByText("Dell'anno scorso")).not.toBeInTheDocument();
  });
});
