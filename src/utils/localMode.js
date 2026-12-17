import { readLocalValue, removeLocalValue, writeLocalValue } from "./storage.js";

/**
 * The local mode: the whole app without an account, with the data kept only
 * on this device (services/localStore.js). These few values are needed at
 * start-up, before the store itself is loaded.
 */
export const LOCAL_USER_ID = "local";
export const LOCAL_MODE_KEY = "ducat-local-mode";

/** The person who uses the app without an account, where code expects a user. */
export const LOCAL_USER = Object.freeze({
  uid: LOCAL_USER_ID,
  email: null,
  emailVerified: true,
  displayName: null,
  metadata: {},
  isLocal: true,
});

/** Sent on sign-out, so the local mode closes with the session. */
export const LOGOUT_EVENT = "ducat:logout";

export const isLocalModeEnabled = () => readLocalValue(LOCAL_MODE_KEY) === "true";
export const setLocalModeEnabled = (enabled) => (enabled ? writeLocalValue(LOCAL_MODE_KEY, "true") : removeLocalValue(LOCAL_MODE_KEY));

/** Example movements have fixed ids, so they can be told apart and removed together. */
export const SAMPLE_PREFIX = `${LOCAL_USER_ID}_sample-`;
export const isSampleId = (id) => typeof id === "string" && id.startsWith(SAMPLE_PREFIX);

/**
 * Who the local data belongs to, when known: the email of whoever signed up
 * on this device from local mode. The offer to move the data is only shown to
 * that newly registered account, never to an already-registered account that
 * signs in.
 */
export const LOCAL_OWNER_KEY = "ducat-local-owner";
/** Email newly registered on this device, eligible to import local data. */
export const LOCAL_IMPORT_SIGNUP_KEY = "ducat-local-import-signup";
const normalizeEmail = (email) => String(email || "").trim().toLowerCase();
export const readLocalOwner = () => readLocalValue(LOCAL_OWNER_KEY) || null;
/** `replace`: a sign-up waiting for confirmation is the latest claim and always wins. */
export const claimLocalOwner = (email, { replace = false } = {}) => {
  const normalized = normalizeEmail(email);
  if (!normalized || (!replace && readLocalOwner())) return;
  writeLocalValue(LOCAL_OWNER_KEY, normalized);
};
/** False only when the data is known to belong to another email. */
export const isLocalOwner = (email) => {
  const owner = readLocalOwner();
  return !owner || owner === normalizeEmail(email);
};
export const readLocalImportSignup = () => readLocalValue(LOCAL_IMPORT_SIGNUP_KEY) || null;
/** Marks `email` as a newly registered account eligible to import device data. */
export const markLocalImportSignup = (email) => {
  const normalized = normalizeEmail(email);
  if (!normalized) return;
  writeLocalValue(LOCAL_IMPORT_SIGNUP_KEY, normalized);
  claimLocalOwner(normalized, { replace: true });
};
/** True only when `email` matches an account newly registered on this device. */
export const canImportLocalFor = (email) => {
  const signup = readLocalImportSignup();
  return Boolean(signup && signup === normalizeEmail(email));
};

/** "Later" on the offer to move the data, per account (a timestamp). */
export const IMPORT_SNOOZE_PREFIX = "ducat-local-import-snooze:";
/** "Not mine" on the offer to move the data, per account. */
export const IMPORT_DECLINED_PREFIX = "ducat-local-import-declined:";
