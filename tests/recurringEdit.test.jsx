import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rules: [],
  updateRecurring: vi.fn(async () => true),
  deleteRecurring: vi.fn(async () => true),
  skipOccurrence: vi.fn(async () => true),
  registerOccurrence: vi.fn(async () => true),
  notification: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  hapticSuccess: vi.fn(async () => true),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key) => key, i18n: { language: "it" } }),
}));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({
    recurring: mocks.rules,
    ready: true,
    updateRecurring: mocks.updateRecurring,
    deleteRecurring: mocks.deleteRecurring,
    skipOccurrence: mocks.skipOccurrence,
    registerOccurrence: mocks.registerOccurrence,
  }),
}));
vi.mock("../src/context/AddTransactionContext.jsx", () => ({
  useAddTransaction: () => ({ openAddTransaction: vi.fn(), canAdd: true }),
}));
vi.mock("../src/utils/categories.jsx", () => ({
  useCategories: () => ({
    expenseCategories: [
      { value: "casa", label: "Casa" },
      { value: "abbonamenti", label: "Abbonamenti" },
    ],
    incomeCategories: [{ value: "stipendio", label: "Stipendio" }],
  }),
}));
vi.mock("../src/utils/notificationUtils.jsx", () => ({
  useNotification: () => mocks.notification,
}));
vi.mock("../src/platform/haptics.js", () => ({
  hapticSuccess: mocks.hapticSuccess,
  hapticTap: vi.fn(async () => true),
}));
vi.mock("../src/components/Planning/BackButton.jsx", () => ({ default: () => null }));
vi.mock("../src/components/Layout/HeaderProfileButton.jsx", () => ({ default: () => null }));
vi.mock("../src/components/Planning/UpcomingList.jsx", () => ({ default: () => null }));

import RecurringPage from "../src/components/Planning/RecurringPage.jsx";
import { nextOccurrence, reanchorForFrequency } from "../src/utils/recurrence.js";
import { RouterProvider } from "../src/router/RouterProvider.jsx";
import { todayDateKey } from "../src/utils/dateUtils.js";

const sampleRule = {
  id: "rule-1",
  type: "expense",
  amountMinor: 1599,
  currency: "EUR",
  description: "Netflix",
  category: "abbonamenti",
  frequency: "monthly",
  anchorDateKey: "2026-01-10",
  nextIndex: 3,
  mode: "auto",
  paused: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rules = [sampleRule];
  mocks.updateRecurring.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  window.history.replaceState({}, "", "/");
});

describe("reanchorForFrequency", () => {
  it("preserves the next occurrence date when changing frequency without lowering nextIndex", () => {
    const expectedNext = nextOccurrence(sampleRule).dateKey; // 2026-04-10
    const yearlyAnchor = reanchorForFrequency(sampleRule, "yearly");
    expect(yearlyAnchor).toBe("2023-04-10");
    expect(nextOccurrence({ ...sampleRule, frequency: "yearly", anchorDateKey: yearlyAnchor }).dateKey).toBe(expectedNext);

    const weeklyAnchor = reanchorForFrequency(sampleRule, "weekly");
    expect(nextOccurrence({ ...sampleRule, frequency: "weekly", anchorDateKey: weeklyAnchor }).dateKey).toBe(expectedNext);
  });

  it("returns null when shifting would fall before 1970", () => {
    const oldRule = { ...sampleRule, nextIndex: 100 };
    expect(reanchorForFrequency(oldRule, "yearly")).toBeNull();
  });
});

describe("RecurringPage editing", () => {
  it("opens the exact local reminder and records only the occurrence currently due", async () => {
    vi.stubEnv("MODE", "mobile");
    const date = todayDateKey();
    const rule = { ...sampleRule, mode: "confirm", anchorDateKey: date, nextIndex: 0 };
    mocks.rules = [rule];
    window.history.replaceState({}, "", `/recurring?reminder=${rule.id}&occurrence=0&due=${date}`);
    render(<RouterProvider><RecurringPage /></RouterProvider>);
    const reminder = screen.getByRole("dialog", { name: "Netflix" });
    fireEvent.click(within(reminder).getByRole("button", { name: "recurring.register" }));
    await waitFor(() => expect(mocks.registerOccurrence).toHaveBeenCalledExactlyOnceWith(rule));
  });

  it("allows editing the amount in the local reminder before recording", async () => {
    vi.stubEnv("MODE", "mobile");
    const date = todayDateKey();
    const rule = { ...sampleRule, mode: "confirm", amountMinor: 40000, description: "Affitto", anchorDateKey: date, nextIndex: 0 };
    mocks.rules = [rule];
    window.history.replaceState({}, "", `/recurring?reminder=${rule.id}&occurrence=0&due=${date}`);
    render(<RouterProvider><RecurringPage /></RouterProvider>);
    const reminder = screen.getByRole("dialog", { name: "Affitto" });
    const input = within(reminder).getByLabelText("transaction.amount");
    expect(input).toHaveValue("400");
    fireEvent.change(input, { target: { value: "405,50" } });
    fireEvent.click(within(reminder).getByRole("button", { name: "recurring.register" }));
    await waitFor(() => expect(mocks.registerOccurrence).toHaveBeenCalledExactlyOnceWith(rule, { amountMinor: 40550 }));
  });

  it("shows a safe fallback when the reminder occurrence is already past the current index", () => {
    vi.stubEnv("MODE", "mobile");
    mocks.rules = [{ ...sampleRule, mode: "confirm", nextIndex: 4 }];
    window.history.replaceState({}, "", "/recurring?reminder=rule-1&occurrence=3&due=2026-04-10");
    render(<RouterProvider><RecurringPage /></RouterProvider>);
    const reminder = screen.getByRole("dialog", { name: "ios:reminders.occurrenceTitle" });
    expect(within(reminder).getByText("ios:reminders.occurrenceUnavailable")).toBeInTheDocument();
    expect(within(reminder).queryByRole("button", { name: "recurring.register" })).not.toBeInTheDocument();
  });

  it("edits description, amount, category, frequency and mode of an existing rule", async () => {
    render(<RecurringPage />);
    fireEvent.click(screen.getByRole("button", { name: /Netflix/ }));

    const actionsDialog = await screen.findByRole("dialog");
    fireEvent.click(within(actionsDialog).getByRole("button", { name: "recurring.edit" }));

    const editSheet = await screen.findByRole("dialog");
    fireEvent.change(within(editSheet).getByLabelText("transactionModal.description"), { target: { value: "Netflix 4K" } });
    fireEvent.change(within(editSheet).getByLabelText("transaction.amount"), { target: { value: "19,99" } });
    fireEvent.click(within(editSheet).getByRole("radio", { name: "Casa" }));
    fireEvent.click(within(editSheet).getByRole("radio", { name: "recurring.frequency.yearly" }));
    fireEvent.click(within(editSheet).getByRole("radio", { name: "recurring.mode.confirm" }));

    fireEvent.click(within(editSheet).getByRole("button", { name: "save" }));

    await waitFor(() => expect(mocks.updateRecurring).toHaveBeenCalledWith("rule-1", {
      description: "Netflix 4K",
      amountMinor: 1999,
      category: "casa",
      mode: "confirm",
      frequency: "yearly",
      anchorDateKey: "2023-04-10",
    }));
    expect(mocks.hapticSuccess).toHaveBeenCalledOnce();
    expect(mocks.notification.success).not.toHaveBeenCalled();
  });
});
