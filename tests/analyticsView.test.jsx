/* eslint-disable react/prop-types */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchAll: vi.fn(),
  recent: [],
  t: (key, options) => options?.defaultValue ?? key,
  i18n: { language: "it" },
  state: { user: { uid: "owner" } },
  search: "",
  navigate: vi.fn(),
  planning: { recurring: [], budgets: {}, preferences: { monthStartDay: 1 }, ready: true },
  exportCsv: vi.fn(async () => {}),
  exportPdf: vi.fn(async () => {}),
}));

vi.mock("../src/components/Layout/HeaderProfileButton.jsx", () => ({ default: () => null }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t, i18n: mocks.i18n }),
}));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({
  useUnifiedTransactions: () => ({
    ownerId: mocks.state.user?.uid ?? null,
    isLocal: false,
    transactions: mocks.recent,
    maxTransactions: 10,
    loading: false,
    fetchAllTransactions: mocks.fetchAll,
  }), useTransactionActions: () => ({
    ownerId: mocks.state.user?.uid ?? null,
    isLocal: false,
    transactions: mocks.recent,
    maxTransactions: 10,
    loading: false,
    fetchAllTransactions: mocks.fetchAll,
  }),
}));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => ({ currentUser: mocks.state.user }) }));
vi.mock("../src/context/PlanningProvider.jsx", () => ({ usePlanning: () => mocks.planning }));
vi.mock("../src/router/RouterProvider", async (importOriginal) => ({
  ...(await importOriginal()),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useOptionalNavigate: () => mocks.navigate,
  useOptionalLocation: () => ({ pathname: "/analytics", search: mocks.search }),
}));
vi.mock("../src/utils/categories.jsx", () => ({
  useCategories: () => ({
    expenseCategories: [{ value: "cibo", label: "🍕 Cibo" }],
    incomeCategories: [{ value: "stipendio", label: "💼 Stipendio" }],
  }),
}));
vi.mock("../src/utils/ThemeProvider.jsx", () => ({ useTheme: () => ({ isDarkMode: false }) }));
vi.mock("../src/utils/analyticsExport", () => ({
  exportAnalyticsCsv: (...args) => mocks.exportCsv(...args),
  exportAnalyticsPdf: (...args) => mocks.exportPdf(...args),
}));
vi.mock("../src/utils/downloadUtils.jsx", () => ({
  getCurrentProfileName: async () => "ada",
  generateExportFileName: () => "report.csv",
}));

import TransactionAnalytics from "../src/components/Analytics/TransactionAnalytics.jsx";
import { resetSharedMonthForTests } from "../src/hooks/useMonthRange.js";

const now = new Date();
const tx = (id, type, category, amountMinor, day) => ({
  id, type, category, amountMinor, amount: amountMinor / 100, description: `desc-${id}`,
  date: new Date(now.getFullYear(), now.getMonth(), day, 12),
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  localStorage.clear();
  mocks.state.user = { uid: "owner" };
  mocks.fetchAll.mockReset();
  mocks.search = "";
  mocks.planning = { recurring: [], budgets: {}, preferences: { monthStartDay: 1 }, ready: true };
  resetSharedMonthForTests();
});
afterEach(cleanup);

describe("TransactionAnalytics", () => {
  it("loads one bounded range and renders totals, top categories and top movements", async () => {
    mocks.fetchAll.mockResolvedValue([
      tx("a", "expense", "cibo", 1250, 1),
      tx("b", "income", "stipendio", 200000, 1),
    ]);
    render(<TransactionAnalytics />);
    expect(await screen.findByText("analytics.title")).toBeInTheDocument();
    expect(mocks.fetchAll).toHaveBeenCalledTimes(1);
    const range = mocks.fetchAll.mock.calls[0][0];
    expect(range.startDate).toBeInstanceOf(Date);
    expect(range.endDate).toBeInstanceOf(Date);
    expect(screen.getAllByText("Cibo").length).toBeGreaterThan(0);
    expect(screen.getByText("desc-a")).toBeInTheDocument();
    expect(screen.queryByText("desc-b")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "dashboard.income" }));
    expect(screen.getAllByText("Stipendio").length).toBeGreaterThan(0);
    expect(screen.getByText("desc-b")).toBeInTheDocument();
  });

  it("shows the cash flow, its detail on tap and the share sheet", async () => {
    mocks.fetchAll.mockResolvedValue([
      tx("a", "expense", "cibo", 50000, 1),
      tx("b", "income", "stipendio", 200000, 1),
    ]);
    render(<TransactionAnalytics />);
    const card = await screen.findByTestId("cash-flow");
    const detail = within(card).getByTestId("cash-flow-detail");
    expect(detail).toHaveTextContent("analytics.flow.leftSummary");
    expect(within(card).getByRole("button", { name: /analytics\.flow\.left.*75%/ })).toBeInTheDocument();
    const food = within(card).getByRole("button", { name: /^Cibo.*25%/ });
    fireEvent.click(food);
    expect(food).toHaveAttribute("aria-pressed", "true");
    expect(detail).toHaveTextContent("analytics.flow.ofIncome");
    expect(within(detail).getByRole("button", { name: "analytics.flow.view" })).toBeInTheDocument();
    fireEvent.click(food);
    expect(detail).toHaveTextContent("analytics.flow.leftSummary");

    // The pointer still over a released flow does not keep it highlighted.
    fireEvent.pointerEnter(food, { pointerType: "mouse" });
    fireEvent.click(food);
    fireEvent.click(food);
    expect(card.querySelector("[data-state='active']")).toBeNull();

    // The detail's button, Escape and the empty space let it go too.
    for (const release of [
      () => fireEvent.click(within(detail).getByRole("button", { name: "analytics.flow.clear" })),
      () => fireEvent.keyDown(document, { key: "Escape" }),
      () => fireEvent.click(within(card).getByRole("group", { name: "analytics.flow.title" })),
    ]) {
      fireEvent.click(food);
      expect(food).toHaveAttribute("aria-pressed", "true");
      release();
      expect(food).toHaveAttribute("aria-pressed", "false");
      expect(detail).toHaveTextContent("analytics.flow.leftSummary");
    }

    fireEvent.click(within(card).getByRole("button", { name: "analytics.flow.share" }));
    const sheet = await screen.findByRole("dialog", { name: "analytics.flow.share" });
    // Amounts are never shared by default.
    expect(within(sheet).getByRole("switch", { name: "analytics.flow.showAmounts" })).toHaveAttribute("aria-checked", "false");
  });

  it("opens the movements of the chosen year only", async () => {
    mocks.fetchAll.mockResolvedValue([tx("a", "expense", "cibo", 50000, 1)]);
    render(<TransactionAnalytics />);
    fireEvent.click(await screen.findByRole("radio", { name: "analytics.periods.year" }));
    const card = await screen.findByTestId("cash-flow");
    fireEvent.click(await within(card).findByRole("button", { name: /^Cibo/ }));
    fireEvent.click(within(card).getByRole("button", { name: "analytics.flow.view" }));
    const year = now.getFullYear();
    expect(mocks.navigate).toHaveBeenLastCalledWith(`/transactions?category=cibo&type=expense&from=${year}-01-01&to=${year}-12-31`);
  });

  it("explains a permission error instead of showing stale data", async () => {
    mocks.fetchAll.mockRejectedValue(Object.assign(new Error("denied"), { code: "permission-denied" }));
    render(<TransactionAnalytics />);
    expect(await screen.findByRole("alert")).toHaveTextContent("security.emailVerificationRequired");
  });

  it("persists the chosen period and reloads for the new range", async () => {
    mocks.fetchAll.mockResolvedValue([tx("a", "expense", "cibo", 100, 1)]);
    render(<TransactionAnalytics />);
    fireEvent.click(await screen.findByRole("radio", { name: "analytics.periods.year" }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem("analytics-period")).period).toBe("year"));
    await waitFor(() => expect(mocks.fetchAll.mock.calls.length).toBeGreaterThan(1));
  });

  it("enables CSV export only when the period has data", async () => {
    mocks.fetchAll.mockResolvedValue([tx("a", "expense", "cibo", 100, 1)]);
    render(<TransactionAnalytics />);
    const button = await screen.findByRole("button", { name: "analytics.exportCsv" });
    expect(button).toBeEnabled();
    cleanup();
    mocks.fetchAll.mockResolvedValue([]);
    render(<TransactionAnalytics />);
    expect(await screen.findByRole("button", { name: "analytics.exportCsv" })).toBeDisabled();
  });

  it("offers both formats from one Export button on narrow screens", async () => {
    mocks.fetchAll.mockResolvedValue([tx("a", "expense", "cibo", 100, 1)]);
    mocks.exportCsv.mockClear();
    mocks.exportPdf.mockClear();
    render(<TransactionAnalytics />);
    fireEvent.click(await screen.findByRole("button", { name: "analytics.export" }));
    const sheet = await screen.findByRole("dialog", { name: "analytics.export" });
    expect(within(sheet).getByText("analytics.exportDescription")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "analytics.exportPdf" }));
    await waitFor(() => expect(mocks.exportPdf).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "analytics.export" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "analytics.exportCsv" }));
    await waitFor(() => expect(mocks.exportCsv).toHaveBeenCalledTimes(1));
    expect(mocks.exportPdf).toHaveBeenCalledTimes(1);
  });

  it("keeps the Export button disabled without data", async () => {
    mocks.fetchAll.mockResolvedValue([]);
    render(<TransactionAnalytics />);
    expect(await screen.findByRole("button", { name: "analytics.export" })).toBeDisabled();
  });

  it("does not query Firestore for a signed-out visitor", async () => {
    mocks.state.user = null;
    render(<TransactionAnalytics />);
    await screen.findByText("analytics.title");
    expect(mocks.fetchAll).not.toHaveBeenCalled();
    expect(within(document.body).queryByRole("alert")).toBeNull();
  });
});

describe("analytics periods", () => {
  it("offers month, year and custom, and steps through months with the switcher", async () => {
    mocks.fetchAll.mockResolvedValue([tx("a", "expense", "cibo", 100, 1)]);
    render(<TransactionAnalytics />);
    const periods = await screen.findByRole("radiogroup", { name: "analytics.period" });
    expect(within(periods).getAllByRole("radio").map((radio) => radio.textContent))
      .toEqual(["analytics.periods.month", "analytics.periods.year", "analytics.periods.custom"]);
    expect(await screen.findByText("desc-a")).toBeInTheDocument();
    // Last month is already in the loaded range (it is part of the trend): no new request.
    const calls = mocks.fetchAll.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "monthSwitcher.previous" }));
    await waitFor(() => expect(screen.queryByText("desc-a")).toBeNull());
    expect(mocks.fetchAll.mock.calls.length).toBe(calls);
    fireEvent.click(screen.getByRole("button", { name: "monthSwitcher.next" }));
    expect(await screen.findByText("desc-a")).toBeInTheDocument();
    // Further back than the trend, the range grows and is loaded.
    for (let step = 0; step < 7; step += 1) fireEvent.click(screen.getByRole("button", { name: "monthSwitcher.previous" }));
    await waitFor(() => expect(mocks.fetchAll.mock.calls.length).toBeGreaterThan(calls));
  });

  it("opens an older saved 'last month' preference on the month view", async () => {
    localStorage.setItem("analytics-period", JSON.stringify({ period: "lastMonth" }));
    mocks.fetchAll.mockResolvedValue([]);
    render(<TransactionAnalytics />);
    expect(await screen.findByRole("radio", { name: "analytics.periods.month" })).toHaveAttribute("aria-checked", "true");
  });

  it("shows the month-end forecast in full for the current month, opened from ?period=month", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 15, 12) });
    try {
      localStorage.setItem("analytics-period", JSON.stringify({ period: "year" }));
      mocks.search = "?period=month";
      mocks.fetchAll.mockResolvedValue([
        { id: "s", type: "income", category: "stipendio", amountMinor: 200000, amount: 2000, description: "Stipendio", dateKey: "2026-11-01", date: new Date(2026, 10, 1, 12) },
        { id: "c", type: "expense", category: "cibo", amountMinor: 14000, amount: 140, description: "Spesa", dateKey: "2026-11-10", date: new Date(2026, 10, 10, 12) },
      ]);
      render(<TransactionAnalytics />);
      expect(await screen.findByRole("radio", { name: "analytics.periods.month" })).toHaveAttribute("aria-checked", "true");
      const forecast = await screen.findByTestId("month-projection-detail");
      expect(within(forecast).getByText("dashboard.projectionLabel")).toBeInTheDocument();
      expect(within(forecast).getByText("dashboard.forecast.current")).toBeInTheDocument();
      // €140 over 15 days: €140 more for the 15 days left.
      expect(within(forecast).getByText("dashboard.forecast.variable").nextSibling).toHaveTextContent(/140\.00/);
      fireEvent.click(screen.getByRole("radio", { name: "analytics.periods.year" }));
      expect(screen.queryByTestId("month-projection-detail")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
