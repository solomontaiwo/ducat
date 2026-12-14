/* eslint-disable react/prop-types */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  signIn: vi.fn(),
  markPendingVerification: vi.fn(),
  currentUser: { uid: "u1", email: "ada@example.com", emailVerified: true },
  privacy: { biometricType: "faceID", locked: false },
  saved: {
    status: vi.fn(),
    save: vi.fn(),
    unlock: vi.fn(),
    remove: vi.fn(),
    saveToPasswords: vi.fn(),
  },
  biometric: { isAvailable: vi.fn(), authenticate: vi.fn() },
}));

vi.mock("@capacitor/core", () => ({
  registerPlugin: (name) => (name === "SavedLogin" ? mocks.saved : mocks.biometric),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key, values) => (values ? `${key}|${JSON.stringify(values)}` : key) }) }));
vi.mock("../src/router/RouterProvider", () => ({
  useNavigate: () => mocks.navigate,
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));
vi.mock("../src/services/authService.js", () => ({ signIn: mocks.signIn }));
vi.mock("../src/context/AuthProvider", () => ({
  useAuth: () => ({ currentUser: mocks.currentUser, markPendingVerification: mocks.markPendingVerification }),
}));
vi.mock("../src/context/PrivacyProvider.jsx", () => ({ usePrivacy: () => mocks.privacy }));

import Login from "../src/components/Auth/Login.jsx";
import QuickLoginOfferHost from "../src/components/Layout/QuickLoginOfferHost.jsx";
import {
  disableQuickLogin,
  enableQuickLogin,
  isQuickLoginDeclined,
  quickLoginStatus,
  resetSavedLoginForTests,
  saveToSystemPasswords,
  setQuickLoginDeclined,
  unlockQuickLogin,
} from "../src/platform/savedLogin.js";
import { blockQuickLoginAutoStart, getPendingQuickLogin, setPendingQuickLogin } from "../src/utils/quickLoginOffer.js";

const fill = (id, value) => fireEvent.change(document.getElementById(id), { target: { value } });
// Il controllo dell'accesso rapido parte all'apertura: si attende che sia finito.
const ready = async () => { await waitFor(() => expect(mocks.saved.status).toHaveBeenCalled()); await act(async () => {}); };
const submit = () => fireEvent.submit(document.querySelector("form"));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetSavedLoginForTests();
  setPendingQuickLogin(null);
  blockQuickLoginAutoStart(false);
  mocks.currentUser = { uid: "u1", email: "ada@example.com", emailVerified: true };
  mocks.privacy = { biometricType: "faceID", locked: false };
  mocks.saved.status.mockResolvedValue({ available: true, configured: false, email: null });
  mocks.saved.save.mockResolvedValue({});
  mocks.saved.remove.mockResolvedValue({});
  mocks.saved.saveToPasswords.mockResolvedValue({ saved: true });
  mocks.biometric.isAvailable.mockResolvedValue({ available: true, biometryType: "faceID" });
  mocks.signIn.mockResolvedValue({ uid: "u1", emailVerified: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("saved login bridge", () => {
  it("does nothing outside the iOS app", async () => {
    vi.stubEnv("MODE", "production");
    await expect(quickLoginStatus()).resolves.toEqual({ available: false, configured: false, email: null });
    await expect(enableQuickLogin("a@b.c", "pw")).resolves.toBe(false);
    await expect(unlockQuickLogin("x")).resolves.toEqual({ errorCode: "notAvailable" });
    await expect(saveToSystemPasswords("a@b.c", "pw")).resolves.toBe(false);
    await expect(disableQuickLogin()).resolves.toBeUndefined();
    expect(mocks.saved.status).not.toHaveBeenCalled();
  });

  it("talks to the native plugin on iOS and reports cancellations", async () => {
    vi.stubEnv("MODE", "mobile");
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    await expect(quickLoginStatus()).resolves.toEqual({ available: true, configured: true, email: "ada@example.com" });

    await expect(enableQuickLogin("ada@example.com", "secret")).resolves.toBe(true);
    expect(mocks.saved.save).toHaveBeenCalledWith({ email: "ada@example.com", password: "secret" });
    mocks.saved.save.mockRejectedValueOnce({ code: "notAvailable" });
    await expect(enableQuickLogin("ada@example.com", "secret")).resolves.toBe(false);

    mocks.saved.unlock.mockResolvedValueOnce({ email: "ada@example.com", password: "secret" });
    await expect(unlockQuickLogin("reason")).resolves.toEqual({ email: "ada@example.com", password: "secret" });
    mocks.saved.unlock.mockRejectedValueOnce({ code: "userCancel" });
    await expect(unlockQuickLogin("reason")).resolves.toEqual({ errorCode: "userCancel" });

    await saveToSystemPasswords("ada@example.com", "secret");
    expect(mocks.saved.saveToPasswords).toHaveBeenCalledWith({ domain: "ducatapp.com", email: "ada@example.com", password: "secret" });
  });

  it("remembers that the offer was declined", () => {
    expect(isQuickLoginDeclined()).toBe(false);
    setQuickLoginDeclined(true);
    expect(isQuickLoginDeclined()).toBe(true);
    setQuickLoginDeclined(false);
    expect(isQuickLoginDeclined()).toBe(false);
  });
});

describe("Login on iOS", () => {
  beforeEach(() => vi.stubEnv("MODE", "mobile"));

  it("asks for Face ID by itself and signs in with the saved login", async () => {
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    mocks.saved.unlock.mockResolvedValue({ email: "ada@example.com", password: "secret" });
    render(<Login />);
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledWith("ada@example.com", "secret"));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true }));
    expect(mocks.saved.unlock).toHaveBeenCalledTimes(1);
    expect(getPendingQuickLogin()).toBeNull();
  });

  it("does not start Face ID by itself right after a logout, but the button works", async () => {
    blockQuickLoginAutoStart();
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    mocks.saved.unlock.mockResolvedValue({ email: "ada@example.com", password: "secret" });
    render(<Login />);
    const button = await screen.findByText(/login\.quick\.button/);
    await act(async () => {});
    expect(mocks.saved.unlock).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledWith("ada@example.com", "secret"));
  });

  it("forgets a saved login whose password has changed", async () => {
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    mocks.saved.unlock.mockResolvedValue({ email: "ada@example.com", password: "old" });
    mocks.signIn.mockRejectedValue(Object.assign(new Error("bad"), { code: "auth/invalid-credential" }));
    render(<Login />);
    expect(await screen.findByText("login.quick.outdated")).toBeTruthy();
    expect(mocks.saved.remove).toHaveBeenCalled();
    expect(screen.queryByText(/login\.quick\.button/)).toBeNull();
  });

  it("keeps the button and asks only once when Face ID is cancelled", async () => {
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    mocks.saved.unlock.mockRejectedValue({ code: "userCancel" });
    render(<Login />);
    // The login page loads lazily: on a busy CI runner the prompt can take
    // longer than waitFor's default second to start.
    await waitFor(() => expect(mocks.saved.unlock).toHaveBeenCalledTimes(1), { timeout: 5000 });
    await act(async () => {});
    expect(mocks.signIn).not.toHaveBeenCalled();
    expect(screen.queryByText("login.quick.failed")).toBeNull();
    fireEvent.click(await screen.findByText(/login\.quick\.button/));
    await waitFor(() => expect(mocks.saved.unlock).toHaveBeenCalledTimes(2));
  });

  it("shows only the biometric button when quick login is on, with the password one tap away", async () => {
    blockQuickLoginAutoStart();
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    render(<Login />);
    await screen.findByText(/login\.quick\.button/);
    expect(document.querySelector(".auth-page")).toHaveAttribute("data-auth-mode", "quick");
    expect(document.getElementById("email")).toBeNull();
    expect(document.getElementById("password")).toBeNull();
    fireEvent.click(screen.getByText("login.quick.usePassword"));
    expect(document.querySelector(".auth-page")).toHaveAttribute("data-auth-mode", "form");
    expect(document.getElementById("email")).not.toBeNull();
    expect(document.getElementById("password")).not.toBeNull();
    expect(screen.getByText(/login\.quick\.button/)).toBeTruthy();
  });

  it("falls back to the password form when Face ID fails", async () => {
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    mocks.saved.unlock.mockRejectedValue({ code: "failed" });
    render(<Login />);
    expect(await screen.findByText("login.quick.failed")).toBeTruthy();
    expect(document.getElementById("email")).not.toBeNull();
    expect(document.getElementById("password")).not.toBeNull();
  });

  it("keeps the password form hidden when Face ID is only cancelled", async () => {
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    mocks.saved.unlock.mockRejectedValue({ code: "userCancel" });
    render(<Login />);
    // The login page loads lazily: on a busy CI runner the prompt can take
    // longer than waitFor's default second to start.
    await waitFor(() => expect(mocks.saved.unlock).toHaveBeenCalledTimes(1), { timeout: 5000 });
    await act(async () => {});
    expect(document.getElementById("email")).toBeNull();
    expect(screen.getByText("login.quick.usePassword")).toBeTruthy();
  });

  it("queues the offer after a password sign-in when quick login is off", async () => {
    render(<Login />);
    await ready();
    fill("email", " Ada@Example.com ");
    fill("password", "secret-pass");
    submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true }));
    expect(getPendingQuickLogin()).toEqual({ email: "ada@example.com", password: "secret-pass" });
  });

  it("does not ask again after the offer was declined", async () => {
    setQuickLoginDeclined(true);
    render(<Login />);
    await ready();
    fill("email", "ada@example.com");
    fill("password", "secret-pass");
    submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true }));
    expect(getPendingQuickLogin()).toBeNull();
  });

  it("refreshes the saved password silently when quick login is already on for the account", async () => {
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "ada@example.com" });
    mocks.saved.unlock.mockRejectedValue({ code: "userCancel" });
    render(<Login />);
    await screen.findByText(/login\.quick\.button/);
    await waitFor(() => expect(mocks.saved.unlock).toHaveBeenCalled());
    fireEvent.click(screen.getByText("login.quick.usePassword"));
    fill("email", "ada@example.com");
    fill("password", "new-secret");
    submit();
    await waitFor(() => expect(mocks.saved.save).toHaveBeenCalledWith({ email: "ada@example.com", password: "new-secret" }));
    expect(getPendingQuickLogin()).toBeNull();
  });

  it("does not offer or replace a saved login when its account cannot be read", async () => {
    blockQuickLoginAutoStart();
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: null });
    render(<Login />);
    await screen.findByText(/login\.quick\.button/);
    fireEvent.click(screen.getByText("login.quick.usePassword"));
    fill("email", "ada@example.com");
    fill("password", "secret-pass");
    submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true }));
    expect(getPendingQuickLogin()).toBeNull();
    expect(mocks.saved.save).not.toHaveBeenCalled();
  });

  it("offers quick login for a different account", async () => {
    blockQuickLoginAutoStart();
    mocks.saved.status.mockResolvedValue({ available: true, configured: true, email: "other@example.com" });
    render(<Login />);
    await screen.findByText(/login\.quick\.button/);
    fireEvent.click(screen.getByText("login.quick.usePassword"));
    fill("email", "ada@example.com");
    fill("password", "secret-pass");
    submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true }));
    expect(getPendingQuickLogin()).toEqual({ email: "ada@example.com", password: "secret-pass" });
    expect(mocks.saved.save).not.toHaveBeenCalled();
  });

  it("does not offer quick login when the device has no passcode", async () => {
    mocks.saved.status.mockResolvedValue({ available: false, configured: false, email: null });
    render(<Login />);
    await ready();
    fill("email", "ada@example.com");
    fill("password", "secret-pass");
    submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true }));
    expect(getPendingQuickLogin()).toBeNull();
  });

  it("shows no quick login controls on the web", async () => {
    vi.stubEnv("MODE", "production");
    render(<Login />);
    await act(async () => {});
    expect(screen.queryByText(/login\.quick\.button/)).toBeNull();
    expect(mocks.saved.status).not.toHaveBeenCalled();
  });
});

describe("QuickLoginOfferHost", () => {
  beforeEach(() => vi.stubEnv("MODE", "mobile"));

  it("saves the login and asks iOS to keep it in Passwords when accepted", async () => {
    setPendingQuickLogin({ email: "ada@example.com", password: "secret" });
    render(<QuickLoginOfferHost />);
    fireEvent.click(await screen.findByText(/login\.quick\.offer\.enable/));
    await waitFor(() => expect(getPendingQuickLogin()).toBeNull());
    expect(mocks.saved.save).toHaveBeenCalledWith({ email: "ada@example.com", password: "secret" });
    expect(mocks.saved.saveToPasswords).toHaveBeenCalledWith({ domain: "ducatapp.com", email: "ada@example.com", password: "secret" });
    expect(isQuickLoginDeclined()).toBe(false);
  });

  it("does not offer activation again after saving and signing in with the same account", async () => {
    let stored = null;
    mocks.saved.save.mockImplementation(async ({ email, password }) => { stored = { email, password }; });
    mocks.saved.status.mockImplementation(async () => ({ available: true, configured: Boolean(stored), email: stored?.email || null }));
    setPendingQuickLogin({ email: "ada@example.com", password: "secret" });
    const offer = render(<QuickLoginOfferHost />);
    fireEvent.click(screen.getByText(/login\.quick\.offer\.enable/));
    await waitFor(() => expect(getPendingQuickLogin()).toBeNull());
    offer.unmount();

    blockQuickLoginAutoStart();
    render(<Login />);
    await screen.findByText(/login\.quick\.button/);
    fireEvent.click(screen.getByText("login.quick.usePassword"));
    fill("email", "ada@example.com");
    fill("password", "secret");
    submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true }));
    expect(getPendingQuickLogin()).toBeNull();
  });

  it("reports a failed save and lets the user retry without removing an existing login", async () => {
    mocks.saved.save.mockRejectedValueOnce({ code: "keychainError" });
    setPendingQuickLogin({ email: "ada@example.com", password: "secret" });
    render(<QuickLoginOfferHost />);
    fireEvent.click(screen.getByText(/login\.quick\.offer\.enable/));
    expect(await screen.findByRole("alert")).toHaveTextContent("privacy.quickLogin.error");
    expect(getPendingQuickLogin()).toEqual({ email: "ada@example.com", password: "secret" });
    expect(mocks.saved.remove).not.toHaveBeenCalled();
    expect(mocks.saved.saveToPasswords).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/login\.quick\.offer\.enable/));
    await waitFor(() => expect(getPendingQuickLogin()).toBeNull());
    expect(mocks.saved.save).toHaveBeenCalledTimes(2);
  });

  it("remembers the refusal and drops the password when skipped", async () => {
    setPendingQuickLogin({ email: "ada@example.com", password: "secret" });
    render(<QuickLoginOfferHost />);
    fireEvent.click(await screen.findByText("login.quick.offer.skip"));
    expect(getPendingQuickLogin()).toBeNull();
    expect(isQuickLoginDeclined()).toBe(true);
    expect(mocks.saved.save).not.toHaveBeenCalled();
  });

  it("waits for a verified account and for the app lock", () => {
    setPendingQuickLogin({ email: "ada@example.com", password: "secret" });
    mocks.privacy = { biometricType: "faceID", locked: true };
    const { rerender } = render(<QuickLoginOfferHost />);
    expect(screen.queryByText("login.quick.offer.skip")).toBeNull();
    mocks.privacy = { biometricType: "faceID", locked: false };
    mocks.currentUser = { uid: null, email: "ada@example.com", emailVerified: false };
    rerender(<QuickLoginOfferHost />);
    expect(screen.queryByText("login.quick.offer.skip")).toBeNull();
  });
});
