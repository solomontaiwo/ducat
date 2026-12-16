import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transactions: [],
  add: vi.fn(),
  t: (key) => key,
  categories: [{ value: "shopping", label: "Shopping" }],
}));

vi.mock("../src/hooks/useMediaQuery.js", () => ({ useMediaQuery: () => false }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t, i18n: { language: "en" } }) }));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("../src/utils/categories.jsx", () => ({
  useCategories: () => ({ visibleExpenseCategories: mocks.categories, visibleIncomeCategories: mocks.categories }),
}));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({ preferences: { defaultType: "expense", defaultCategory: "shopping" }, ready: true }),
}));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => {
  const value = () => ({ transactions: mocks.transactions, addTransaction: mocks.add, isLocal: false, canAddMoreTransactions: true });
  return { useUnifiedTransactions: value, useTransactionActions: value };
});
vi.mock("../src/platform/haptics.js", () => ({ hapticSuccess: vi.fn(), hapticTap: vi.fn() }));

import TransactionForm from "../src/components/Transaction/TransactionForm.jsx";
import QuickAddForm from "../src/components/Dashboard/QuickAddForm.jsx";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.transactions = [];
});
afterEach(() => cleanup());

const hint = () => screen.queryByTestId("duplicate-hint");
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

// Like the provider: the movement is in the history before the save resolves.
const pendingSave = () => {
  let resolve;
  const save = (payload) => {
    mocks.transactions = [{ ...payload, id: "saved" }];
    return new Promise((done) => { resolve = done; });
  };
  return { save, resolve: (success) => resolve(success) };
};

describe("duplicate hint while saving", () => {
  const renderForm = (onSubmit) => {
    const element = () => <TransactionForm onSubmit={onSubmit} onCancel={vi.fn()} />;
    const view = render(element());
    type("transactionModal.amount", "43");
    fireEvent.submit(document.querySelector("form"));
    view.rerender(element());
    return () => view.rerender(element());
  };

  it("never reports the movement being saved as its own duplicate", async () => {
    const pending = pendingSave();
    renderForm(pending.save);
    expect(hint()).toBeNull();

    pending.resolve(true);
    // The form stays on screen while its sheet closes.
    await waitFor(() => expect(screen.queryByText("transactionModal.adding")).toBeNull());
    expect(hint()).toBeNull();
  });

  it("warns again when the save fails", async () => {
    const pending = pendingSave();
    renderForm(pending.save);
    pending.resolve(false);
    await waitFor(() => expect(hint()).not.toBeNull());
  });

  it("keeps the quick entry row quiet while saving, then warns on a repeat", async () => {
    const pending = pendingSave();
    mocks.add.mockImplementation(pending.save);
    const view = render(<QuickAddForm />);
    type("transactionModal.amount", "43");
    fireEvent.submit(document.querySelector("form"));
    view.rerender(<QuickAddForm />);
    expect(hint()).toBeNull();

    pending.resolve(true);
    await waitFor(() => expect(screen.getByLabelText("transactionModal.amount")).toHaveValue(""));
    expect(hint()).toBeNull();
    type("transactionModal.amount", "43");
    expect(hint()).not.toBeNull();
  });
});
