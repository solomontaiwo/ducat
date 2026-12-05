import { readLocalValue, removeLocalValue, writeLocalValue } from "./storage.js";

/**
 * Slows down guessing the code of the local data: after a few wrong codes each
 * further attempt waits longer (30 s, then doubling up to 15 min). The key
 * derivation already costs about a second per attempt; this keeps a person
 * at the screen from trying thousands of codes.
 */
export const UNLOCK_FAILURES_KEY = "ducat-local-unlock-failures";
export const FREE_ATTEMPTS = 5;
const BASE_WAIT_MS = 30_000;
const MAX_WAIT_MS = 15 * 60_000;

const read = () => {
  try {
    const value = JSON.parse(readLocalValue(UNLOCK_FAILURES_KEY) || "null");
    return { count: Number(value?.count) || 0, at: Number(value?.at) || 0 };
  } catch {
    return { count: 0, at: 0 };
  }
};

export const waitAfter = (count) => (count < FREE_ATTEMPTS ? 0 : Math.min(MAX_WAIT_MS, BASE_WAIT_MS * 2 ** (count - FREE_ATTEMPTS)));

/** Milliseconds before the next attempt is allowed. */
export const unlockWaitMs = (now = Date.now()) => {
  const { count, at } = read();
  return Math.max(0, at + waitAfter(count) - now);
};

export const recordUnlockFailure = (now = Date.now()) => {
  const { count } = read();
  writeLocalValue(UNLOCK_FAILURES_KEY, JSON.stringify({ count: count + 1, at: now }));
};

export const clearUnlockFailures = () => removeLocalValue(UNLOCK_FAILURES_KEY);
