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
