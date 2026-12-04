import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addRecurring: vi.fn(async () => true),
  notification: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  hapticSuccess: vi.fn(async () => true),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key) => key, i18n: { language: "it" } }),
}));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({ addRecurring: mocks.addRecurring, ready: true }),
}));
vi.mock("../src/utils/notificationUtils.jsx", () => ({
  useNotification: () => mocks.notification,
}));
vi.mock("../src/platform/haptics.js", () => ({
  hapticSuccess: mocks.hapticSuccess,
  hapticTap: vi.fn(async () => true),
}));

import MakeRecurringSheet from "../src/components/Planning/MakeRecurringSheet.jsx";
import { isRecurringTransaction } from "../src/utils/recurrence.js";
import TransactionActionsDialog from "../src/components/Transaction/TransactionActionsDialog.jsx";
import { todayDateKey } from "../src/utils/dateUtils.js";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.addRecurring.mockResolvedValue(true);
});

afterEach(() => cleanup());

describe("MakeRecurringSheet", () => {
  it("creates a recurring rule from an existing transaction with custom amount, frequency and mode", async () => {
    const today = todayDateKey();
    const tx = {
      id: "owner_manual-1",
      type: "expense",
      amountMinor: 40500,
      amount: 405,
      currency: "EUR",
      description: "Affitto",
      category: "casa",
      dateKey: today,
    };
    const onClose = vi.fn();
    render(<MakeRecurringSheet transaction={tx} onClose={onClose} />);

    const dialog = screen.getByRole("dialog", { name: "recurring.makeRecurringTitle" });
    const amountInput = within(dialog).getByLabelText("transaction.amount");
    expect(amountInput).toHaveValue("405");

    fireEvent.change(amountInput, { target: { value: "400" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "recurring.mode.confirm" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "save" }));

    await waitFor(() => expect(mocks.addRecurring).toHaveBeenCalledExactlyOnceWith({
      type: "expense",
      amountMinor: 40000,
      currency: "EUR",
      description: "Affitto",
      category: "casa",
      frequency: "monthly",
      anchorDateKey: today,
      nextIndex: 1,
      mode: "confirm",
      paused: false,
    }));
    expect(mocks.hapticSuccess).toHaveBeenCalledOnce();
    expect(mocks.notification.success).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("advances nextIndex to skip past cycles when converting an older transaction", async () => {
    const oldTx = {
      id: "owner_old-1",
      type: "expense",
      amountMinor: 5000,
      currency: "EUR",
      description: "Palestra",
      category: "salute",
      dateKey: "2020-01-15",
    };
    render(<MakeRecurringSheet transaction={oldTx} onClose={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "recurring.makeRecurringTitle" });
    fireEvent.click(within(dialog).getByRole("button", { name: "save" }));

    await waitFor(() => expect(mocks.addRecurring).toHaveBeenCalledOnce());
    expect(mocks.addRecurring.mock.calls[0][0].nextIndex).toBeGreaterThan(1);
  });

  it("hides the make recurring action on transactions already linked to a recurring rule", () => {
    const onMakeRecurring = vi.fn();
    const handlers = { onClose: vi.fn(), onEdit: vi.fn(), onDuplicate: vi.fn(), onMakeRecurring, onDelete: vi.fn() };

    expect(isRecurringTransaction({ id: "owner_rec-abc-2026-12-01" })).toBe(true);
    expect(isRecurringTransaction({ id: "owner_manual-1" })).toBe(false);

    const { rerender } = render(
      <TransactionActionsDialog transaction={{ id: "owner_manual-1", description: "Affitto" }} {...handlers} />
    );
    fireEvent.click(screen.getByRole("button", { name: "transactions.actions.makeRecurring" }));
    expect(onMakeRecurring).toHaveBeenCalledOnce();

    rerender(
      <TransactionActionsDialog transaction={{ id: "owner_rec-abc-2026-12-01", description: "Affitto" }} {...handlers} />
    );
    expect(screen.queryByRole("button", { name: "transactions.actions.makeRecurring" })).not.toBeInTheDocument();
  });
});
