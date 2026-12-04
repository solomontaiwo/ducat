import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  registerOccurrence: vi.fn(async () => true),
  notification: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  hapticSuccess: vi.fn(async () => true),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key) => key, i18n: { language: "it" } }),
}));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({ registerOccurrence: mocks.registerOccurrence }),
}));
vi.mock("../src/utils/notificationUtils.jsx", () => ({
  useNotification: () => mocks.notification,
}));
vi.mock("../src/platform/haptics.js", () => ({
  hapticSuccess: mocks.hapticSuccess,
  hapticTap: vi.fn(async () => true),
}));
vi.mock("../src/components/Transaction/TransactionRow.jsx", () => ({
  CategoryBadge: () => null,
}));

import UpcomingList from "../src/components/Planning/UpcomingList.jsx";

const rentRule = {
  id: "rent-1",
  type: "expense",
  amountMinor: 40000,
  currency: "EUR",
  description: "Affitto",
  category: "casa",
  frequency: "monthly",
  anchorDateKey: "2026-12-01",
  nextIndex: 0,
  mode: "confirm",
  paused: false,
};

const dueItem = { rule: rentRule, dateKey: "2026-12-01", index: 0, daysAway: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.registerOccurrence.mockResolvedValue(true);
});

afterEach(() => cleanup());

describe("UpcomingList confirmation sheet", () => {
  it("opens with the rule amount prefilled and records without override when unchanged", async () => {
    render(<UpcomingList items={[dueItem]} />);
    fireEvent.click(screen.getByRole("button", { name: "recurring.register" }));

    const dialog = await screen.findByRole("dialog", { name: "Affitto" });
    const input = within(dialog).getByLabelText("transaction.amount");
    expect(input).toHaveValue("400");

    fireEvent.click(within(dialog).getByRole("button", { name: "recurring.register" }));
    await waitFor(() => expect(mocks.registerOccurrence).toHaveBeenCalledExactlyOnceWith(rentRule));
    expect(mocks.hapticSuccess).toHaveBeenCalledOnce();
  });

  it("passes the edited amount as a one-off override", async () => {
    render(<UpcomingList items={[dueItem]} />);
    fireEvent.click(screen.getByRole("button", { name: "recurring.register" }));

    const dialog = await screen.findByRole("dialog", { name: "Affitto" });
    const input = within(dialog).getByLabelText("transaction.amount");
    fireEvent.change(input, { target: { value: "405,75" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "recurring.register" }));

    await waitFor(() => expect(mocks.registerOccurrence).toHaveBeenCalledExactlyOnceWith(rentRule, { amountMinor: 40575 }));
    expect(mocks.hapticSuccess).toHaveBeenCalledOnce();
  });

  it("rejects an invalid amount without calling registerOccurrence", async () => {
    render(<UpcomingList items={[dueItem]} />);
    fireEvent.click(screen.getByRole("button", { name: "recurring.register" }));

    const dialog = await screen.findByRole("dialog", { name: "Affitto" });
    const input = within(dialog).getByLabelText("transaction.amount");
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "recurring.register" }));

    await waitFor(() => expect(mocks.notification.error).toHaveBeenCalledOnce());
    expect(mocks.registerOccurrence).not.toHaveBeenCalled();
  });
});
