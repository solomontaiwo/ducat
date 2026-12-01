/* eslint-disable react/prop-types */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchAll: vi.fn(),
  recent: [],
  t: (key, options) => options?.defaultValue ?? key,
  i18n: { language: "it" },
  state: { isDemo: false, user: { uid: "owner" } },
  exportCsv: vi.fn(async () => {}),
  exportPdf: vi.fn(async () => {}),
}));

vi.mock("../src/components/Layout/HeaderProfileButton.jsx", () => ({ default: () => null }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t, i18n: mocks.i18n }),
}));
vi.mock("recharts", () => {
  const Box = ({ children }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Box, PieChart: Box, Pie: () => null, Sector: () => null, AreaChart: Box, Area: () => null,
    BarChart: Box, Bar: () => null, XAxis: () => null, YAxis: () => null, CartesianGrid: () => null,
    Tooltip: () => null, Legend: () => null,
  };
});
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({
  useUnifiedTransactions: () => ({
    isDemo: mocks.state.isDemo,
    transactions: mocks.recent,
    maxTransactions: 10,
    loading: false,
    fetchAllTransactions: mocks.fetchAll,
  }),
}));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => ({ currentUser: mocks.state.user }) }));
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
import { useAnalyticsData } from "../src/hooks/useAnalyticsData.js";

const now = new Date();
const tx = (id, type, category, amountMinor, day) => ({
  id, type, category, amountMinor, amount: amountMinor / 100, description: `desc-${id}`,
  date: new Date(now.getFullYear(), now.getMonth(), day, 12),
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  localStorage.clear();
  mocks.state.isDemo = false;
  mocks.state.user = { uid: "owner" };
  mocks.fetchAll.mockReset();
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
    fireEvent.click(screen.getByRole("radio", { name: "dashboard.income" }));
    expect(screen.getAllByText("Stipendio").length).toBeGreaterThan(0);
    expect(screen.getByText("desc-b")).toBeInTheDocument();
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

describe("analytics range cache", () => {
  const recent = [];
  const startDate = new Date(2026, 0, 1);
  const endDate = new Date(2026, 0, 31);
  const user = { uid: "cache-owner" };

  it("does not cache a superseded response for the same range", async () => {
    let resolveOld;
    const fetchAllTransactions = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce([{ id: "new" }])
      .mockImplementation(() => new Promise(() => {}));
    const props = { isDemo: false, recentTransactions: recent, currentUser: user, fetchAllTransactions, startDate, endDate, refreshKey: 0 };
    const { result, rerender } = renderHook((input) => useAnalyticsData(input), { initialProps: props });
    rerender({ ...props, refreshKey: 1 });
    await waitFor(() => expect(result.current.analyticsData).toEqual([{ id: "new" }]));
    await act(async () => { resolveOld([{ id: "old" }]); });
    rerender({ ...props, refreshKey: 2 });
    await waitFor(() => expect(fetchAllTransactions).toHaveBeenCalledTimes(3));
    expect(result.current.analyticsData).toEqual([{ id: "new" }]);
  });

  it("discards cached data when the view is unmounted", async () => {
    const fetchAllTransactions = vi.fn().mockResolvedValueOnce([{ id: "private" }]).mockImplementation(() => new Promise(() => {}));
    const props = { isDemo: false, recentTransactions: recent, currentUser: user, fetchAllTransactions, startDate, endDate };
    const first = renderHook(() => useAnalyticsData(props));
    await waitFor(() => expect(first.result.current.analyticsData).toEqual([{ id: "private" }]));
    first.unmount();
    const second = renderHook(() => useAnalyticsData(props));
    expect(second.result.current.analyticsData).toEqual([]);
    expect(second.result.current.isLoadingAnalyticsData).toBe(true);
  });

  it("clears the previous owner's data when the account changes", async () => {
    const fetchAllTransactions = vi.fn().mockResolvedValueOnce([{ id: "private" }]).mockImplementation(() => new Promise(() => {}));
    const props = { isDemo: false, recentTransactions: recent, currentUser: user, fetchAllTransactions, startDate, endDate };
    const { result, rerender } = renderHook((input) => useAnalyticsData(input), { initialProps: props });
    await waitFor(() => expect(result.current.analyticsData).toEqual([{ id: "private" }]));
    rerender({ ...props, currentUser: { uid: "other-owner" } });
    expect(result.current.analyticsData).toEqual([]);
    expect(result.current.isLoadingAnalyticsData).toBe(true);
  });
});
