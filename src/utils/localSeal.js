/**
 * Optional protection of the local mode's data with a code chosen by the
 * person. The snapshot on the device is then stored sealed:
 *
 *   { format: "ducat-local-sealed", version, revision, salt, wrapped, payload }
 *
 * - `payload` is the snapshot (format, version, records) encrypted with a
 *   random 256-bit data key (AES-GCM, bound to the revision).
 * - `wrapped` is that data key encrypted with a key derived from the code
 *   (PBKDF2-SHA-256, 600 000 iterations, random salt).
 * - `revision` stays readable, so other tabs notice a write without the code.
 *
 * Changing the code only wraps the same data key again, so other tabs that
 * hold it keep working. Nobody can open the data without the code: there is no
 * recovery, by design.
 *
 * A backup file of protected data is sealed the same way, with the same data
 * key and its wrapping, so it opens on any device with the code that
 * protected the data when it was saved:
 *
 *   { format: "ducat-local-encrypted-backup", version, salt, wrapped, payload }
 */

export const SEALED_FORMAT = "ducat-local-sealed";
export const SEALED_BACKUP_FORMAT = "ducat-local-encrypted-backup";
const SEALED_VERSION = 1;
const ITERATIONS = 600_000;
/**
 * Whoever copies the data off the device can try codes without any limit, so
 * new codes are at least eight characters and never only digits. Codes set
 * before this rule still open the data.
 */
export const MIN_PASSCODE_LENGTH = 8;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const random = (length) => crypto.getRandomValues(new Uint8Array(length));

const encodeBytes = (bytes) => {
  if (bytes.length <= 8192) return btoa(String.fromCharCode.apply(null, bytes));
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(offset, offset + 8192)));
  }
  return btoa(chunks.join(""));
};
const decodeBytes = (value) => {
  const binary = atob(value);
  const length = binary.length;
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
};
const scope = (...parts) => encoder.encode(JSON.stringify(["ducat-local", SEALED_VERSION, ...parts]));

const encrypt = async (key, bytes, context) => {
  const iv = random(12);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: context }, key, bytes));
  const payload = new Uint8Array(iv.length + encrypted.length);
  payload.set(iv);
  payload.set(encrypted, iv.length);
  return encodeBytes(payload);
};

const decrypt = async (key, value, context) => {
  const payload = decodeBytes(value);
  if (payload.length < 28) throw new Error("Invalid encrypted payload");
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: payload.subarray(0, 12), additionalData: context }, key, payload.subarray(12),
  ));
};

const deriveWrapKey = async (passcode, salt) => {
  const material = await crypto.subtle.importKey("raw", encoder.encode(passcode), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, material,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
};

// Extractable only so that a new code can wrap the same key again.
const importDataKey = (bytes) => crypto.subtle.importKey("raw", bytes, "AES-GCM", true, ["encrypt", "decrypt"]);

const codedError = (code, message) => Object.assign(new Error(message), { code });
/** The data is protected and no code was given. */
export const lockedError = () => codedError("local-locked", "The local data is protected by a code");
/** The code does not open the data. */
export const wrongPasscodeError = () => codedError("local-wrong-passcode", "Wrong code for the local data");
/** The key remembered on the device no longer opens the data. */
export const wrongKeyError = () => codedError("local-wrong-key", "The remembered key does not open the local data");

export const isLockedError = (error) => error?.code === "local-locked";
export const isWrongPasscodeError = (error) => error?.code === "local-wrong-passcode";

/** Why a new code is refused (`too-short`, `only-digits`), or null when it is fine. */
export const passcodeProblem = (passcode) => {
  if (typeof passcode !== "string" || passcode.length < MIN_PASSCODE_LENGTH) return "too-short";
  if (/^\d+$/.test(passcode)) return "only-digits";
  return null;
};

export const isValidPasscode = (passcode) => passcodeProblem(passcode) === null;

export const isSealed = (value) => Boolean(value)
  && value.format === SEALED_FORMAT
  && value.version === SEALED_VERSION
  && Number.isSafeInteger(value.revision)
  && typeof value.salt === "string"
  && typeof value.wrapped === "string"
  && typeof value.payload === "string";

const wrap = async (passcode, dataKey) => {
  const salt = random(16);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", dataKey));
  try {
    const wrapped = await encrypt(await deriveWrapKey(passcode, salt), raw, scope("wrap"));
    return { salt: encodeBytes(salt), wrapped };
  } finally {
    raw.fill(0);
  }
};

/** A new seal: a fresh data key, wrapped by `passcode`. */
export const createSeal = async (passcode) => {
  if (!isValidPasscode(passcode)) throw new Error("The code is too weak");
  const raw = random(32);
  try {
    const key = await importDataKey(raw);
    return { key, header: await wrap(passcode, key) };
  } finally {
    raw.fill(0);
  }
};

/** The same data key, wrapped by a new code. */
export const rewrapSeal = async (seal, passcode) => {
  if (!isValidPasscode(passcode)) throw new Error("The code is too weak");
  return { key: seal.key, header: await wrap(passcode, seal.key) };
};

/** Opens the seal of a stored snapshot; a wrong code throws `local-wrong-passcode`. */
export const openSeal = async (sealed, passcode) => {
  let raw;
  try {
    raw = await decrypt(await deriveWrapKey(String(passcode ?? ""), decodeBytes(sealed.salt)), sealed.wrapped, scope("wrap"));
  } catch {
    throw wrongPasscodeError();
  }
  try {
    return { key: await importDataKey(raw), header: { salt: sealed.salt, wrapped: sealed.wrapped } };
  } finally {
    raw.fill(0);
  }
};

/**
 * Opens the seal of a stored snapshot with its data key (base64), as
 * remembered on the device, instead of the code. The key is checked against
 * the payload; one that does not open it throws `local-wrong-key`.
 */
export const openSealWithKey = async (sealed, encodedKey) => {
  let seal;
  try {
    const raw = decodeBytes(encodedKey);
    try {
      if (raw.length !== 32) throw new Error("Invalid key");
      seal = { key: await importDataKey(raw), header: { salt: sealed.salt, wrapped: sealed.wrapped } };
    } finally {
      raw.fill(0);
    }
    await decrypt(seal.key, sealed.payload, scope("payload", sealed.revision));
  } catch {
    throw wrongKeyError();
  }
  return seal;
};

/** The data key of a seal (base64), to remember it on the device. */
export const exportSealKey = async (seal) => {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", seal.key));
  try {
    return encodeBytes(raw);
  } finally {
    raw.fill(0);
  }
};

export const isSealedBackup = (value) => Boolean(value)
  && value.format === SEALED_BACKUP_FORMAT
  && value.version === SEALED_VERSION
  && typeof value.salt === "string"
  && typeof value.wrapped === "string"
  && typeof value.payload === "string";

/** A backup sealed with the data key, carrying the key wrapped by the code. */
export const sealBackup = async (seal, value) => ({
  format: SEALED_BACKUP_FORMAT,
  version: SEALED_VERSION,
  ...seal.header,
  payload: await encrypt(seal.key, encoder.encode(JSON.stringify(value)), scope("backup")),
});

/**
 * The content of a sealed backup. `seal` (the data key already open on this
 * device) is tried first; otherwise `passcode` opens the key the backup
 * carries. Without a code the error is `local-locked`, with a wrong one
 * `local-wrong-passcode`.
 */
export const openSealedBackup = async (sealed, { seal = null, passcode = null } = {}) => {
  const read = async (key) => JSON.parse(decoder.decode(await decrypt(key, sealed.payload, scope("backup"))));
  if (seal) {
    try {
      return await read(seal.key);
    } catch {
      // Another data key (the code was removed and set again): the code opens it.
    }
  }
  if (!passcode) throw lockedError();
  const opened = await openSeal(sealed, passcode);
  try {
    return await read(opened.key);
  } catch {
    throw new Error("The backup is damaged");
  }
};

export const sealSnapshot = async (seal, { format, version, revision, records }) => ({
  format: SEALED_FORMAT,
  version: SEALED_VERSION,
  revision,
  ...seal.header,
  payload: await encrypt(seal.key, encoder.encode(JSON.stringify({ format, version, records })), scope("payload", revision)),
});

/** The snapshot inside `sealed`; throws when the key does not open it. */
export const unsealSnapshot = async (seal, sealed) => {
  const { format, version, records } = JSON.parse(decoder.decode(await decrypt(seal.key, sealed.payload, scope("payload", sealed.revision))));
  return { format, version, revision: sealed.revision, records };
};
