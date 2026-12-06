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
 * Who the local data belongs to, when known: the email of whoever used the
 * local mode while waiting for the confirmation of a sign-up, or signed in
 * from it. The offer to move the data is addressed to that account.
 */
export const LOCAL_OWNER_KEY = "ducat-local-owner";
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

/** "Later" on the offer to move the data, per account (a timestamp). */
export const IMPORT_SNOOZE_PREFIX = "ducat-local-import-snooze:";
/** "Not mine" on the offer to move the data, per account. */
export const IMPORT_DECLINED_PREFIX = "ducat-local-import-declined:";
