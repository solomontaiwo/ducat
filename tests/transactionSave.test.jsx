import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { UnifiedTransactionProvider } from "../src/context/UnifiedTransactionProvider.jsx";
import TransactionModal from "../src/components/Transaction/TransactionModal.jsx";
import TransactionForm from "../src/components/Transaction/TransactionForm.jsx";
import AppRouter from "../src/router/AppRouter.jsx";
import { RouterProvider } from "../src/router/RouterProvider.jsx";
import { getTopDialogAction, setNativeDialogControls } from "../src/components/ui/dialogStack.js";
import { parseReceipt } from "../src/platform/receiptScanner.js";
import { getCachedReceiptSources, loadReceiptSources } from "../src/platform/receiptSources.js";

const mocks = vi.hoisted(() => ({
  user: { uid: "owner", emailVerified: true },
  add: vi.fn(),
  notification: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  getReceiptSources: vi.fn(async () => ({ camera: true, photos: true })),
  scanReceipt: vi.fn(),
  t: (key) => key,
}));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => ({ currentUser: mocks.user, loading: false }) }));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => mocks.notification }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t, i18n: { language: "it" } }) }));
vi.mock("../src/platform/receiptScanner.js", async (importOriginal) => ({
  ...await importOriginal(),
  getReceiptSources: (...args) => mocks.getReceiptSources(...args),
  scanReceipt: mocks.scanReceipt,
}));
vi.mock("../src/services/transactionService.jsx", () => ({ TransactionService: {
  subscribeToRecent: (uid, limit, callback) => { callback([]); return () => {}; },
  add: mocks.add,
} }));
vi.mock("../src/components/Layout/AppLayout.jsx", () => ({ default: ({ children }) => children }));
vi.mock("../src/components/Profile/Profile.jsx", async () => {
  const { default: Modal } = await import("../src/components/Transaction/TransactionModal.jsx");
  return { default: () => <Modal show onClose={() => {}} /> };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  delete document.documentElement.dataset.iosPhone;
  delete navigator.connection;
});

it("keeps the optional description accessible during quick entry and falls back to the selected category", async () => {
  const onSubmit = vi.fn(async () => true);
  render(<TransactionForm quickEntry initialDraft={{ type: "expense", amount: "12,50" }} onSubmit={onSubmit} />);
  const description = screen.getByLabelText("transactionModal.description");
  expect(description.closest("details")).toBeNull();
  const choices = within(screen.getByRole("group", { name: "ios:transactionModal.recentCategories" }));
  const group = screen.getByRole("group", { name: "ios:transactionModal.recentCategories" });
  expect(group).toHaveClass("flex-wrap");
  const category = choices.getAllByRole("button")[1];
  expect(category).toHaveClass("break-normal");
  expect(category).not.toHaveClass("[overflow-wrap:anywhere]");
  fireEvent.click(category);
  fireEvent.submit(description.closest("form"));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
    amountMinor: 1250,
    description: category.textContent,
  })));
});

it("fills the merchant, date and total from receipt text while ignoring tax and ambiguous amounts", () => {
  const options = { currency: "EUR", today: "2026-12-01" };
  const rows = ["FORNO CENTRALE", "DOCUMENTO COMMERCIALE", "01/12/2026 09:18", "TOTALE IVA 1,50", "TOTALE COMPLESSIVO", "€ 1.018,70"];
  expect(parseReceipt([rows], options)).toEqual({ amount: "1018.7", date: "2026-12-01", description: "FORNO CENTRALE" });
  expect(parseReceipt([[...rows, "TOTALE PAGATO € 16,70"]], options).amount).toBeUndefined();
  expect(parseReceipt([rows], { ...options, currency: "USD" }).amount).toBeUndefined();
});

it("offers both receipt sources in the wide iPhone form and keeps the draft for review", async () => {
  vi.stubEnv("MODE", "mobile");
  document.documentElement.dataset.iosPhone = "true";
  mocks.scanReceipt.mockResolvedValueOnce({ amount: "18.7", date: "2026-11-30", description: "Forno Centrale" });
  const onSubmit = vi.fn(async () => true);
  render(<TransactionModal show onClose={() => {}} onSubmit={onSubmit} />);
  expect(screen.getByRole("group", { name: "ios:transactionModal.recentCategories" })).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "ios:transactionModal.receipt" }));
  const menu = screen.getByRole("group", { name: "ios:transactionModal.receipt" });
  expect(within(menu).getByRole("button", { name: "ios:transactionModal.scanReceipt" })).toBeVisible();
  fireEvent.click(within(menu).getByRole("button", { name: "ios:transactionModal.chooseReceiptPhoto" }));
  await waitFor(() => expect(screen.getByLabelText("transactionModal.description")).toHaveValue("Forno Centrale"));
  expect(screen.getByLabelText("transactionModal.amount")).toHaveValue("18.7");
  fireEvent.click(screen.getByText(/^ios:transactionModal.moreDetails/));
  fireEvent.click(screen.getByRole("radio", { name: "transactionModal.otherDate" }));
  expect(document.getElementById("transaction-date")).toHaveValue("2026-11-30");
  expect(mocks.scanReceipt).toHaveBeenLastCalledWith("photos", expect.objectContaining({ currency: expect.any(String) }));
  mocks.scanReceipt.mockResolvedValueOnce(null);
  fireEvent.click(screen.getByRole("button", { name: "ios:transactionModal.receipt" }));
  fireEvent.click(screen.getByRole("button", { name: "ios:transactionModal.scanReceipt" }));
  await waitFor(() => expect(mocks.scanReceipt).toHaveBeenLastCalledWith("camera", expect.any(Object)));
  expect(screen.getByLabelText("transactionModal.description")).toHaveValue("Forno Centrale");
  expect(onSubmit).not.toHaveBeenCalled();
});

it("caches preloaded receipt sources so opening the modal renders the receipt action synchronously", async () => {
  vi.stubEnv("MODE", "mobile");
  document.documentElement.dataset.iosPhone = "true";
  const sources = await loadReceiptSources();
  expect(sources).toEqual({ camera: true, photos: true });
  expect(getCachedReceiptSources()).toEqual({ camera: true, photos: true });
  const callsAfterWarmup = mocks.getReceiptSources.mock.calls.length;

  render(<TransactionModal show onClose={() => {}} onSubmit={vi.fn(async () => true)} />);
  expect(screen.getByRole("button", { name: "ios:transactionModal.receipt" })).toBeVisible();
  expect(mocks.getReceiptSources).toHaveBeenCalledTimes(callsAfterWarmup);
});

it("offers deletion in an editable transaction modal but not in a new transaction", () => {
  const onDelete = vi.fn();
  const onClose = vi.fn();
  const transaction = { id: "t1", type: "expense", amount: 12, description: "Coffee", category: "altro", date: new Date() };
  const view = render(<TransactionModal show onClose={onClose} transaction={transaction} onDelete={onDelete} />);
  fireEvent.click(screen.getByRole("button", { name: "transactions.actions.delete" }));
  expect(onDelete).toHaveBeenCalledTimes(1);

  view.rerender(<TransactionModal show onClose={onClose} onDelete={onDelete} />);
  expect(screen.queryByRole("button", { name: "transactions.actions.delete" })).not.toBeInTheDocument();
});

it("focuses the dialog itself when it opens, so no control shows a focus ring", async () => {
  render(<TransactionModal show onClose={() => {}} />);
  const dialog = await screen.findByRole("dialog");
  await waitFor(() => expect(document.activeElement).toBe(dialog));
  expect(screen.getByRole("radio", { name: "transactionModal.expense" })).not.toHaveFocus();
});

it("reveals the focused field when the form's scrollable area shrinks", () => {
  const observers = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() {}
  });
  let frame;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frame = callback; return 1; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  render(<TransactionModal show onClose={() => {}} />);
  const description = screen.getByLabelText("transactionModal.description");
  const fields = description.closest(".overflow-y-auto");
  const observer = observers.find((item) => item.target === fields);
  expect(observer).toBeDefined();
  vi.spyOn(fields, "getBoundingClientRect").mockReturnValue({ top: 100 });
  vi.spyOn(description, "getBoundingClientRect").mockReturnValue({ top: 290, bottom: 340 });
  Object.defineProperty(fields, "clientHeight", { value: 200, configurable: true });
  description.focus();
  observer.callback();
  act(() => frame());
  expect(fields.scrollTop).toBe(48);
});

it("waits for the native keyboard to hide before closing the transaction modal", () => {
  vi.stubEnv("MODE", "mobile");
  const onClose = vi.fn();
  render(<TransactionModal show onClose={onClose} />);
  const description = screen.getByLabelText("transactionModal.description");
  description.focus();
  fireEvent(window, new Event("keyboardWillShow"));
  fireEvent.click(screen.getByRole("button", { name: "common.close" }));
  expect(onClose).not.toHaveBeenCalled();
  expect(description).not.toHaveFocus();
  fireEvent(window, new Event("keyboardDidHide"));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("keeps the real form mounted and retains values and request ID after a failed save", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let rejectSave;
  mocks.add.mockReturnValueOnce(new Promise((resolve, reject) => { rejectSave = reject; })).mockResolvedValueOnce({});
  window.history.replaceState({}, "", "/profile");
  // Skip the idle-time preloading of every page: those imports would outlive
  // the test and the environment teardown.
  Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
  render(<RouterProvider><UnifiedTransactionProvider><AppRouter /></UnifiedTransactionProvider></RouterProvider>);
  const amount = await screen.findByLabelText("transactionModal.amount", {}, { timeout: 5000 });
  const description = screen.getByLabelText("transactionModal.description");
  fireEvent.change(amount, { target: { value: "12.50" } });
  fireEvent.change(description, { target: { value: "Pranzo" } });
  fireEvent.submit(amount.closest("form"));
  await waitFor(() => expect(mocks.add).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("transactionModal.amount")).toBe(amount);
  expect(description).toHaveValue("Pranzo");
  await act(async () => { rejectSave(new Error("offline")); });
  expect(screen.getByLabelText("transactionModal.amount")).toBe(amount);
  expect(amount).toHaveValue("12.50");
  expect(description).toHaveValue("Pranzo");
  fireEvent.submit(amount.closest("form"));
  await waitFor(() => expect(mocks.add).toHaveBeenCalledTimes(2));
  expect(mocks.notification.success).not.toHaveBeenCalled();
  expect(mocks.add.mock.calls[1][2].requestId).toBe(mocks.add.mock.calls[0][2].requestId);
});

it("moves the receipt scan to the native vertical bar when it hosts the dialog controls", async () => {
  vi.stubEnv("MODE", "mobile");
  document.documentElement.dataset.iosPhone = "true";
  mocks.scanReceipt.mockResolvedValueOnce({ amount: "18.7", date: "2026-11-30", description: "Forno Centrale" });
  setNativeDialogControls(true);
  try {
    render(<TransactionModal show onClose={() => {}} onSubmit={vi.fn(async () => true)} />);
    await waitFor(() => expect(getTopDialogAction()).toMatchObject({ camera: true, photos: true, busy: false, enabled: true }));
    expect(screen.queryByRole("button", { name: "ios:transactionModal.receipt" })).toBeNull();

    await act(() => getTopDialogAction().onSelect("camera"));
    expect(mocks.scanReceipt).toHaveBeenLastCalledWith("camera", expect.any(Object));
    expect(screen.getByLabelText("transactionModal.description")).toHaveValue("Forno Centrale");

    // Receipts are expenses only: the action goes away with the income type.
    fireEvent.click(screen.getByRole("radio", { name: "transactionModal.income" }));
    expect(getTopDialogAction()).toBeNull();

    // Unfolding to a layout without the vertical bar brings the form button back.
    fireEvent.click(screen.getByRole("radio", { name: "transactionModal.expense" }));
    act(() => setNativeDialogControls(false));
    expect(screen.getByRole("button", { name: "ios:transactionModal.receipt" })).toBeVisible();
    expect(getTopDialogAction()).toBeNull();
  } finally {
    setNativeDialogControls(false);
  }
});
