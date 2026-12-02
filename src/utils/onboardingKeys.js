import { readLocalValue } from "./storage.js";

/**
 * Storage keys of the first-run onboarding, kept apart from the setup logic so
 * the app shell can check for a pending setup without loading it.
 */
export const ONBOARDING_DRAFT_KEY = "ducat-onboarding-draft";
export const ONBOARDING_SETUP_KEY = "ducat-onboarding-setup";

/** Cheap check: a finished setup is waiting for a new account on this device. */
export const hasStoredSetup = () => readLocalValue(ONBOARDING_SETUP_KEY) !== null;
