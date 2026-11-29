import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  notification: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  replaceVaultRecoveryCode: vi.fn(),
  listVaultDevices: vi.fn(),
  removeVaultDevice: vi.fn(),
  listVaultPasskeyDetails: vi.fn(),
  addVaultPasskey: vi.fn(),
  removeVaultPasskey: vi.fn(),
  createPasskey: vi.fn(),
  forgetPasskey: vi.fn(),
  passkeySupport: vi.fn(),
  buildRecoveryKit: vi.fn(),
}));

vi.mock("react-i18next", () => {
  const value = {
    t: (key, options) => (options && Object.keys(options).length ? `${key}:${JSON.stringify(options)}` : key),
    i18n: { language: "it" },
  };
  return { useTranslation: () => value };
});
vi.mock("../src/utils/recoveryTranslations.js", () => ({}));
vi.mock("../src/context/AuthProvider.jsx", () => ({ useAuth: () => ({ currentUser: { uid: "u1", email: "ada@example.com" } }) }));
vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => mocks.notification }));
vi.mock("../src/utils/recoveryKit.js", () => ({ buildRecoveryKit: mocks.buildRecoveryKit }));
vi.mock("../src/utils/vaultPasskey.js", () => ({
  createPasskey: mocks.createPasskey,
  forgetPasskey: mocks.forgetPasskey,
  passkeyRpId: () => "localhost",
  passkeySupport: mocks.passkeySupport,
}));
vi.mock("../src/services/vaultRecoveryService.js", () => ({
  replaceVaultRecoveryCode: mocks.replaceVaultRecoveryCode,
  listVaultDevices: mocks.listVaultDevices,
  removeVaultDevice: mocks.removeVaultDevice,
  listVaultPasskeyDetails: mocks.listVaultPasskeyDetails,
  addVaultPasskey: mocks.addVaultPasskey,
  removeVaultPasskey: mocks.removeVaultPasskey,
  watchVaultRecovery: (reload) => { reload(); return () => {}; },
}));

import VaultRecoverySheet from "../src/components/Profile/VaultRecoverySheets.jsx";
import { setCurrentVault } from "../src/services/vaultSession.js";

const vault = { uid: "u1", canPair: () => true, close: vi.fn() };
const onClose = vi.fn();
const show = (kind) => render(<VaultRecoverySheet kind={kind} uid="u1" onClose={onClose} />);

beforeEach(() => {
  vi.clearAllMocks();
  setCurrentVault(vault);
  mocks.passkeySupport.mockResolvedValue("available");
  mocks.listVaultPasskeyDetails.mockResolvedValue([]);
  mocks.listVaultDevices.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  setCurrentVault(null);
});

describe("recovery code sheet", () => {
  it("replaces the code only after it was saved, and offers the kit and a copy", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    mocks.replaceVaultRecoveryCode.mockResolvedValue();
    show("code");
    fireEvent.click(screen.getByRole("button", { name: "recovery:code.generate" }));
    const code = screen.getByTestId("new-recovery-code").textContent;
    expect(code).toMatch(/^([0-9a-f]{8}-){7}[0-9a-f]{8}$/);

    fireEvent.click(screen.getByRole("button", { name: "recovery:code.confirm" }));
    expect(await screen.findByText("recovery:code.mustSave")).toBeInTheDocument();
    expect(mocks.replaceVaultRecoveryCode).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "recovery:code.downloadKit" }));
    await waitFor(() => expect(mocks.buildRecoveryKit).toHaveBeenCalledWith(expect.objectContaining({ code, email: "ada@example.com", locale: "it-IT" })));
    fireEvent.click(screen.getByRole("button", { name: "recovery:code.copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(code));

    fireEvent.click(screen.getByLabelText("recovery:code.saved"));
    fireEvent.click(screen.getByRole("button", { name: "recovery:code.confirm" }));
    await waitFor(() => expect(mocks.replaceVaultRecoveryCode).toHaveBeenCalledWith(vault, code));
    expect(mocks.notification.success).toHaveBeenCalledWith("recovery:code.replaced");
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps the current code when the replacement fails", async () => {
    mocks.replaceVaultRecoveryCode.mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    show("code");
    fireEvent.click(screen.getByRole("button", { name: "recovery:code.generate" }));
    fireEvent.click(screen.getByLabelText("recovery:code.saved"));
    fireEvent.click(screen.getByRole("button", { name: "recovery:code.confirm" }));
    expect(await screen.findByText("recovery:code.failed")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("new-recovery-code")).toBeInTheDocument();
  });

  it("cannot generate a code while the archive is locked", () => {
    setCurrentVault(null);
    show("code");
    expect(screen.getByRole("button", { name: "recovery:code.generate" })).toBeDisabled();
  });
});

describe("passkeys sheet", () => {
  it("adds a passkey and lists the registered ones", async () => {
    const passkey = { id: "credential", rpId: "localhost", salt: "salt", output: new Uint8Array(32) };
    mocks.createPasskey.mockResolvedValue(passkey);
    mocks.addVaultPasskey.mockResolvedValue(true);
    mocks.listVaultPasskeyDetails.mockResolvedValue([
      { id: "a", rpId: "localhost", createdAt: "2026-11-29T10:00:00Z", info: { os: "mac", runtime: "web", browser: "safari" } },
      { id: "b", rpId: "dev.ducatapp.com", createdAt: "2026-11-28T10:00:00Z", info: null },
    ]);
    show("passkeys");
    const items = await screen.findAllByTestId("vault-passkey");
    expect(items[0]).toHaveTextContent("recovery:devices.names.mac");
    expect(items[0]).toHaveTextContent("recovery:devices.clients.safari");
    expect(items[1]).toHaveTextContent("recovery:devices.unknown");
    expect(items[1]).toHaveTextContent("recovery:passkeys.otherSite");

    fireEvent.click(await screen.findByRole("button", { name: "recovery:passkeys.add" }));
    await waitFor(() => expect(mocks.addVaultPasskey).toHaveBeenCalledWith(vault, passkey));
    expect(mocks.createPasskey).toHaveBeenCalledWith({ email: "ada@example.com" });
    expect(mocks.notification.success).toHaveBeenCalledWith("recovery:passkeys.added");
  });

  it("explains cancelled, unsupported and rejected passkeys", async () => {
    show("passkeys");
    const add = await screen.findByRole("button", { name: "recovery:passkeys.add" });
    mocks.createPasskey.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "cancelled" }));
    fireEvent.click(add);
    expect(await screen.findByText("recovery:passkeys.errors.cancelled")).toBeInTheDocument();
    mocks.createPasskey.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "unsupported" }));
    fireEvent.click(add);
    expect(await screen.findByText("recovery:passkeys.errors.unsupported")).toBeInTheDocument();
    mocks.createPasskey.mockResolvedValueOnce({ id: "credential", output: new Uint8Array(32) });
    mocks.addVaultPasskey.mockResolvedValueOnce(false);
    fireEvent.click(add);
    expect(await screen.findByText("recovery:passkeys.errors.rejected")).toBeInTheDocument();
    expect(mocks.forgetPasskey).toHaveBeenCalledWith("credential");
  });

  it("removes a passkey after a confirmation", async () => {
    mocks.removeVaultPasskey.mockResolvedValue(true);
    mocks.listVaultPasskeyDetails.mockResolvedValue([{ id: "a", rpId: "localhost", createdAt: "2026-11-29T10:00:00Z", info: null }]);
    show("passkeys");
    const item = await screen.findByTestId("vault-passkey");
    fireEvent.click(within(item).getByRole("button", { name: "recovery:passkeys.remove" }));
    expect(within(item).getByText("recovery:passkeys.removeConfirm")).toBeInTheDocument();
    fireEvent.click(within(item).getByRole("button", { name: "recovery:passkeys.cancel" }));
    expect(mocks.removeVaultPasskey).not.toHaveBeenCalled();
    fireEvent.click(within(item).getByRole("button", { name: "recovery:passkeys.remove" }));
    fireEvent.click(within(item).getByRole("button", { name: "recovery:passkeys.confirmRemove" }));
    await waitFor(() => expect(mocks.removeVaultPasskey).toHaveBeenCalledWith(vault, "a"));
    expect(mocks.forgetPasskey).toHaveBeenCalledWith("a");
  });

  it("points the app shells to the browser and warns on unsupported browsers", async () => {
    mocks.passkeySupport.mockResolvedValue("native");
    show("passkeys");
    expect(await screen.findByText(/recovery:passkeys.webOnly/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "recovery:passkeys.add" })).toBeNull();
    cleanup();
    mocks.passkeySupport.mockResolvedValue("unsupported");
    show("passkeys");
    expect(await screen.findByText("recovery:passkeys.unsupported")).toBeInTheDocument();
    cleanup();
    mocks.passkeySupport.mockResolvedValue("outdated");
    show("passkeys");
    expect(await screen.findByText(/recovery:passkeys.outdated/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "recovery:passkeys.add" })).toBeNull();
  });
});

describe("devices sheet", () => {
  it("lists the devices, marks this one and removes another after confirmation", async () => {
    mocks.removeVaultDevice.mockResolvedValue(true);
    mocks.listVaultDevices.mockResolvedValue([
      { id: "one", current: true, lastSeenAt: "2026-11-29T10:00:00Z", info: { os: "iphone", runtime: "mobile" } },
      { id: "two", current: false, lastSeenAt: "2026-11-20T10:00:00Z", info: { os: "windows", runtime: "web", browser: "edge" } },
      { id: "three", current: false, lastSeenAt: "2026-11-20T10:00:00Z", info: { os: "toaster", runtime: "web" } },
    ]);
    show("devices");
    const [current, other, unknown] = await screen.findAllByTestId("vault-device");
    expect(current).toHaveTextContent("recovery:devices.thisDevice");
    expect(current).toHaveTextContent("recovery:devices.clients.mobile");
    expect(within(current).queryByRole("button", { name: "recovery:devices.remove" })).toBeNull();
    expect(unknown).toHaveTextContent("recovery:devices.unknown");
    fireEvent.click(within(other).getByRole("button", { name: "recovery:devices.remove" }));
    expect(other).toHaveTextContent("recovery:devices.removeConfirm");
    fireEvent.click(within(other).getByRole("button", { name: "recovery:devices.confirmRemove" }));
    await waitFor(() => expect(mocks.removeVaultDevice).toHaveBeenCalledWith(vault, "two"));
    expect(mocks.notification.success).toHaveBeenCalledWith("recovery:devices.removed");
  });

  it("reports a list that cannot be loaded", async () => {
    mocks.listVaultDevices.mockRejectedValue(new Error("offline"));
    show("devices");
    expect(await screen.findByText("recovery:devices.failed")).toBeInTheDocument();
  });
});
