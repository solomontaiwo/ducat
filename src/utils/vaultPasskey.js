/**
 * Passkeys as an optional recovery factor for the encrypted archive.
 *
 * The WebAuthn PRF extension gives a secret that only the passkey can
 * produce, after the user verifies on the authenticator. Ducat derives a
 * wrapping key from it; the server keeps only the salt and the wrapped
 * archive key and never verifies an assertion, so there is no challenge to
 * protect. A passkey synced by iCloud Keychain, Google Password Manager or a
 * password manager survives the loss of every device.
 *
 * WebAuthn needs an https origin, so the web app uses it directly. The iOS
 * shell loads the app from a custom scheme: it goes through
 * AuthenticationServices instead (src/platform/passkeys.js), for the same
 * ducatapp.com relying party, so a passkey added on one works on the other.
 * The desktop shells cannot use passkeys yet.
 */
import { APP_NAME } from "./brand.js";
import { decodeBytes, encodeBytes, newPasskeySalt } from "./vaultCrypto.js";
import { isMobile, isWeb } from "../platform/index.js";
import { nativePasskeys } from "../platform/passkeys.js";

const TIMEOUT = 120_000;
const random = (length) => crypto.getRandomValues(new Uint8Array(length));

/** The relying party shared by the web app (and its subdomains) and the iOS app. */
export const PASSKEY_DOMAIN = "ducatapp.com";

export const toBase64Url = (bytes) => encodeBytes(new Uint8Array(bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
export const fromBase64Url = (value) => {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  return decodeBytes(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
};

export class PasskeyError extends Error {
  constructor(code, cause) {
    super(code);
    this.code = code;
    this.cause = cause;
  }
}

const cancelled = (error) => error?.name === "NotAllowedError" || error?.name === "AbortError";
const failure = (error) => {
  if (error instanceof PasskeyError) return error;
  return new PasskeyError(cancelled(error) ? "cancelled" : error?.name === "InvalidStateError" ? "duplicate" : "failed", error);
};
const NATIVE_ERRORS = ["cancelled", "duplicate", "unsupported"];
const nativeFailure = (error) => new PasskeyError(NATIVE_ERRORS.includes(error?.code) ? error.code : "failed", error);

/**
 * ducatapp.com and its subdomains (www, dev) share the registrable domain as
 * relying party, which is also the one the iOS app is associated with.
 */
export const passkeyRpId = (host = globalThis.location?.hostname || "") => {
  if (isMobile()) return PASSKEY_DOMAIN;
  return host === PASSKEY_DOMAIN || host.endsWith(`.${PASSKEY_DOMAIN}`) ? PASSKEY_DOMAIN : host;
};

/**
 * "available", "unsupported" (this browser), "outdated" (iOS before 18, which
 * has no PRF) or "native" (shells that cannot use passkeys: the browser has to).
 */
export const passkeySupport = async () => {
  if (isMobile()) {
    try {
      return (await nativePasskeys().isAvailable())?.available ? "available" : "outdated";
    } catch {
      return "native";
    }
  }
  if (!isWeb()) return "native";
  const Credential = globalThis.PublicKeyCredential;
  if (!globalThis.isSecureContext || !Credential || !navigator.credentials?.create || !navigator.credentials?.get) {
    return "unsupported";
  }
  try {
    const capabilities = await Credential.getClientCapabilities?.();
    if (capabilities && capabilities["extension:prf"] === false) return "unsupported";
  } catch {
    // Older browsers without capability reports may still support PRF.
  }
  return "available";
};

/** Asks the password manager to drop a passkey Ducat no longer uses. */
export const forgetPasskey = (credentialId) => {
  try {
    if (isMobile()) {
      nativePasskeys().forget({ rpId: passkeyRpId(), id: encodeBytes(fromBase64Url(credentialId)) })?.catch?.(() => {});
      return;
    }
    globalThis.PublicKeyCredential?.signalUnknownCredential?.({ rpId: passkeyRpId(), credentialId })?.catch?.(() => {});
  } catch {
    // Only a hint for the password manager.
  }
};

/** One assertion: the base64url ID of the passkey used and its PRF output, if any. */
const assertWeb = async (usable) => {
  let assertion;
  try {
    assertion = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        rpId: passkeyRpId(),
        allowCredentials: usable.map((entry) => ({ type: "public-key", id: fromBase64Url(entry.id) })),
        userVerification: "required",
        timeout: TIMEOUT,
        extensions: { prf: { evalByCredential: Object.fromEntries(usable.map((entry) => [entry.id, { first: decodeBytes(entry.salt) }])) } },
      },
    });
  } catch (error) {
    throw failure(error);
  }
  const output = assertion?.getClientExtensionResults?.()?.prf?.results?.first;
  return {
    id: assertion?.id || (assertion?.rawId && toBase64Url(assertion.rawId)),
    output: output ? new Uint8Array(output) : null,
  };
};

const assertNative = async (usable) => {
  let result;
  try {
    result = await nativePasskeys().get({
      rpId: passkeyRpId(),
      challenge: encodeBytes(random(32)),
      credentials: usable.map((entry) => ({ id: encodeBytes(fromBase64Url(entry.id)), salt: entry.salt })),
    });
  } catch (error) {
    throw nativeFailure(error);
  }
  return {
    id: result?.id ? toBase64Url(decodeBytes(result.id)) : null,
    output: result?.first ? decodeBytes(result.first) : null,
  };
};

/**
 * Evaluates the PRF of one of the given passkeys (rows from vault_passkeys).
 * Returns the matching row and the 32-byte output.
 */
export const evaluatePasskey = async (entries) => {
  const decodable = (entry) => {
    try { return fromBase64Url(entry.id).length > 0; } catch { return false; }
  };
  const usable = entries.filter((entry) => entry.rp_id === passkeyRpId() && decodable(entry));
  if (!usable.length) throw new PasskeyError("none");
  const { id, output } = await (isMobile() ? assertNative(usable) : assertWeb(usable));
  const entry = usable.find((candidate) => candidate.id === id);
  if (!entry) throw new PasskeyError("unknown");
  if (!output) throw new PasskeyError("unsupported");
  return { entry, output };
};

/** One registration: the base64url ID, whether PRF is enabled and its output, if given. */
const registerWeb = async ({ userId, name, displayName, salt }) => {
  let credential;
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        rp: { name: APP_NAME, id: passkeyRpId() },
        user: { id: userId, name, displayName },
        challenge: random(32),
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
        attestation: "none",
        timeout: TIMEOUT,
        extensions: { prf: { eval: { first: salt } } },
      },
    });
  } catch (error) {
    throw failure(error);
  }
  if (!credential) throw new PasskeyError("failed");
  const extension = credential.getClientExtensionResults?.()?.prf;
  const output = extension?.results?.first;
  return { id: toBase64Url(credential.rawId), enabled: extension?.enabled === true, output: output ? new Uint8Array(output) : null };
};

const registerNative = async ({ userId, name, displayName, salt }) => {
  let result;
  try {
    result = await nativePasskeys().create({
      rpId: passkeyRpId(),
      challenge: encodeBytes(random(32)),
      userId: encodeBytes(userId),
      name,
      displayName,
      salt: encodeBytes(salt),
    });
  } catch (error) {
    throw nativeFailure(error);
  }
  if (!result?.id) throw new PasskeyError("failed");
  return {
    id: toBase64Url(decodeBytes(result.id)),
    enabled: result.prf === true,
    output: result.first ? decodeBytes(result.first) : null,
  };
};

/**
 * Creates a passkey and returns its ID, salt and PRF output. A passkey whose
 * authenticator has no PRF support is useless for recovery: Ducat asks the
 * password manager to forget it and reports "unsupported".
 */
export const createPasskey = async ({ email }) => {
  const salt = newPasskeySalt();
  const { id, enabled, output: created } = await (isMobile() ? registerNative : registerWeb)({
    // A random handle per passkey: a second passkey on the same
    // authenticator must not overwrite the first one.
    userId: random(16),
    name: email,
    displayName: `${APP_NAME} · ${email}`,
    salt,
  });
  let output = created;
  if (!output) {
    if (!enabled) {
      forgetPasskey(id);
      throw new PasskeyError("unsupported");
    }
    // Some authenticators enable PRF at creation but evaluate it only on use.
    const entry = { id, rp_id: passkeyRpId(), salt: encodeBytes(salt) };
    try {
      output = (await evaluatePasskey([entry])).output;
    } catch (error) {
      if (error.code === "unsupported") forgetPasskey(id);
      throw error;
    }
  }
  return { id, rpId: passkeyRpId(), salt: encodeBytes(salt), output: new Uint8Array(output) };
};
