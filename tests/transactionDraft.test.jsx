import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  preferences: { defaultType: "last", defaultCategory: null, quickAmounts: [5, 10] },
  history: [],
  user: { uid: "owner" },
  expense: [{ value: "alimentazione", label: "Alimentazione" }, { value: "trasporti", label: "Trasporti" }],
  income: [{ value: "stipendio", label: "Stipendio" }],
  notification: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key) => key, i18n: { language: "it" } }) }));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({ preferences: { ...mocks.preferences, monthStartDay: 1 }, ready: true }),
}));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => ({ currentUser: mocks.user }) }));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({
  useUnifiedTransactions: () => ({ transactions: mocks.history }), useTransactionActions: () => ({ transactions: mocks.history }),
}));
vi.mock("../src/utils/categories.jsx", () => ({
  useCategories: () => ({
    visibleExpenseCategories: mocks.expense, visibleIncomeCategories: mocks.income,
    expenseCategories: mocks.expense, incomeCategories: mocks.income,
  }),
}));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => mocks.notification }));
vi.mock("../src/platform/haptics.js", () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));

import { LAST_USED_KEY, useTransactionDraft } from "../src/hooks/useTransactionDraft.js";
import { resetSharedMonthForTests, useMonthRange } from "../src/hooks/useMonthRange.js";
import TransactionForm from "../src/components/Transaction/TransactionForm.jsx";

beforeEach(() => {
  localStorage.clear();
  mocks.preferences = { defaultType: "last", defaultCategory: null, quickAmounts: [5, 10] };
  mocks.history = [];
  mocks.user = { uid: "owner" };
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useTransactionDraft", () => {
  it("starts from the last type and category used, then from the preferences", () => {
    localStorage.setItem(LAST_USED_KEY, JSON.stringify({ type: "expense", category: "trasporti" }));
    expect(renderHook(() => useTransactionDraft()).result.current.draft).toEqual(expect.objectContaining({ type: "expense", category: "trasporti" }));
    mocks.preferences = { ...mocks.preferences, defaultType: "income", defaultCategory: "stipendio" };
    expect(renderHook(() => useTransactionDraft()).result.current.draft).toEqual(expect.objectContaining({ type: "income", category: "stipendio" }));
  });

  it("suggests the category from the description until one is picked by hand", async () => {
    mocks.history = [{ id: "h", type: "expense", category: "trasporti", description: "Treno Milano", date: new Date() }];
    const { result } = renderHook(() => useTransactionDraft());
    act(() => result.current.setField("description", "Treno Milano"));
    await waitFor(() => expect(result.current.draft.category).toBe("trasporti"));
    act(() => result.current.chooseCategory("alimentazione"));
    act(() => result.current.setField("description", "Treno Milano Roma"));
    expect(result.current.draft.category).toBe("alimentazione");
  });

  it("builds the saved movement from an expression and remembers type and category", () => {
    const { result } = renderHook(() => useTransactionDraft());
    act(() => result.current.setField("amount", "12,50+4,80"));
    const payload = result.current.buildPayload();
    expect(payload).toEqual(expect.objectContaining({ amountMinor: 1730, amount: 17.3, description: "Alimentazione", category: "alimentazione" }));
    const firstId = payload.clientRequestId;
    act(() => result.current.markSaved(payload));
    expect(JSON.parse(localStorage.getItem(LAST_USED_KEY))).toEqual({ type: "expense", category: "alimentazione" });
    expect(result.current.buildPayload().clientRequestId).not.toBe(firstId);
  });

  it("keeps 'today' meaning today when the form stays open past midnight", () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 20, 23, 59, 30) });
    const { result } = renderHook(() => useTransactionDraft());
    expect(result.current.draft.date).toBe("2026-11-20");
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(result.current.draft.date).toBe("2026-11-21");
  });
});

describe("TransactionForm", () => {
  it("defaults a repeating movement to automatic mode and lets the user choose confirm right away", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(<TransactionForm onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("transactionModal.amount"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("switch", { name: "recurring.repeats" }));
    const modeGroup = screen.getByRole("radiogroup", { name: "recurring.modeLabel" });
    expect(within(modeGroup).getByRole("radio", { name: "recurring.mode.auto" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(modeGroup).getByRole("radio", { name: "recurring.mode.confirm" }));
    fireEvent.submit(screen.getByLabelText("transactionModal.amount").closest("form"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const submitted = onSubmit.mock.calls[0][0];
    expect(submitted.recurring).toEqual(expect.objectContaining({ frequency: "monthly", mode: "confirm" }));
    expect(submitted.clientRequestId).toBe(`rec-${submitted.recurring.id}-${submitted.dateKey}`);
  });

  it("preselects the suggested category without a separate hint", async () => {
    mocks.history = [{ id: "h", type: "expense", category: "trasporti", description: "Treno", date: new Date() }];
    render(<TransactionForm onSubmit={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("transactionModal.description"), { target: { value: "Treno" } });
    expect(screen.queryByTestId("category-suggestion")).toBeNull();
    await waitFor(() => expect(screen.getByRole("radio", { name: /Trasporti/ })).toHaveAttribute("aria-checked", "true"));
  });
});

describe("shared month", () => {
  it("moves the overview and analytics together, and starts over for another account", () => {
    resetSharedMonthForTests();
    const overview = renderHook(() => useMonthRange(null, { shared: true }));
    const analytics = renderHook(() => useMonthRange(null, { shared: true }));
    const list = renderHook(() => useMonthRange());
    const current = overview.result.current.month.getTime();
    act(() => overview.result.current.goToPrevious());
    expect(analytics.result.current.month.getTime()).toBe(overview.result.current.month.getTime());
    expect(analytics.result.current.month.getTime()).toBeLessThan(current);
    expect(list.result.current.month.getTime()).toBe(current);

    mocks.user = { uid: "other" };
    analytics.rerender();
    expect(analytics.result.current.month.getTime()).toBe(current);
  });
});
