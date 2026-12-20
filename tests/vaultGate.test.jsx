import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  currentUser: { uid: "00000000-0000-4000-8000-0000000000cc", emailVerified: true },
  logout: vi.fn(),
  notification: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() },
  status: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  loadVaultAccount: vi.fn(),
  readCachedVaultAccount: vi.fn(),
  openVault: vi.fn(),
  watchVaultAccount: vi.fn(() => () => {}),
  loadVaultPin: vi.fn(),
  resumeVaultDeviceSession: vi.fn(),
  saveVaultPin: vi.fn(),
  syncVaultDevice: vi.fn(),
  confirmArchiveGone: vi.fn(),
  forgetVaultOnDevice: vi.fn(),
  listVaultPasskeys: vi.fn(),
  passkeySupport: vi.fn(),
  evaluatePasskey: vi.fn(),
  resetVault: vi.fn(),
}));

// Like the real hook, the translation function keeps its identity between renders.
vi.mock("react-i18next", () => {
  const value = { t: (key) => key, i18n: { language: "it", getFixedT: () => (key) => key } };
  return { useTranslation: () => value };
});
vi.mock("../src/context/AuthProvider.jsx", () => ({
  useAuth: () => ({ currentUser: mocks.currentUser, logout: mocks.logout }),
}));
vi.mock("../src/utils/notificationUtils.jsx", () => ({
  useNotification: () => mocks.notification,
}));
vi.mock("../src/platform/authStorage.js", () => ({
  archiveKeychain: {
    status: mocks.status,
    get: mocks.get,
    set: mocks.set,
    remove: mocks.remove,
  },
}));
vi.mock("../src/services/vaultService.js", () => ({
  loadVaultAccount: mocks.loadVaultAccount,
  readCachedVaultAccount: mocks.readCachedVaultAccount,
  openVault: mocks.openVault,
  startVault: vi.fn(),
  watchVaultAccount: mocks.watchVaultAccount,
}));
vi.mock("../src/utils/vaultDeviceUnlock.js", () => ({
  clearVaultDeviceSession: vi.fn(() => Promise.resolve()),
  MAX_VAULT_PIN_ATTEMPTS: 5,
  isVaultPinLocked: () => false,
  loadVaultPin: mocks.loadVaultPin,
  rememberVaultDeviceSession: vi.fn(() => Promise.resolve()),
  resumeVaultDeviceSession: mocks.resumeVaultDeviceSession,
  saveVaultPin: mocks.saveVaultPin,
  verifyVaultPin: vi.fn(),
}));
vi.mock("../src/services/vaultRecoveryService.js", () => ({
  confirmArchiveGone: mocks.confirmArchiveGone,
  forgetVaultOnDevice: mocks.forgetVaultOnDevice,
  listVaultPasskeys: mocks.listVaultPasskeys,
  syncVaultDevice: mocks.syncVaultDevice,
  resetVault: mocks.resetVault,
}));
vi.mock("../src/utils/vaultPasskey.js", () => ({
  evaluatePasskey: mocks.evaluatePasskey,
  passkeyRpId: () => "localhost",
  passkeySupport: mocks.passkeySupport,
}));
vi.mock("../src/utils/recoveryTranslations.js", () => ({}));
vi.mock("../src/services/vaultQueue.js", () => ({
  hasLegacyVaultQueue: () => false,
  runVaultQueue: vi.fn(),
}));
vi.mock("../src/utils/offlineCache.js", () => ({
  clearOfflineForUser: vi.fn(),
}));

import VaultGate from "../src/components/Auth/VaultGate.jsx";
import { currentVault, setCurrentVault } from "../src/services/vaultSession.js";
import { wrapWithPasskey } from "../src/utils/vaultCrypto.js";

const KEY_B64 = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const ACCOUNT = { active: true, revision: 1, keys: { v: 2, recovery: "abc" } };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.evaluatePasskey.mockReset();
  setCurrentVault(null);
  mocks.loadVaultAccount.mockResolvedValue(ACCOUNT);
  mocks.readCachedVaultAccount.mockResolvedValue(null);
  mocks.loadVaultPin.mockResolvedValue(null);
  mocks.syncVaultDevice.mockResolvedValue("registered");
  mocks.confirmArchiveGone.mockResolvedValue(false);
  mocks.forgetVaultOnDevice.mockImplementation(async () => setCurrentVault(null));
  mocks.listVaultPasskeys.mockResolvedValue([]);
  mocks.passkeySupport.mockResolvedValue("available");
  mocks.saveVaultPin.mockResolvedValue({ recovery: "abc", attempts: 0 });
  mocks.openVault.mockResolvedValue({
    uid: mocks.currentUser.uid,
    initialize: vi.fn(() => Promise.resolve()),
    migrate: vi.fn(() => Promise.resolve()),
    close: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  setCurrentVault(null);
  localStorage.clear();
  vi.unstubAllEnvs();
});

describe("VaultGate for an account without an archive", () => {
  const key = `ducat-no-vault:${mocks.currentUser.uid}`;
  const deferred = () => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
  };
  beforeEach(() => {
    localStorage.clear();
    mocks.status.mockResolvedValue({ available: false, configured: false });
  });

  it("first launch: waits for the server, then remembers there is no archive", async () => {
    const answer = deferred();
    mocks.loadVaultAccount.mockReturnValue(answer.promise);
    render(<VaultGate><div>App content</div></VaultGate>);

    expect(await screen.findByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("App content")).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();

    await act(async () => { answer.resolve(null); });
    expect(await screen.findByText("App content")).toBeInTheDocument();
    expect(localStorage.getItem(key)).toBe("1");
  });

  it("next launch: opens the app at once, while the server is still being asked", async () => {
    localStorage.setItem(key, "1");
    const answer = deferred();
    mocks.loadVaultAccount.mockReturnValue(answer.promise);
    render(<VaultGate><div>App content</div></VaultGate>);

    expect(await screen.findByText("App content")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(mocks.loadVaultAccount).toHaveBeenCalled(); // the check still runs

    await act(async () => { answer.resolve(null); });
    expect(screen.getByText("App content")).toBeInTheDocument();
    expect(localStorage.getItem(key)).toBe("1");
  });

  it("an archive created on another device brings up the unlock screen and clears the hint", async () => {
    localStorage.setItem(key, "1");
    const answer = deferred();
    mocks.loadVaultAccount.mockReturnValue(answer.promise);
    mocks.loadVaultPin.mockResolvedValue({ recovery: "abc", attempts: 0 });
    mocks.resumeVaultDeviceSession.mockResolvedValue(null);
    render(<VaultGate><div>App content</div></VaultGate>);
    expect(await screen.findByText("App content")).toBeInTheDocument();

    await act(async () => { answer.resolve(ACCOUNT); });
    expect(await screen.findByLabelText("vault.pin")).toBeInTheDocument();
    expect(screen.queryByText("App content")).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("never applies to an account whose archive is known on this device", async () => {
    localStorage.setItem(key, "1");
    mocks.readCachedVaultAccount.mockResolvedValue(ACCOUNT);
    mocks.status.mockResolvedValue({ available: false, configured: false });
    mocks.loadVaultPin.mockResolvedValue({ recovery: "abc", attempts: 0 });
    mocks.resumeVaultDeviceSession.mockResolvedValue(null);
    render(<VaultGate><div>App content</div></VaultGate>);

    expect(await screen.findByLabelText("vault.pin")).toBeInTheDocument();
    expect(screen.queryByText("App content")).toBeNull();
  });

  it("does not remember anything when the server cannot be reached", async () => {
    mocks.loadVaultAccount.mockRejectedValue(Object.assign(new Error("Failed to fetch"), { code: "unknown" }));
    render(<VaultGate><div>App content</div></VaultGate>);
    expect(await screen.findByText("vault.unavailable")).toBeInTheDocument();
    expect(localStorage.getItem(key)).toBeNull();
  });
});

describe("VaultGate and the splash screen", () => {
  const announced = vi.fn();
  beforeEach(() => {
    delete window.__ducatReady;
    announced.mockClear();
    window.addEventListener("ducat:ready", announced);
    mocks.status.mockResolvedValue({ available: false, configured: false });
  });
  afterEach(() => {
    window.removeEventListener("ducat:ready", announced);
    delete window.__ducatReady;
  });

  it("leaves the announcement to the app when it hands over to it", async () => {
    mocks.loadVaultAccount.mockResolvedValue(null); // no archive: the app opens
    render(<VaultGate><div>App content</div></VaultGate>);
    expect(await screen.findByText("App content")).toBeInTheDocument();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(announced).not.toHaveBeenCalled();
  });

  it("announces when it shows a screen of its own", async () => {
    mocks.loadVaultPin.mockResolvedValue({ recovery: "abc", attempts: 0 });
    mocks.resumeVaultDeviceSession.mockResolvedValue(null);
    render(<VaultGate><div>App content</div></VaultGate>);
    expect(await screen.findByLabelText("vault.pin")).toBeInTheDocument();
    // The announcement runs in an effect after the screen is drawn: on a busy
    // machine it can land just after the field shows up.
    await waitFor(() => expect(announced).toHaveBeenCalled());
    expect(announced).toHaveBeenCalledTimes(1);
  });

  it("does not announce while it is still waiting silently", async () => {
    mocks.loadVaultAccount.mockReturnValue(new Promise(() => {}));
    render(<VaultGate><div>App content</div></VaultGate>);
    expect(await screen.findByRole("status")).toBeInTheDocument();
    expect(announced).not.toHaveBeenCalled();
  });
});

describe("VaultGate", () => {
  it("explains how to unlock a PIN archive after signing out", async () => {
    mocks.status.mockResolvedValue({ available: false, configured: false });
    mocks.loadVaultPin.mockResolvedValue({ recovery: "abc", attempts: 0 });
    mocks.resumeVaultDeviceSession.mockResolvedValue(null);

    render(<VaultGate><div>Unlocked content</div></VaultGate>);

    expect(await screen.findByText("vault.unlockHelp")).toBeInTheDocument();
    expect(screen.getByLabelText("vault.pin")).toBeInTheDocument();
  });

  it("opens automatically without prompting when a silent keychain entry is configured", async () => {
    mocks.status.mockResolvedValue({ available: true, configured: true, requiresPrompt: false });
    mocks.get.mockResolvedValue(KEY_B64);

    render(<VaultGate><div>Unlocked content</div></VaultGate>);

    expect(await screen.findByText("Unlocked content")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith(mocks.currentUser.uid, "vault.deviceReason");
    expect(screen.queryByRole("button", { name: "vault.unlockWithDevice" })).toBeNull();
  });

  it("opens immediately from the cached archive metadata without showing the archive card", async () => {
    const initialize = vi.fn(() => Promise.resolve());
    mocks.openVault.mockResolvedValueOnce({
      uid: mocks.currentUser.uid,
      initialize,
      migrate: vi.fn(() => Promise.resolve()),
      close: vi.fn(),
    });
    mocks.readCachedVaultAccount.mockResolvedValue(ACCOUNT);
    mocks.status.mockResolvedValue({ available: true, configured: true, requiresPrompt: false });
    mocks.get.mockResolvedValue(KEY_B64);

    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    expect(screen.queryByText("vault.title")).toBeNull();

    expect(await screen.findByText("Unlocked content")).toBeInTheDocument();
    expect(mocks.loadVaultAccount).not.toHaveBeenCalled();
    expect(initialize).toHaveBeenCalledWith(ACCOUNT, { fast: true, background: true });
  });

  it("waits for one confirmation when migrating a legacy prompt-protected keychain entry", async () => {
    mocks.status.mockResolvedValue({ available: true, configured: true, requiresPrompt: true });
    mocks.get.mockResolvedValue(KEY_B64);

    render(<VaultGate><div>Unlocked content</div></VaultGate>);

    const button = await screen.findByRole("button", { name: "vault.unlockWithDevice" });
    expect(mocks.get).not.toHaveBeenCalled();

    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText("Unlocked content")).toBeInTheDocument());
    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  const silentUnlock = () => {
    mocks.status.mockResolvedValue({ available: true, configured: true, requiresPrompt: false });
    mocks.get.mockResolvedValue(KEY_B64);
  };

  it("registers this device after unlocking", async () => {
    silentUnlock();
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    expect(await screen.findByText("Unlocked content")).toBeInTheDocument();
    await waitFor(() => expect(mocks.syncVaultDevice).toHaveBeenCalledWith(currentVault(), ACCOUNT.keys));
    expect(mocks.forgetVaultOnDevice).not.toHaveBeenCalled();
  });

  it("locks again and forgets the local unlock when another device removed this one", async () => {
    silentUnlock();
    mocks.syncVaultDevice.mockResolvedValue("revoked");
    // After forgetting, the keychain no longer has the key.
    mocks.forgetVaultOnDevice.mockImplementation(async () => {
      setCurrentVault(null);
      mocks.status.mockResolvedValue({ available: true, configured: false });
    });
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    expect(await screen.findByText("recovery:access.deviceRemoved", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByText("Unlocked content")).toBeNull();
    expect(mocks.forgetVaultOnDevice).toHaveBeenCalledWith(mocks.currentUser.uid);
    expect(await screen.findByLabelText("vault.recovery")).toBeInTheDocument();
  });

  it("locks again when the archive was replaced on another device", async () => {
    silentUnlock();
    mocks.loadVaultAccount
      .mockResolvedValueOnce(ACCOUNT)
      .mockResolvedValue({ ...ACCOUNT, keys: { v: 2, recovery: "replaced" } });
    mocks.forgetVaultOnDevice.mockImplementation(async () => {
      setCurrentVault(null);
      mocks.status.mockResolvedValue({ available: true, configured: false });
    });
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    expect(await screen.findByText("recovery:access.archiveReplaced", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(mocks.syncVaultDevice).not.toHaveBeenCalled();
  });

  it("keeps the archive open after a rotated recovery code, which keeps the binding", async () => {
    silentUnlock();
    mocks.loadVaultAccount
      .mockResolvedValueOnce(ACCOUNT)
      .mockResolvedValue({ ...ACCOUNT, keys: { v: 2, recovery: "rotated", id: "abc" } });
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    expect(await screen.findByText("Unlocked content")).toBeInTheDocument();
    await waitFor(() => expect(mocks.syncVaultDevice).toHaveBeenCalled());
    expect(mocks.forgetVaultOnDevice).not.toHaveBeenCalled();
  });

  it("does not forget anything when an empty read is not confirmed by the server", async () => {
    silentUnlock();
    mocks.loadVaultAccount.mockResolvedValueOnce(ACCOUNT).mockResolvedValue(null);
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    expect(await screen.findByText("Unlocked content")).toBeInTheDocument();
    await waitFor(() => expect(mocks.confirmArchiveGone).toHaveBeenCalledWith(mocks.currentUser.uid));
    expect(mocks.forgetVaultOnDevice).not.toHaveBeenCalled();
    expect(screen.getByText("Unlocked content")).toBeInTheDocument();
  });

  it("unlocks a new device with a recovery passkey and asks for a PIN", async () => {
    mocks.status.mockResolvedValue({ available: false, configured: false });
    const uid = mocks.currentUser.uid;
    const secret = new Uint8Array(32).fill(7);
    const output = new Uint8Array(32).fill(9);
    const entry = { id: "credential-id-0001", rp_id: "localhost", salt: "s", wrapped: await wrapWithPasskey(uid, "credential-id-0001", output, secret) };
    mocks.listVaultPasskeys.mockResolvedValue([entry, { ...entry, id: "elsewhere-0000001", rp_id: "ducatapp.com" }]);
    mocks.evaluatePasskey.mockImplementation(async () => ({ entry, output: output.slice() }));
    let opened;
    mocks.openVault.mockImplementationOnce(async (_uid, bytes) => {
      opened = [...bytes];
      return { uid, initialize: vi.fn(() => Promise.resolve()), migrate: vi.fn(() => Promise.resolve()), close: vi.fn() };
    });

    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    fireEvent.click(await screen.findByRole("button", { name: "recovery:access.usePasskey" }));
    expect(await screen.findByText("recovery:access.passkeyDescription")).toBeInTheDocument();
    expect(mocks.evaluatePasskey).toHaveBeenCalledWith([entry, expect.objectContaining({ rp_id: "ducatapp.com" })]);
    fireEvent.change(screen.getByLabelText("vault.newPin"), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("vault.confirmPin"), { target: { value: "123456" } });
    fireEvent.click(await screen.findByRole("button", { name: "vault.unlock" }));
    expect(await screen.findByText("Unlocked content")).toBeInTheDocument();
    expect(mocks.saveVaultPin).toHaveBeenCalledWith(uid, ACCOUNT.keys, "123456", expect.any(Uint8Array));
    expect(opened).toEqual([...secret]);
  });

  it("prioritizes the passkey and opens directly without saving a PIN in the web rollout", async () => {
    vi.stubEnv("VITE_ENABLE_SOCIAL_AUTH", "true");
    mocks.status.mockResolvedValue({ available: false, configured: false });
    const uid = mocks.currentUser.uid;
    const secret = new Uint8Array(32).fill(7);
    const output = new Uint8Array(32).fill(9);
    const id = "credential-id-0001";
    const entry = { id, rp_id: "localhost", salt: "s", wrapped: await wrapWithPasskey(uid, id, output, secret) };
    mocks.listVaultPasskeys.mockResolvedValue([entry]);
    mocks.evaluatePasskey.mockImplementation(async () => ({ entry, output: output.slice() }));

    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    const passkey = await screen.findByRole("button", { name: "recovery:access.usePasskey" });
    expect(screen.queryByLabelText("vault.recovery")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "socialAuth.otherUnlock" }));
    expect(screen.getByLabelText("vault.recovery")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "pairing.request" })).toBeInTheDocument();
    fireEvent.click(passkey);
    expect(await screen.findByText("Unlocked content")).toBeInTheDocument();
    expect(mocks.saveVaultPin).not.toHaveBeenCalled();
  });

  it("reports a cancelled or failed passkey without leaving the recovery screen", async () => {
    mocks.status.mockResolvedValue({ available: false, configured: false });
    mocks.listVaultPasskeys.mockResolvedValue([{ id: "credential-id-0001", rp_id: "localhost", salt: "s", wrapped: "w" }]);
    mocks.evaluatePasskey.mockRejectedValueOnce(Object.assign(new Error("cancelled"), { code: "cancelled" }));
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    fireEvent.click(await screen.findByRole("button", { name: "recovery:access.usePasskey" }));
    expect(await screen.findByText("recovery:access.passkeyCancelled")).toBeInTheDocument();
    mocks.evaluatePasskey.mockResolvedValueOnce({
      entry: { id: "credential-id-0001", wrapped: "A".repeat(80) }, output: new Uint8Array(32),
    });
    fireEvent.click(screen.getByRole("button", { name: "recovery:access.usePasskey" }));
    expect(await screen.findByText("recovery:access.passkeyFailed")).toBeInTheDocument();
    expect(screen.getByLabelText("vault.recovery")).toBeInTheDocument();
  });

  it.each(["native", "outdated"])("points the %s apps to the browser when a recovery passkey exists", async (support) => {
    mocks.status.mockResolvedValue({ available: true, configured: false });
    mocks.passkeySupport.mockResolvedValue(support);
    mocks.listVaultPasskeys.mockResolvedValue([{ id: "credential-id-0001", rp_id: "ducatapp.com", salt: "s", wrapped: "w" }]);
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    expect(await screen.findByText("recovery:access.passkeyWebHint")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "recovery:access.usePasskey" })).toBeNull();
  });

  it("hides the passkey option when none is registered for this site", async () => {
    mocks.status.mockResolvedValue({ available: false, configured: false });
    mocks.listVaultPasskeys.mockResolvedValue([{ id: "credential-id-0001", rp_id: "ducatapp.com", salt: "s", wrapped: "w" }]);
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    expect(await screen.findByLabelText("vault.recovery")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "recovery:access.usePasskey" })).toBeNull();
  });

  it("resets the archive only after the explicit confirmation, then starts over", async () => {
    mocks.status.mockResolvedValue({ available: false, configured: false });
    mocks.resetVault.mockResolvedValue(true);
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    fireEvent.click(await screen.findByRole("button", { name: "recovery:access.lostAccess" }));
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("recovery:reset.warningTitle");
    fireEvent.change(screen.getByLabelText("recovery:reset.password"), { target: { value: "login password" } });
    fireEvent.click(screen.getByRole("button", { name: "recovery:reset.submit" }));
    expect(await screen.findByText("recovery:reset.mustConfirm")).toBeInTheDocument();
    expect(mocks.resetVault).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText("recovery:reset.understand"));
    fireEvent.change(screen.getByLabelText("recovery:reset.typeLabel"), { target: { value: "recovery:reset.word" } });
    mocks.loadVaultAccount.mockResolvedValue(null);
    fireEvent.click(screen.getByRole("button", { name: "recovery:reset.submit" }));
    await waitFor(() => expect(mocks.resetVault).toHaveBeenCalledWith(mocks.currentUser.uid, "login password"));
    expect(mocks.notification.success).toHaveBeenCalledWith("recovery:access.resetDone");
    // Without new activations enabled in this build, the account goes on without an archive.
    expect(await screen.findByText("Unlocked content")).toBeInTheDocument();
  });

  it("keeps the archive and shows an error when the reset fails", async () => {
    mocks.status.mockResolvedValue({ available: false, configured: false });
    mocks.resetVault.mockRejectedValue(new Error("wrong password"));
    render(<VaultGate><div>Unlocked content</div></VaultGate>);
    fireEvent.click(await screen.findByRole("button", { name: "recovery:access.lostAccess" }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByLabelText("recovery:reset.understand"));
    fireEvent.change(screen.getByLabelText("recovery:reset.typeLabel"), { target: { value: "recovery:reset.word" } });
    fireEvent.change(screen.getByLabelText("recovery:reset.password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "recovery:reset.submit" }));
    expect(await screen.findByText("recovery:reset.error")).toBeInTheDocument();
    expect(screen.getByLabelText("vault.recovery")).toBeInTheDocument();
  });
});
