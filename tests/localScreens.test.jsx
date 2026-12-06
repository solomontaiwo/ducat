import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actions: {},
  planning: { preferences: { lastBackupAt: null }, savePreferences: vi.fn() },
  dismissLock: vi.fn(),
  navigate: vi.fn(),
  notification: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  downloadJson: vi.fn(),
  fetchBackup: vi.fn(),
  keychain: { enabled: false, read: vi.fn(), forget: vi.fn() },
  t: (key, options) => (options && Object.keys(options).length ? `${key}:${JSON.stringify(options)}` : key),
}));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t, i18n: { language: "it" } }) }));
vi.mock("../src/context/UnifiedTransactionProvider", () => ({ useTransactionActions: () => mocks.actions }));
vi.mock("../src/context/PrivacyProvider.jsx", () => ({ usePrivacy: () => ({ dismissLock: mocks.dismissLock }) }));
vi.mock("../src/context/PlanningProvider.jsx", () => ({ usePlanning: () => mocks.planning }));
vi.mock("../src/router/RouterProvider", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => mocks.notification }));
vi.mock("../src/utils/accountExport.js", () => ({ downloadJson: mocks.downloadJson }));
vi.mock("../src/services/backupService.js", () => ({ BackupService: { fetch: mocks.fetchBackup } }));
vi.mock("../src/platform/localKeychain.js", () => ({
  isLocalBiometricEnabled: () => mocks.keychain.enabled,
  readLocalKey: (...args) => mocks.keychain.read(...args),
  forgetLocalKey: (...args) => mocks.keychain.forget(...args),
}));

import LocalUnlockScreen from "../src/components/Auth/LocalUnlockScreen.jsx";
import LocalModeNotices from "../src/components/Layout/LocalModeNotices.jsx";
import LocalPasscodeSheet from "../src/components/Profile/LocalPasscodeSheet.jsx";
import { BACKUP_SNOOZE_KEY } from "../src/utils/backupReminder.js";
import { FREE_ATTEMPTS, UNLOCK_FAILURES_KEY } from "../src/utils/localUnlockThrottle.js";

const wrongCode = () => Object.assign(new Error("wrong"), { code: "local-wrong-passcode" });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.planning = { preferences: { lastBackupAt: null }, savePreferences: vi.fn().mockResolvedValue(true) };
  mocks.keychain = { enabled: false, read: vi.fn(), forget: vi.fn().mockResolvedValue() };
  mocks.actions = {
    unlockLocal: vi.fn(),
    unlockLocalWithKey: vi.fn(),
    clearLocalData: vi.fn().mockResolvedValue(true),
    localError: false,
    retryLocal: vi.fn(),
    sampleCount: 0,
    removeSamples: vi.fn(),
    localItemCount: 0,
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

const enterCode = (value) => {
  fireEvent.change(screen.getByTestId("local-unlock-input"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "local.lock.unlock" }));
};

describe("unlock screen of the local data", () => {
  it("opens the data with the right code and skips the Face ID prompt", async () => {
    mocks.actions.unlockLocal.mockResolvedValue(true);
    render(<LocalUnlockScreen />);
    enterCode("orange-boat");
    await waitFor(() => expect(mocks.dismissLock).toHaveBeenCalled());
    expect(mocks.actions.unlockLocal).toHaveBeenCalledWith("orange-boat");
    expect(localStorage.getItem(UNLOCK_FAILURES_KEY)).toBeNull();
  });

  it("says when the code is wrong, and makes the person wait after too many", async () => {
    mocks.actions.unlockLocal.mockRejectedValue(wrongCode());
    render(<LocalUnlockScreen />);
    for (let attempt = 0; attempt < FREE_ATTEMPTS - 1; attempt += 1) {
      enterCode(`guess-${attempt}`);
      expect(await screen.findByRole("alert")).toHaveTextContent("local.lock.wrong");
    }
    expect(mocks.dismissLock).not.toHaveBeenCalled();
    enterCode("guess-last");
    expect(await screen.findByText(/local\.lock\.wait/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "local.lock.unlock" })).toBeDisabled();
    expect(mocks.actions.unlockLocal).toHaveBeenCalledTimes(FREE_ATTEMPTS);
  });

  it("without the code, deletes the data only after a second step", async () => {
    render(<LocalUnlockScreen />);
    fireEvent.click(screen.getByRole("button", { name: "local.lock.forgot" }));
    expect(screen.getByText("local.lock.forgotBody")).toBeInTheDocument();
    expect(mocks.actions.clearLocalData).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("local-unlock-delete"));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/", { replace: true }));
    expect(mocks.actions.clearLocalData).toHaveBeenCalled();
  });
});

describe("Face ID for the local data", () => {
  it("asks Face ID first and opens the data with the remembered key", async () => {
    mocks.keychain.enabled = true;
    mocks.keychain.read.mockResolvedValue({ key: "c2VjcmV0" });
    mocks.actions.unlockLocalWithKey.mockResolvedValue(true);
    render(<LocalUnlockScreen />);
    await waitFor(() => expect(mocks.dismissLock).toHaveBeenCalled());
    expect(mocks.actions.unlockLocalWithKey).toHaveBeenCalledWith("c2VjcmV0");
    expect(mocks.actions.unlockLocal).not.toHaveBeenCalled();
  });

  it("keeps the code as the alternative when Face ID is cancelled", async () => {
    mocks.keychain.enabled = true;
    mocks.keychain.read.mockResolvedValue({ errorCode: "userCancel" });
    mocks.actions.unlockLocal.mockResolvedValue(true);
    render(<LocalUnlockScreen />);
    await waitFor(() => expect(screen.getByTestId("local-unlock-biometric")).not.toBeDisabled());
    expect(mocks.keychain.forget).not.toHaveBeenCalled();
    enterCode("orange-boat");
    await waitFor(() => expect(mocks.dismissLock).toHaveBeenCalled());
  });

  it("forgets a key that no longer opens the data", async () => {
    mocks.keychain.enabled = true;
    mocks.keychain.read.mockResolvedValue({ key: "b2xk" });
    mocks.actions.unlockLocalWithKey.mockRejectedValue(Object.assign(new Error("old"), { code: "local-wrong-key" }));
    render(<LocalUnlockScreen />);
    expect(await screen.findByText("local.biometric.expired")).toBeInTheDocument();
    expect(mocks.keychain.forget).toHaveBeenCalled();
    expect(screen.queryByTestId("local-unlock-biometric")).toBeNull();
    expect(mocks.dismissLock).not.toHaveBeenCalled();
  });

  it("is not offered when it is off", () => {
    render(<LocalUnlockScreen />);
    expect(screen.queryByTestId("local-unlock-biometric")).toBeNull();
    expect(mocks.keychain.read).not.toHaveBeenCalled();
  });
});

describe("code of the local data", () => {
  it("refuses a new code made only of digits", async () => {
    mocks.actions.localProtected = false;
    mocks.actions.protectLocal = vi.fn();
    render(<LocalPasscodeSheet open onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("local.passcode.new"), { target: { value: "12345678" } });
    fireEvent.change(screen.getByLabelText("local.passcode.confirm"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByTestId("local-passcode-submit"));
    expect(await screen.findByRole("alert")).toHaveTextContent("local.passcode.onlyDigits");
    fireEvent.change(screen.getByLabelText("local.passcode.new"), { target: { value: "orange7" } });
    fireEvent.click(screen.getByTestId("local-passcode-submit"));
    expect(await screen.findByRole("alert")).toHaveTextContent("local.passcode.tooShort");
    expect(mocks.actions.protectLocal).not.toHaveBeenCalled();
  });
});

describe("backup reminder without an account", () => {
  it("asks again after a week, explaining why, when the browser may delete the data", () => {
    mocks.actions.localItemCount = 4;
    mocks.actions.localPersistent = false;
    mocks.planning.preferences = { lastBackupAt: Date.now() - 10 * 24 * 60 * 60 * 1000 };
    render(<LocalModeNotices />);
    expect(screen.getByText("local.backup.bodyVolatile")).toBeInTheDocument();
  });

  it("waits a month when the browser keeps the data", () => {
    mocks.actions.localItemCount = 4;
    mocks.actions.localPersistent = true;
    mocks.planning.preferences = { lastBackupAt: Date.now() - 10 * 24 * 60 * 60 * 1000 };
    render(<LocalModeNotices />);
    expect(screen.queryByTestId("local-backup-notice")).toBeNull();
  });

  it("stays hidden until there is something worth saving", () => {
    mocks.actions.localItemCount = 2;
    render(<LocalModeNotices />);
    expect(screen.queryByTestId("local-backup-notice")).toBeNull();
  });

  it("gives way to the examples notice", () => {
    mocks.actions.localItemCount = 12;
    mocks.actions.sampleCount = 3;
    render(<LocalModeNotices />);
    expect(screen.getByTestId("local-samples-notice")).toBeInTheDocument();
    expect(screen.queryByTestId("local-backup-notice")).toBeNull();
  });

  it("saves a backup file in one tap and remembers when", async () => {
    mocks.actions.localItemCount = 12;
    mocks.fetchBackup.mockResolvedValue({ format: "ducat-backup" });
    mocks.downloadJson.mockResolvedValue(true);
    render(<LocalModeNotices />);
    expect(screen.getByText("local.backup.title")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "local.backup.save" }));
    await waitFor(() => expect(mocks.notification.success).toHaveBeenCalledWith("local.backup.saved"));
    expect(mocks.fetchBackup).toHaveBeenCalledWith(expect.objectContaining({ uid: "local" }), "");
    expect(mocks.planning.savePreferences).toHaveBeenCalledWith({ lastBackupAt: expect.any(Number) });
  });

  it("does not count a cancelled save as a backup", async () => {
    mocks.actions.localItemCount = 12;
    mocks.fetchBackup.mockResolvedValue({});
    mocks.downloadJson.mockResolvedValue(false);
    render(<LocalModeNotices />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "local.backup.save" })); });
    expect(mocks.planning.savePreferences).not.toHaveBeenCalled();
  });

  it("asks again when the last backup is old, and can be postponed", () => {
    mocks.actions.localItemCount = 4;
    mocks.planning.preferences = { lastBackupAt: Date.now() - 45 * 24 * 60 * 60 * 1000 };
    render(<LocalModeNotices />);
    expect(screen.getByText("local.backup.staleTitle")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "local.backup.later" }));
    expect(screen.queryByTestId("local-backup-notice")).toBeNull();
    expect(Number(localStorage.getItem(BACKUP_SNOOZE_KEY))).toBeGreaterThan(Date.now());
  });
});
