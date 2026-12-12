/* eslint-disable react/prop-types */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import WalletImport from "../src/components/Layout/WalletImport.jsx";
import { walletInbox } from "../src/platform/wallet.js";

vi.mock("../src/platform/wallet.js", () => ({
  supportsWallet: () => mocks.wallet,
  walletInbox: vi.fn(),
  walletPlugin: () => ({ importWalletShortcut: mocks.importWalletShortcut, openShortcuts: mocks.openShortcuts, addListener: async () => ({ remove: () => {} }) }),
}));

const mocks = vi.hoisted(() => {
  const today = new Date();
  const tx = (id, type, category, amountMinor, monthsAgo, day = 27) => ({
    id, type, category, amountMinor, amount: amountMinor / 100, description: id,
    date: new Date(today.getFullYear(), today.getMonth() - monthsAgo, day, 12),
  });
  return {
    transactions: [
      tx("s1", "income", "stipendio", 200000, 1), tx("s2", "income", "stipendio", 200000, 2), tx("s3", "income", "stipendio", 200000, 3),
      tx("e1", "expense", "supermercato", 5000, 0, 1),
    ],
    preferences: {
      monthStartDay: 1, defaultType: "last", defaultCategory: null, quickAmounts: [5, 10, 20, 50, 100],
      hiddenCategories: [], categoryOrder: { expense: [], income: [] }, lastBackupAt: null, currency: "EUR",
    },
    addTransaction: vi.fn(),
    savePreferences: vi.fn(async () => true),
    notification: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    navigate: vi.fn(),
    saveProfileName: vi.fn(async (_user, name) => name),
    refreshProfileName: vi.fn(async () => "Ada"),
    toggleTheme: vi.fn(),
    changeLanguage: vi.fn(),
    openExternal: vi.fn(async () => {}),
    toggleHideAmounts: vi.fn(),
    enableBiometricLock: vi.fn(async () => true),
    disableBiometricLock: vi.fn(async () => true),
    mobile: false,
    wallet: false,
    importWalletShortcut: vi.fn(async () => ({ opened: true })),
    openShortcuts: vi.fn(async () => ({ opened: true })),
    quickLogin: { available: false, configured: false },
    quickLoginStatus: vi.fn(),
    disableQuickLogin: vi.fn(async () => {}),
    biometric: { biometricAvailable: false, biometricType: "none", biometricEnabled: false, systemAppLock: false },
    recoveryStatus: { passkeys: null, devices: null, recoveryUpdatedAt: null },
    recoveryStatusArgs: [],
    local: false,
    localProtected: false,
    clearLocalData: vi.fn(async () => true),
    startLocal: vi.fn(),
    exportLocalKey: vi.fn(async () => "a2V5"),
    localKeychain: { enabled: false, remember: vi.fn(async () => true), forget: vi.fn(async () => {}) },
    authenticateBiometric: vi.fn(async () => ({ authenticated: true })),
  };
});
vi.mock("../src/utils/recoveryTranslations.js", () => ({}));
vi.mock("../src/hooks/useVaultRecoveryStatus.js", () => ({
  useVaultRecoveryStatus: (...args) => { mocks.recoveryStatusArgs.push(args); return mocks.recoveryStatus; },
}));
vi.mock("../src/components/Profile/VaultRecoverySheets.jsx", () => ({
  default: ({ kind }) => <div role="dialog" aria-label="recovery sheet">{kind}</div>,
}));

vi.mock("react-i18next", () => {
  const value = {
    t: (key, options) => (options && Object.keys(options).length ? `${key}:${JSON.stringify(options)}` : key),
    i18n: { language: "it", changeLanguage: mocks.changeLanguage, hasResourceBundle: () => true, addResourceBundle: vi.fn() },
  };
  return { useTranslation: () => value };
});
vi.mock("../src/context/AuthProvider.jsx", () => {
  const account = { uid: "u1", email: "ada@example.com", emailVerified: true, metadata: { creationTime: "2025-03-01T10:00:00Z" } };
  return {
    useAuth: () => ({
      currentUser: mocks.local ? null : account,
      loading: false, logout: vi.fn(), profileName: mocks.local ? "" : "Ada", profileNameLoading: false, refreshProfileName: mocks.refreshProfileName,
    }),
  };
});
// Context values must keep their identity between renders, as they do in the app.
const stable = vi.hoisted(() => ({}));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => {
  const value = {
    ownerId: "u1", isLocal: false, loading: false, transactions: mocks.transactions, recentRevision: 1,
    addTransaction: mocks.addTransaction,
    fetchAllTransactions: async () => mocks.transactions,
    getTotalTransactionCount: async () => mocks.transactions.length,
    getTransactionTotals: async () => ({ count: mocks.transactions.length, incomeMinor: 0, expenseMinor: 0 }),
    getFirstTransactionDate: async () => mocks.transactions.map((item) => item.date).sort((a, b) => a - b)[0] ?? null,
  };
  value.startLocal = mocks.startLocal;
  const local = { ...value, ownerId: "local", isLocal: true, clearLocalData: mocks.clearLocalData, exportLocalKey: mocks.exportLocalKey };
  const localProtected = { ...local, localProtected: true };
  const pick = () => (mocks.local ? (mocks.localProtected ? localProtected : local) : value);
  return { useUnifiedTransactions: pick, useTransactionActions: pick };
});
vi.mock("../src/context/PlanningProvider.jsx", () => {
  stable.planning = {
    recurring: [{ id: "r1", type: "expense", amountMinor: 65000, frequency: "monthly", paused: false }],
    budgets: { supermercato: 10000 }, preferences: mocks.preferences, ready: true, savePreferences: mocks.savePreferences,
  };
  return { usePlanning: () => stable.planning };
});
vi.mock("../src/utils/ThemeProvider", () => ({ useTheme: () => ({ theme: "system", toggleTheme: mocks.toggleTheme }) }));
vi.mock("../src/utils/notificationUtils", () => ({ useNotification: () => mocks.notification }));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => mocks.notification }));
vi.mock("../src/router/RouterProvider", () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useNavigate: () => mocks.navigate,
  useOptionalLocation: () => null,
}));
vi.mock("../src/services/profileService.js", () => ({ saveProfileName: mocks.saveProfileName }));
vi.mock("../src/services/accountService.js", () => ({
  deleteCurrentAccount: vi.fn(), requestEmailChange: vi.fn(async () => {}), requestPasswordReset: vi.fn(async () => {}),
}));
vi.mock("../src/utils/openExternal.js", () => ({ openExternal: mocks.openExternal }));
vi.mock("../src/context/PrivacyProvider.jsx", () => ({
  usePrivacy: () => ({
    hideAmounts: false,
    toggleHideAmounts: mocks.toggleHideAmounts,
    ...mocks.biometric,
    enableBiometricLock: mocks.enableBiometricLock,
    disableBiometricLock: mocks.disableBiometricLock,
  }),
}));
vi.mock("../src/platform/index.js", async (importOriginal) => ({ ...(await importOriginal()), isMobile: () => mocks.mobile }));
vi.mock("../src/platform/localKeychain.js", () => ({
  isLocalBiometricEnabled: () => mocks.localKeychain.enabled,
  rememberLocalKey: (...args) => mocks.localKeychain.remember(...args),
  forgetLocalKey: (...args) => mocks.localKeychain.forget(...args),
}));
vi.mock("../src/platform/biometrics.js", () => ({ authenticateBiometric: (...args) => mocks.authenticateBiometric(...args) }));
vi.mock("../src/platform/savedLogin.js", () => ({
  quickLoginStatus: (...args) => mocks.quickLoginStatus(...args),
  disableQuickLogin: (...args) => mocks.disableQuickLogin(...args),
  enableQuickLogin: vi.fn(async () => true),
  saveToSystemPasswords: vi.fn(async () => true),
  setQuickLoginDeclined: vi.fn(),
}));

import ImportCsvSheet from "../src/components/Profile/ImportCsvSheet.jsx";
import Profile from "../src/components/Profile/Profile.jsx";
import { setCurrentVault } from "../src/services/vaultSession.js";
import { deleteCurrentAccount } from "../src/services/accountService.js";
import { BackupService } from "../src/services/backupService.js";
import { createMemoryBackend, setLocalBackend } from "../src/utils/localArchive.js";
import { getLocalStore, releaseLocalStore } from "../src/services/localStore.js";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.local = false;
  mocks.localProtected = false;
  mocks.localKeychain.enabled = false;
  mocks.authenticateBiometric.mockResolvedValue({ authenticated: true });
  mocks.clearLocalData.mockResolvedValue(true);
  mocks.savePreferences.mockResolvedValue(true);
  mocks.biometric = { biometricAvailable: false, biometricType: "none", biometricEnabled: false, systemAppLock: false };
  mocks.mobile = false;
  mocks.wallet = false;
  mocks.quickLogin = { available: false, configured: false };
  mocks.quickLoginStatus.mockImplementation(async () => mocks.quickLogin);
  mocks.enableBiometricLock.mockResolvedValue(true);
  mocks.disableBiometricLock.mockResolvedValue(true);
});
afterEach(async () => {
  cleanup();
  setCurrentVault(null);
  await releaseLocalStore();
  setLocalBackend(null);
});

describe("Profile", () => {
  it("shows the device data, the account offers and the local delete without an account", async () => {
    mocks.local = true;
    render(<Profile />);
    expect(screen.getByText("local.profileName")).toBeInTheDocument();
    expect(screen.getByText("local.profile.subtitle")).toBeInTheDocument();
    expect(screen.getByTestId("row-local-register").closest("a")).toHaveAttribute("href", "/register");
    expect(screen.getByTestId("row-local-login").closest("a")).toHaveAttribute("href", "/login");
    expect(screen.queryByText("navbar.logout")).toBeNull();

    fireEvent.click(screen.getByTestId("row-delete-local"));
    const sheet = await screen.findByRole("dialog", { name: "local.profile.deleteTitle" });
    expect(within(sheet).getByText("local.profile.deleteHelp")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByTestId("confirm-delete-local"));
    await waitFor(() => expect(mocks.clearLocalData).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.navigate).toHaveBeenLastCalledWith("/", { replace: true }));
  });

  it("opens the protected local data with Face ID once turned on", async () => {
    mocks.local = true;
    mocks.localProtected = true;
    mocks.biometric = { ...mocks.biometric, biometricAvailable: true, biometricType: "faceID" };
    render(<Profile />);
    const toggle = within(screen.getByTestId("row-local-biometric")).getByRole("switch");
    fireEvent.click(toggle);
    await waitFor(() => expect(mocks.localKeychain.remember).toHaveBeenCalledWith("a2V5"));
    expect(mocks.authenticateBiometric).toHaveBeenCalled();
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(toggle);
    await waitFor(() => expect(mocks.localKeychain.forget).toHaveBeenCalled());
  });

  it("offers Face ID for the local data only when a code protects it", () => {
    mocks.local = true;
    mocks.biometric = { ...mocks.biometric, biometricAvailable: true, biometricType: "faceID" };
    render(<Profile />);
    expect(screen.queryByTestId("row-local-biometric")).toBeNull();
  });

  it("keeps a copy on this device when the account is deleted, then continues without an account", async () => {
    const backend = createMemoryBackend();
    setLocalBackend(backend);
    vi.spyOn(BackupService, "read").mockResolvedValue({
      transactions: [{ id: "u1_abc", type: "expense", amountMinor: 500, currency: "EUR", description: "Coffee", category: "altro", dateKey: "2026-11-02" }],
      recurring: [], budgets: {}, preferences: {},
    });
    deleteCurrentAccount.mockResolvedValue();
    render(<Profile />);
    fireEvent.click(screen.getByText("profile.deleteAccountTitle"));
    const sheet = await screen.findByRole("dialog", { name: "profile.deleteAccountTitle" });
    fireEvent.change(within(sheet).getByLabelText("profile.currentPassword"), { target: { value: "secret-password" } });
    fireEvent.click(await within(sheet).findByTestId("delete-keep-copy"));
    fireEvent.click(within(sheet).getByRole("button", { name: "profile.deleteAccountButton" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true }));
    expect(deleteCurrentAccount).toHaveBeenCalledWith("secret-password");
    expect(mocks.startLocal).toHaveBeenCalledWith({ seed: false });
    expect(Object.keys(backend.peek().records.transactions)).toEqual(["local_abc"]);
  });

  it("undoes the copy when the account cannot be deleted", async () => {
    const backend = createMemoryBackend();
    setLocalBackend(backend);
    const store = await getLocalStore();
    await store.change(() => ({ changes: [{ kind: "budgets", id: "settings", value: { trasporti: 1000 } }] }));
    vi.spyOn(BackupService, "read").mockResolvedValue({
      transactions: [{ id: "u1_abc", type: "expense", amountMinor: 500, currency: "EUR", description: "Coffee", category: "altro", dateKey: "2026-11-02" }],
      recurring: [], budgets: { supermercato: 2000 }, preferences: {},
    });
    deleteCurrentAccount.mockRejectedValue(new Error("wrong password"));
    render(<Profile />);
    fireEvent.click(screen.getByText("profile.deleteAccountTitle"));
    const sheet = await screen.findByRole("dialog", { name: "profile.deleteAccountTitle" });
    fireEvent.change(within(sheet).getByLabelText("profile.currentPassword"), { target: { value: "bad" } });
    fireEvent.click(await within(sheet).findByTestId("delete-keep-copy"));
    fireEvent.click(within(sheet).getByRole("button", { name: "profile.deleteAccountButton" }));
    await waitFor(() => expect(mocks.notification.error).toHaveBeenCalledWith("profile.deleteError"));
    expect(mocks.startLocal).not.toHaveBeenCalled();
    expect(backend.peek().records.transactions).toEqual({});
    expect(backend.peek().records.budgets.settings).toEqual({ trasporti: 1000 });
  });

  it("deletes the account without touching the device when no copy is asked", async () => {
    setLocalBackend(createMemoryBackend());
    const read = vi.spyOn(BackupService, "read");
    deleteCurrentAccount.mockResolvedValue();
    render(<Profile />);
    fireEvent.click(screen.getByText("profile.deleteAccountTitle"));
    const sheet = await screen.findByRole("dialog", { name: "profile.deleteAccountTitle" });
    fireEvent.change(within(sheet).getByLabelText("profile.currentPassword"), { target: { value: "secret-password" } });
    await within(sheet).findByTestId("delete-keep-copy");
    fireEvent.click(within(sheet).getByRole("button", { name: "profile.deleteAccountButton" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/", { replace: true }));
    expect(read).not.toHaveBeenCalled();
    expect(mocks.startLocal).not.toHaveBeenCalled();
  });

  it("shows the summary and the planning previews", async () => {
    render(<Profile />);
    expect(screen.getByRole("heading", { level: 1, name: "profilePage.title" })).toBeInTheDocument();
    // 4 movements over 4 months (salaries from 1–3 months ago plus this month).
    await waitFor(() => expect(screen.getAllByText("4")).toHaveLength(2));
    expect(screen.getByText(/profilePage.recurringSummary/)).toHaveTextContent("650");
    await waitFor(() => expect(screen.getByText(/profilePage.budgetSummary/)).toHaveTextContent('"onTrack":1'));
    expect(screen.getByText(/profilePage.backup.never/)).toBeInTheDocument();
  });

  it("groups the encrypted archive in one row, shown only when the PIN archive is available", async () => {
    const { rerender } = render(<Profile />);
    expect(screen.queryByTestId("row-archive")).toBeNull();

    setCurrentVault({ uid: "u1", canPair: () => true, close: vi.fn() });
    rerender(<Profile />);
    expect(screen.queryByTestId("row-recovery-code")).toBeNull();
    expect(screen.getByTestId("row-archive")).toHaveTextContent("profilePage.archive.summary");
    fireEvent.click(screen.getByTestId("row-archive"));
    const sheet = await screen.findByRole("dialog", { name: "profilePage.archive.title" });
    expect(within(sheet).getByText("profilePage.archiveAccess.description")).toBeInTheDocument();
    expect(within(sheet).getByTestId("row-approve-device")).toBeInTheDocument();
  });

  it("shows the recovery options of an unlocked PIN archive and opens their sheets", async () => {
    render(<Profile />);
    expect(screen.queryByTestId("row-recovery-code")).toBeNull();
    expect(mocks.recoveryStatusArgs.at(-1)).toEqual(["u1", false]);
    cleanup();

    setCurrentVault({ uid: "u1", canPair: () => true, close: vi.fn() });
    mocks.recoveryStatus = { passkeys: 0, devices: 1, recoveryUpdatedAt: null };
    render(<Profile />);
    expect(mocks.recoveryStatusArgs.at(-1)).toEqual(["u1", true]);
    // The advice to add a passkey is not hidden behind the archive row.
    expect(screen.getByTestId("row-archive")).toHaveTextContent("recovery:profile.passkeysAdviceShort");
    fireEvent.click(screen.getByTestId("row-archive"));
    expect(await screen.findByTestId("row-recovery-code")).toHaveTextContent("recovery:profile.codeCreated");
    expect(screen.getByTestId("row-recovery-passkeys")).toHaveTextContent("recovery:profile.passkeysAdvice");
    expect(screen.getByTestId("row-recovery-devices")).toHaveTextContent('recovery:profile.devicesCount:{"count":1}');
    for (const [row, kind] of [["row-recovery-code", "code"], ["row-recovery-passkeys", "passkeys"], ["row-recovery-devices", "devices"]]) {
      if (!screen.queryByTestId(row)) fireEvent.click(screen.getByTestId("row-archive"));
      fireEvent.click(await screen.findByTestId(row));
      expect(await screen.findByRole("dialog", { name: "recovery sheet" })).toHaveTextContent(kind);
    }
    cleanup();

    mocks.recoveryStatus = { passkeys: 2, devices: 3, recoveryUpdatedAt: "2026-11-20T10:00:00Z" };
    render(<Profile />);
    expect(screen.getByTestId("row-archive")).toHaveTextContent("profilePage.archive.summary");
    fireEvent.click(screen.getByTestId("row-archive"));
    expect(await screen.findByTestId("row-recovery-code")).toHaveTextContent(/recovery:profile.codeUpdated.*20 novembre 2026/);
    expect(screen.getByTestId("row-recovery-passkeys")).toHaveTextContent('recovery:profile.passkeysCount:{"count":2}');
    mocks.recoveryStatus = { passkeys: null, devices: null, recoveryUpdatedAt: null };
  });

  it("switches theme and language inline", async () => {
    render(<Profile />);
    fireEvent.click(screen.getByRole("radio", { name: "profile.themeDark" }));
    expect(mocks.toggleTheme).toHaveBeenCalledWith("dark");
    fireEvent.click(screen.getByTestId("row-language"));
    fireEvent.click(await screen.findByRole("radio", { name: "English" }));
    await waitFor(() => expect(mocks.changeLanguage).toHaveBeenCalledWith("en"));
  });

  it("saves a payday month start, suggesting the usual salary day", async () => {
    render(<Profile />);
    fireEvent.click(screen.getByTestId("row-month-start"));
    const sheet = await screen.findByRole("dialog");
    const suggestion = await within(sheet).findByText(/profilePage.monthStart.suggestion/);
    fireEvent.click(suggestion);
    expect(within(sheet).getByTestId("month-start-day")).toHaveTextContent("27");
    fireEvent.click(within(sheet).getByRole("button", { name: "profilePage.monthStart.later" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith({ monthStartDay: 28 }));
  });

  it("shows the account currency and switches it after confirming that amounts are not converted", async () => {
    render(<Profile />);
    const row = screen.getByTestId("row-currency");
    expect(row).toHaveTextContent("profilePage.currency.title");
    expect(row).toHaveTextContent("Euro · EUR");
    expect(row).toHaveTextContent("€");
    fireEvent.click(row);
    const sheet = await screen.findByRole("dialog");
    // The current currency comes first and is checked.
    const options = within(sheet).getAllByRole("radio");
    expect(options[0]).toHaveAttribute("data-testid", "currency-EUR");
    expect(options[0]).toHaveAttribute("aria-checked", "true");

    fireEvent.change(within(sheet).getByRole("searchbox"), { target: { value: "dollaro statunitense" } });
    expect(within(sheet).getAllByRole("radio").map((option) => option.dataset.testid)).toEqual(["currency-USD"]);
    fireEvent.click(within(sheet).getByTestId("currency-USD"));

    expect(within(sheet).getByText(/profilePage.currency.confirmTitle/)).toHaveTextContent("Dollaro statunitense");
    const body = within(sheet).getByText(/profilePage.currency.confirmBody/);
    expect(body.textContent).toMatch(/"before":"1\.250,00\s€"/);
    expect(body.textContent).toMatch(/"after":"1\.250,00\s\$"/);
    expect(mocks.savePreferences).not.toHaveBeenCalled();

    fireEvent.click(within(sheet).getByTestId("currency-confirm"));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith({ currency: "USD" }));
    expect(mocks.notification.success).toHaveBeenCalledWith(expect.stringContaining("Dollaro statunitense"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("goes back to the list from the confirmation, and finds currencies by code", async () => {
    render(<Profile />);
    fireEvent.click(screen.getByTestId("row-currency"));
    const sheet = await screen.findByRole("dialog");
    fireEvent.change(within(sheet).getByRole("searchbox"), { target: { value: "jpy" } });
    fireEvent.click(within(sheet).getByTestId("currency-JPY"));
    expect(within(sheet).getByText(/profilePage.currency.confirmBody/).textContent).toMatch(/"after":"1\.250\s¥"/);
    fireEvent.click(within(sheet).getByRole("button", { name: "cancel" }));
    expect(within(sheet).getByRole("searchbox")).toBeInTheDocument();
    fireEvent.change(within(sheet).getByRole("searchbox"), { target: { value: "zzz" } });
    expect(within(sheet).getByText(/profilePage.currency.noResults/)).toBeInTheDocument();
    expect(mocks.savePreferences).not.toHaveBeenCalled();
  });

  it("closes without saving when the current currency is picked again", async () => {
    render(<Profile />);
    fireEvent.click(screen.getByTestId("row-currency"));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByTestId("currency-EUR"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.savePreferences).not.toHaveBeenCalled();
  });

  it("saves quick-add defaults", async () => {
    render(<Profile />);
    fireEvent.click(screen.getByRole("button", { name: /profilePage.quickAdd.title/ }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("radio", { name: "transactionModal.income" }));
    fireEvent.change(within(sheet).getByLabelText(/amountLabel.*"index":1/), { target: { value: "15" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith(expect.objectContaining({
      defaultType: "income", defaultCategory: "stipendio", quickAmounts: [15, 10, 20, 50, 100],
    })));
  });

  it("hides a category and keeps 'altro' visible", async () => {
    render(<Profile />);
    fireEvent.click(screen.getByRole("button", { name: /profilePage.categories.title/ }));
    const sheet = await screen.findByRole("dialog");
    const switches = within(sheet).getAllByRole("switch");
    expect(switches.at(-1)).toBeDisabled();
    fireEvent.click(switches[1]);
    fireEvent.click(within(sheet).getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith(expect.objectContaining({ hiddenCategories: ["alimentazione"] })));
  });

  it("offers the overdue backup first, and counts what a CSV export will contain", async () => {
    render(<Profile />);
    // Never backed up: the export row says so, and the sheet starts on the backup.
    expect(screen.getByTestId("row-export")).toHaveTextContent("profilePage.backup.title · profilePage.backup.never");
    fireEvent.click(screen.getByTestId("row-export"));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("radio", { name: /profilePage.backup.title/ })).toHaveAttribute("aria-checked", "true");
    expect(within(sheet).getByTestId("backup-status")).toHaveTextContent("profilePage.backup.never");
    expect(within(sheet).getByRole("button", { name: "profilePage.export.downloadBackup" })).toBeEnabled();
    expect(within(sheet).queryByLabelText("profilePage.export.period")).toBeNull();

    fireEvent.click(within(sheet).getByRole("radio", { name: /CSV/ }));
    fireEvent.change(within(sheet).getByLabelText("profilePage.export.period"), { target: { value: "all" } });
    await waitFor(() => expect(within(sheet).getByTestId("export-count")).toHaveTextContent('"count":4'));
  });

  it("imports a bank CSV or a backup from one Import row", async () => {
    render(<Profile />);
    expect(screen.queryByTestId("row-import-csv")).toBeNull();
    fireEvent.click(screen.getByTestId("row-import"));
    const sheet = await screen.findByRole("dialog", { name: "profilePage.import.title" });
    expect(within(sheet).getByTestId("row-restore")).toHaveTextContent("backupRestore.title");
    fireEvent.click(within(sheet).getByTestId("row-import-csv"));
    expect(await screen.findByLabelText("csvImport.file")).toBeInTheDocument();
  });

  it("renames the user from a sheet", async () => {
    render(<Profile />);
    fireEvent.click(screen.getByRole("button", { name: /Ada/ }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("profilePage.name.label"), { target: { value: "Ada Lovelace" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.saveProfileName).toHaveBeenCalledWith(
      expect.objectContaining({ uid: "u1", email: "ada@example.com" }),
      "Ada Lovelace"
    ));
    await waitFor(() => expect(mocks.refreshProfileName).toHaveBeenCalled());
    expect(mocks.notification.success).not.toHaveBeenCalled();
  });

  it("reports a failed rename", async () => {
    mocks.saveProfileName.mockRejectedValueOnce(Object.assign(new Error("denied"), { code: "permission-denied" }));
    render(<Profile />);
    fireEvent.click(screen.getByRole("button", { name: /Ada/ }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("profilePage.name.label"), { target: { value: "Ada Lovelace" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "save" }));
    await waitFor(() => expect(mocks.notification.error).toHaveBeenCalledWith("profile.usernamePermissionError"));
  });

  it("leaves hiding amounts to the overview's eye button and opens a feedback email", async () => {
    render(<Profile />);
    expect(screen.queryByRole("switch", { name: /privacy/ })).toBeNull();

    fireEvent.click(screen.getByTestId("row-feedback"));
    await waitFor(() => expect(mocks.openExternal).toHaveBeenCalledWith(expect.stringMatching(/^mailto:/)));
  });

  it("offers the in-app lock where iOS cannot lock apps itself", () => {
    mocks.biometric = { biometricAvailable: true, biometricType: "touchID", biometricEnabled: false, systemAppLock: false };
    render(<Profile />);
    expect(screen.getByRole("switch", { name: /privacy.faceId.title/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("row-face-id")).toHaveTextContent("privacy.biometric.summary");
    expect(screen.queryByTestId("row-system-app-lock")).toBeNull();
  });

  it("points to the iOS app lock instead of a second lock on iOS 18 and later", () => {
    mocks.biometric = { biometricAvailable: true, biometricType: "touchID", biometricEnabled: false, systemAppLock: true };
    render(<Profile />);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByTestId("row-system-app-lock")).toHaveTextContent(/privacy.biometric.systemHint.*Touch ID|privacy.biometric.systemHint.*touchId/);
  });

  it("keeps the switch for anyone who already turned the in-app lock on", () => {
    mocks.biometric = { biometricAvailable: true, biometricType: "faceID", biometricEnabled: true, systemAppLock: true };
    render(<Profile />);
    expect(screen.getByRole("switch", { name: /privacy.faceId.title/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByTestId("row-system-app-lock")).toBeNull();
  });

  it("turns on the saved sign-in and the app lock with one Face ID switch", async () => {
    mocks.mobile = true;
    mocks.quickLogin = { available: true, configured: false };
    mocks.biometric = { biometricAvailable: true, biometricType: "faceID", biometricEnabled: false, systemAppLock: false };
    render(<Profile />);
    const toggle = await screen.findByRole("switch", { name: /privacy.faceId.title/ });
    expect(screen.queryAllByRole("switch", { name: /^privacy\.(quickLogin|biometric)\.title/ })).toHaveLength(0);
    expect(screen.getByTestId("row-face-id")).toHaveTextContent("privacy.faceId.summary");
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    // The saved sign-in needs the password once; the lock is turned on after it.
    expect(await screen.findByRole("dialog", { name: /privacy.quickLogin.title/ })).toBeInTheDocument();
    expect(mocks.enableBiometricLock).not.toHaveBeenCalled();
  });

  it("turns both off from the same switch, keeping them if Face ID is cancelled", async () => {
    mocks.mobile = true;
    mocks.quickLogin = { available: true, configured: true };
    mocks.biometric = { biometricAvailable: true, biometricType: "faceID", biometricEnabled: true, systemAppLock: false };
    render(<Profile />);
    const toggle = await screen.findByRole("switch", { name: /privacy.faceId.title/ });
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));

    mocks.disableBiometricLock.mockResolvedValueOnce(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(mocks.disableBiometricLock).toHaveBeenCalledTimes(1));
    expect(mocks.disableQuickLogin).not.toHaveBeenCalled();

    await waitFor(() => expect(toggle).not.toBeDisabled());
    fireEvent.click(toggle);
    await waitFor(() => expect(mocks.disableQuickLogin).toHaveBeenCalledTimes(1));
    expect(mocks.disableBiometricLock).toHaveBeenCalledTimes(2);
    expect(mocks.notification.success).toHaveBeenCalledWith("privacy.quickLogin.disabled");
  });

  it("keeps a sign-in-only switch on iOS 18, where the system locks the app", async () => {
    mocks.mobile = true;
    mocks.quickLogin = { available: true, configured: false };
    mocks.biometric = { biometricAvailable: true, biometricType: "faceID", biometricEnabled: false, systemAppLock: true };
    render(<Profile />);
    await screen.findByRole("switch", { name: /privacy.faceId.title/ });
    expect(screen.getByTestId("row-face-id")).toHaveTextContent(/privacy.faceId.summarySystem/);
    expect(screen.queryByTestId("row-system-app-lock")).toBeNull();
  });
});

it("keeps partial CSV results and retries only failed records with their original IDs", async () => {
  mocks.addTransaction.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error("offline")).mockResolvedValue(true);
  render(<ImportCsvSheet onClose={vi.fn()} />);
  const file = new File([""], "movimenti.csv", { type: "text/csv" });
  file.text = async () => "Data;Descrizione;Importo\n2026-11-03;A;-1\n2026-11-04;B;-2\n2026-11-05;C;-3\ninvalid;D;-4";
  fireEvent.change(screen.getByLabelText("csvImport.file"), { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("button", { name: /csvImport.importAction:.*3/ }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent('"imported":1'));
  expect(screen.getByRole("status")).toHaveTextContent('"skipped":1,"failed":2');
  const initial = mocks.addTransaction.mock.calls.map(([item]) => item);
  fireEvent.click(screen.getByRole("button", { name: /csvImport.retryFailed/ }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent('"imported":3'));
  expect(mocks.addTransaction.mock.calls.slice(3).map(([item]) => item)).toEqual(initial.slice(1));
  expect(screen.queryByRole("button", { name: /csvImport.retryFailed/ })).toBeNull();
});

describe("Apple Pay import", () => {
  it("shows setup on activation and opens Shortcuts from the guide", async () => {
    mocks.wallet = true;
    mocks.mobile = true;
    walletInbox.mockResolvedValueOnce({ enabled: false }).mockResolvedValueOnce({ enabled: true });
    render(<Profile />);
    fireEvent.click(await screen.findByRole("switch", { name: "Apple Pay" }));
    const guide = await screen.findByRole("dialog", { name: "ios:wallet.guide" });
    expect(walletInbox).toHaveBeenCalledWith("u1", { enabled: true });
    fireEvent.click(within(guide).getByRole("button", { name: "ios:wallet.import" }));
    expect(mocks.importWalletShortcut).toHaveBeenCalledOnce();
    expect(within(guide).getByText("ios:wallet.amount")).not.toBeVisible();
    fireEvent.click(within(guide).getByText("ios:wallet.manual"));
    expect(within(guide).getByText("ios:wallet.amount")).toBeVisible();
    expect(within(guide).getByText("ios:wallet.hint")).toBeVisible();
    fireEvent.click(within(guide).getByRole("button", { name: "ios:wallet.open" }));
    expect(mocks.openShortcuts).toHaveBeenCalledOnce();
  });

  const payment = { id: "p1", description: "Esselunga", paymentMethod: "Apple Pay · Revolut", amountMinor: 1250, dateKey: "2026-12-10" };

  it("uses the original request id and acknowledges only a successful save", async () => {
    walletInbox.mockResolvedValue({ items: [payment] });
    mocks.addTransaction.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<WalletImport />);
    await waitFor(() => expect(mocks.addTransaction).toHaveBeenCalledTimes(1));
    expect(walletInbox).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("ducat:app-active"));
    await waitFor(() => expect(walletInbox).toHaveBeenCalledWith("u1", { ack: "p1" }));
    expect(mocks.addTransaction).toHaveBeenNthCalledWith(2, {
      clientRequestId: "p1", description: payment.description, paymentMethod: payment.paymentMethod, amountMinor: 1250,
      dateKey: payment.dateKey, currency: "EUR", category: "supermercato", type: "expense",
    }, { silent: true });
  });

  it("leaves queued euro payments untouched in a different currency", () => {
    const previous = mocks.preferences.currency;
    try {
      mocks.preferences.currency = "USD";
      render(<WalletImport />);
      expect(walletInbox).not.toHaveBeenCalled();
    } finally {
      mocks.preferences.currency = previous;
    }
  });
});
