import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveFile: vi.fn(),
  native: { isAvailable: vi.fn(), create: vi.fn(), get: vi.fn(), forget: vi.fn(async () => {}) },
}));
vi.mock("../src/utils/saveFile.js", () => ({ saveFile: (...args) => mocks.saveFile(...args) }));
vi.mock("../src/platform/passkeys.js", () => ({ nativePasskeys: () => mocks.native }));

import {
  createRecoveryVault, createVaultKeys, newRecoveryCode, replaceRecoveryCode, unwrapVaultKey,
  unwrapWithPasskey, vaultBinding, wrapWithPasskey,
} from "../src/utils/vaultCrypto.js";
import {
  createPasskey, evaluatePasskey, forgetPasskey, fromBase64Url, passkeyRpId, passkeySupport, toBase64Url,
} from "../src/utils/vaultPasskey.js";
import { buildRecoveryKit, recoveryKitFilename } from "../src/utils/recoveryKit.js";
import { describeDevice } from "../src/services/vaultRecoveryService.js";

const UID = "00000000-0000-4000-8000-0000000000aa";

describe("recovery code replacement", () => {
  it("wraps the same key with the new code and keeps the original binding", async () => {
    const first = newRecoveryCode();
    const { secret, keys } = await createRecoveryVault(UID, first);
    expect(vaultBinding(keys)).toBe(keys.recovery);
    const second = newRecoveryCode();
    const replaced = await replaceRecoveryCode(UID, keys, second, secret);
    expect(replaced).toEqual({ v: 2, recovery: expect.stringMatching(/^[A-Za-z0-9+/]{80}$/), id: keys.recovery });
    expect(vaultBinding(replaced)).toBe(vaultBinding(keys));
    await expect(unwrapVaultKey(UID, replaced, second, true)).resolves.toEqual(secret);
    await expect(unwrapVaultKey(UID, replaced, first, true)).rejects.toBeDefined();
    const again = await replaceRecoveryCode(UID, replaced, newRecoveryCode(), secret);
    expect(again.id).toBe(keys.recovery);
  });

  it("is only available for recovery-code archives and needs a well-formed code", async () => {
    const legacy = await createVaultKeys(UID, "passphrase", newRecoveryCode());
    await expect(replaceRecoveryCode(UID, legacy, newRecoveryCode(), new Uint8Array(32))).rejects.toThrow("Unsupported");
    const { secret, keys } = await createRecoveryVault(UID, newRecoveryCode());
    await expect(replaceRecoveryCode(UID, keys, "not a code", secret)).rejects.toThrow("Invalid recovery code");
    expect(vaultBinding(null)).toBeNull();
  });
});

describe("passkey wrapping", () => {
  it("opens only with the same output, credential and account", async () => {
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const output = crypto.getRandomValues(new Uint8Array(32));
    const wrapped = await wrapWithPasskey(UID, "credential-a", output, secret);
    expect(wrapped).toMatch(/^[A-Za-z0-9+/]{80}$/);
    await expect(unwrapWithPasskey(UID, "credential-a", output, wrapped)).resolves.toEqual(secret);
    await expect(unwrapWithPasskey(UID, "credential-b", output, wrapped)).rejects.toBeDefined();
    await expect(unwrapWithPasskey("00000000-0000-4000-8000-0000000000bb", "credential-a", output, wrapped)).rejects.toBeDefined();
    await expect(unwrapWithPasskey(UID, "credential-a", new Uint8Array(32), wrapped)).rejects.toBeDefined();
    await expect(wrapWithPasskey(UID, "credential-a", new Uint8Array(16), secret)).rejects.toThrow("Invalid passkey output");
  });
});

describe("WebAuthn passkeys", () => {
  const original = { credentials: navigator.credentials, PublicKeyCredential: globalThis.PublicKeyCredential, secure: globalThis.isSecureContext };
  const rawId = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 250, 251]);
  const id = toBase64Url(rawId);
  const output = new Uint8Array(32).fill(5).buffer;
  let credentials;
  let signalUnknownCredential;

  beforeEach(() => {
    credentials = { create: vi.fn(), get: vi.fn() };
    signalUnknownCredential = vi.fn(async () => {});
    Object.defineProperty(navigator, "credentials", { value: credentials, configurable: true });
    globalThis.PublicKeyCredential = { signalUnknownCredential };
    globalThis.isSecureContext = true;
  });
  afterEach(() => {
    Object.defineProperty(navigator, "credentials", { value: original.credentials, configurable: true });
    globalThis.PublicKeyCredential = original.PublicKeyCredential;
    globalThis.isSecureContext = original.secure;
    vi.unstubAllEnvs();
  });

  it("shares the ducatapp.com relying party with its subdomains", () => {
    expect(passkeyRpId()).toBe("localhost");
    expect(passkeyRpId("ducatapp.com")).toBe("ducatapp.com");
    expect(passkeyRpId("www.ducatapp.com")).toBe("ducatapp.com");
    expect(passkeyRpId("dev.ducatapp.com")).toBe("ducatapp.com");
    expect(passkeyRpId("notducatapp.com")).toBe("notducatapp.com");
    expect(passkeyRpId("ducatapp.com.example")).toBe("ducatapp.com.example");
  });

  it("round-trips base64url credential IDs", () => {
    expect(id).not.toMatch(/[+/=]/);
    expect([...fromBase64Url(id)]).toEqual([...rawId]);
  });

  it("reports where passkeys can be used", async () => {
    await expect(passkeySupport()).resolves.toBe("available");
    globalThis.PublicKeyCredential.getClientCapabilities = async () => ({ "extension:prf": false });
    await expect(passkeySupport()).resolves.toBe("unsupported");
    globalThis.PublicKeyCredential.getClientCapabilities = async () => { throw new Error("no"); };
    await expect(passkeySupport()).resolves.toBe("available");
    globalThis.isSecureContext = false;
    await expect(passkeySupport()).resolves.toBe("unsupported");
    vi.stubEnv("MODE", "mobile");
    mocks.native.isAvailable.mockResolvedValueOnce({ available: true });
    await expect(passkeySupport()).resolves.toBe("available");
    mocks.native.isAvailable.mockResolvedValueOnce({ available: false });
    await expect(passkeySupport()).resolves.toBe("outdated");
    // An app binary without the plugin points to the browser.
    mocks.native.isAvailable.mockRejectedValueOnce(new Error("not implemented"));
    await expect(passkeySupport()).resolves.toBe("native");
    vi.stubEnv("MODE", "desktop");
    await expect(passkeySupport()).resolves.toBe("native");
  });

  it("creates a passkey that evaluates the PRF at creation, with a random user handle", async () => {
    credentials.create.mockResolvedValue({ rawId: rawId.buffer, getClientExtensionResults: () => ({ prf: { enabled: true, results: { first: output } } }) });
    const created = await createPasskey({ email: "ada@example.com" });
    expect(created).toMatchObject({ id, rpId: "localhost", salt: expect.stringMatching(/^[A-Za-z0-9+/]{43}=$/) });
    expect([...created.output]).toEqual(Array(32).fill(5));
    const { publicKey } = credentials.create.mock.calls[0][0];
    expect(publicKey.rp).toEqual({ name: "Ducat", id: "localhost" });
    expect(publicKey.user.name).toBe("ada@example.com");
    expect(publicKey.user.id).toHaveLength(16);
    expect(publicKey.authenticatorSelection.userVerification).toBe("required");
    expect([...publicKey.extensions.prf.eval.first]).toEqual([...fromBase64Url(created.salt.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""))]);
    expect(credentials.get).not.toHaveBeenCalled();
  });

  it("evaluates the PRF with a second ceremony when the authenticator only enables it", async () => {
    credentials.create.mockResolvedValue({ rawId: rawId.buffer, getClientExtensionResults: () => ({ prf: { enabled: true } }) });
    credentials.get.mockResolvedValue({ id, getClientExtensionResults: () => ({ prf: { results: { first: output } } }) });
    const created = await createPasskey({ email: "ada@example.com" });
    expect([...created.output]).toEqual(Array(32).fill(5));
    const { publicKey } = credentials.get.mock.calls[0][0];
    expect(Object.keys(publicKey.extensions.prf.evalByCredential)).toEqual([id]);
    expect([...publicKey.allowCredentials[0].id]).toEqual([...rawId]);
  });

  it("forgets a passkey without PRF support and reports cancellations", async () => {
    credentials.create.mockResolvedValue({ rawId: rawId.buffer, getClientExtensionResults: () => ({}) });
    await expect(createPasskey({ email: "ada@example.com" })).rejects.toMatchObject({ code: "unsupported" });
    expect(signalUnknownCredential).toHaveBeenCalledWith({ rpId: "localhost", credentialId: id });
    credentials.create.mockRejectedValue(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    await expect(createPasskey({ email: "ada@example.com" })).rejects.toMatchObject({ code: "cancelled" });
    credentials.create.mockRejectedValue(Object.assign(new Error("exists"), { name: "InvalidStateError" }));
    await expect(createPasskey({ email: "ada@example.com" })).rejects.toMatchObject({ code: "duplicate" });
    credentials.create.mockResolvedValue({ rawId: rawId.buffer, getClientExtensionResults: () => ({ prf: { enabled: true } }) });
    credentials.get.mockResolvedValue({ id, getClientExtensionResults: () => ({}) });
    await expect(createPasskey({ email: "ada@example.com" })).rejects.toMatchObject({ code: "unsupported" });
  });

  it("unlocks with the passkey of this site that the user picked", async () => {
    const second = toBase64Url(new Uint8Array(20).fill(42));
    const entries = [
      { id: toBase64Url(new Uint8Array(20).fill(7)), rp_id: "ducatapp.com", salt: btoa("x".repeat(32)) },
      { id, rp_id: "localhost", salt: btoa("y".repeat(32)) },
      { id: second, rp_id: "localhost", salt: btoa("z".repeat(32)) },
      { id: "not-base64url-xyz", rp_id: "localhost", salt: btoa("z".repeat(32)) },
    ];
    credentials.get.mockResolvedValue({ id: second, getClientExtensionResults: () => ({ prf: { results: { first: output } } }) });
    const { entry, output: result } = await evaluatePasskey(entries);
    expect(entry).toBe(entries[2]);
    expect(result).toHaveLength(32);
    const { publicKey } = credentials.get.mock.calls[0][0];
    expect(publicKey.rpId).toBe("localhost");
    expect(Object.keys(publicKey.extensions.prf.evalByCredential)).toEqual([id, second]);
    expect(publicKey.allowCredentials).toHaveLength(2);

    await expect(evaluatePasskey([entries[0]])).rejects.toMatchObject({ code: "none" });
    credentials.get.mockResolvedValue({ id: toBase64Url(new Uint8Array(20)), getClientExtensionResults: () => ({ prf: { results: { first: output } } }) });
    await expect(evaluatePasskey(entries)).rejects.toMatchObject({ code: "unknown" });
    credentials.get.mockResolvedValue({ id, getClientExtensionResults: () => ({}) });
    await expect(evaluatePasskey(entries)).rejects.toMatchObject({ code: "unsupported" });
    credentials.get.mockRejectedValue(Object.assign(new Error("timeout"), { name: "AbortError" }));
    await expect(evaluatePasskey(entries)).rejects.toMatchObject({ code: "cancelled" });
  });
});

describe("native iOS passkeys", () => {
  const rawId = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 250, 251, 252]);
  const nativeId = btoa(String.fromCharCode(...rawId));
  const id = toBase64Url(rawId);
  const first = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
  const original = navigator.credentials;
  let credentials;

  beforeEach(() => {
    vi.stubEnv("MODE", "mobile");
    for (const method of Object.values(mocks.native)) method.mockReset();
    mocks.native.forget.mockResolvedValue();
    credentials = { create: vi.fn(), get: vi.fn() };
    Object.defineProperty(navigator, "credentials", { value: credentials, configurable: true });
  });
  afterEach(() => {
    Object.defineProperty(navigator, "credentials", { value: original, configurable: true });
    vi.unstubAllEnvs();
  });

  it("creates a ducatapp.com passkey through AuthenticationServices", async () => {
    expect(nativeId).toMatch(/[+/]/);
    mocks.native.create.mockResolvedValue({ id: nativeId, prf: true, first });
    const created = await createPasskey({ email: "ada@example.com" });
    expect(created).toMatchObject({ id, rpId: "ducatapp.com", salt: expect.stringMatching(/^[A-Za-z0-9+/]{43}=$/) });
    expect([...created.output]).toEqual(Array(32).fill(9));
    const [request] = mocks.native.create.mock.calls[0];
    expect(request).toMatchObject({ rpId: "ducatapp.com", name: "ada@example.com", displayName: "Ducat · ada@example.com", salt: created.salt });
    expect(atob(request.userId)).toHaveLength(16);
    expect(atob(request.challenge)).toHaveLength(32);
    expect(credentials.create).not.toHaveBeenCalled();
    expect(mocks.native.get).not.toHaveBeenCalled();
  });

  it("evaluates the PRF with an assertion when the passkey only reports support", async () => {
    mocks.native.create.mockResolvedValue({ id: nativeId, prf: true });
    mocks.native.get.mockResolvedValue({ id: nativeId, first });
    const created = await createPasskey({ email: "ada@example.com" });
    expect([...created.output]).toEqual(Array(32).fill(9));
    expect(mocks.native.get).toHaveBeenCalledWith(expect.objectContaining({
      rpId: "ducatapp.com",
      credentials: [{ id: nativeId, salt: created.salt }],
    }));
  });

  it("forgets a passkey without PRF and maps the native errors", async () => {
    mocks.native.create.mockResolvedValue({ id: nativeId, prf: false });
    await expect(createPasskey({ email: "ada@example.com" })).rejects.toMatchObject({ code: "unsupported" });
    expect(mocks.native.forget).toHaveBeenCalledWith({ rpId: "ducatapp.com", id: nativeId });
    for (const code of ["cancelled", "duplicate", "unsupported"]) {
      mocks.native.create.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
      await expect(createPasskey({ email: "ada@example.com" })).rejects.toMatchObject({ code });
    }
    mocks.native.create.mockRejectedValueOnce(Object.assign(new Error("domain not associated"), { code: "failed" }));
    await expect(createPasskey({ email: "ada@example.com" })).rejects.toMatchObject({ code: "failed" });
    mocks.native.create.mockResolvedValueOnce({});
    await expect(createPasskey({ email: "ada@example.com" })).rejects.toMatchObject({ code: "failed" });
    forgetPasskey(id);
    expect(mocks.native.forget).toHaveBeenLastCalledWith({ rpId: "ducatapp.com", id: nativeId });
  });

  it("unlocks with the ducatapp.com passkey that the user picked", async () => {
    const other = toBase64Url(new Uint8Array(20).fill(42));
    const entries = [
      { id: toBase64Url(new Uint8Array(20).fill(7)), rp_id: "localhost", salt: btoa("x".repeat(32)) },
      { id, rp_id: "ducatapp.com", salt: btoa("y".repeat(32)) },
      { id: other, rp_id: "ducatapp.com", salt: btoa("z".repeat(32)) },
    ];
    mocks.native.get.mockResolvedValue({ id: nativeId, first });
    const { entry, output } = await evaluatePasskey(entries);
    expect(entry).toBe(entries[1]);
    expect([...output]).toEqual(Array(32).fill(9));
    const [request] = mocks.native.get.mock.calls[0];
    expect(request.rpId).toBe("ducatapp.com");
    expect(request.credentials).toEqual([
      { id: nativeId, salt: entries[1].salt },
      { id: btoa(String.fromCharCode(...new Uint8Array(20).fill(42))), salt: entries[2].salt },
    ]);
    expect(credentials.get).not.toHaveBeenCalled();

    await expect(evaluatePasskey([entries[0]])).rejects.toMatchObject({ code: "none" });
    mocks.native.get.mockResolvedValue({ id: btoa("unknown-credential"), first });
    await expect(evaluatePasskey(entries)).rejects.toMatchObject({ code: "unknown" });
    mocks.native.get.mockResolvedValue({ id: nativeId });
    await expect(evaluatePasskey(entries)).rejects.toMatchObject({ code: "unsupported" });
    mocks.native.get.mockRejectedValue(Object.assign(new Error("cancelled"), { code: "cancelled" }));
    await expect(evaluatePasskey(entries)).rejects.toMatchObject({ code: "cancelled" });
  });
});

describe("device description", () => {
  const agent = Object.getOwnPropertyDescriptor(window.navigator, "userAgent");
  afterEach(() => {
    if (agent) Object.defineProperty(window.navigator, "userAgent", agent);
    else delete window.navigator.userAgent;
    vi.unstubAllEnvs();
  });
  const as = (value) => Object.defineProperty(window.navigator, "userAgent", { value, configurable: true });

  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1", { os: "iphone", browser: "safari" }],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0", { os: "windows", browser: "edge" }],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Gecko/20100101 Firefox/133.0", { os: "mac", browser: "firefox" }],
    ["Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", { os: "android", browser: "chrome" }],
  ])("recognizes %s", (value, expected) => {
    as(value);
    expect(describeDevice()).toEqual({ v: 1, runtime: "web", ...expected });
  });

  it("names the app shells without a browser", () => {
    as("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15");
    vi.stubEnv("MODE", "mobile");
    expect(describeDevice()).toEqual({ v: 1, runtime: "mobile", os: "iphone", browser: null });
  });
});

describe("recovery kit", () => {
  beforeEach(() => mocks.saveFile.mockReset().mockResolvedValue(true));

  it("hands a PDF with the code to the platform file saver", async () => {
    const code = newRecoveryCode();
    const t = vi.fn((key, options) => `${key}${options?.app ? ` ${options.app}` : ""} — “quoted” …`);
    const date = new Date("2026-11-29T10:00:00Z");
    await expect(buildRecoveryKit({ t, code, email: "ada@example.com", date, locale: "it-IT" })).resolves.toBe(true);
    const [blob, filename, options] = mocks.saveFile.mock.calls[0];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("application/pdf");
    expect(filename).toBe(recoveryKitFilename(date));
    expect(filename).toBe("ducat-recovery-kit-2026-11-29.pdf");
    expect(options.title).toContain("kit.title");
    const pdf = await blob.text();
    for (const group of code.split("-").slice(0, 4)) expect(pdf).toContain(group);
    expect(pdf).toContain("ada@example.com");
    expect(t).toHaveBeenCalledWith("kit.how2", { app: "Ducat" });
  });

  it("reports a cancelled save", async () => {
    mocks.saveFile.mockResolvedValue(false);
    await expect(buildRecoveryKit({ t: (key) => key, code: newRecoveryCode(), email: "", locale: "en-GB" })).resolves.toBe(false);
  });
});
