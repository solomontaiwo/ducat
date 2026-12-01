import { useSyncExternalStore } from "react";

/**
 * Tiny store telling the UI that data is being refreshed from the server while
 * a saved copy is already on screen. Sources call `beginSync()` and then
 * `endSync(token)` or `failSync(token)`; the status bar listens.
 */
let nextToken = 1;
const active = new Set();
let failed = false;
let snapshot = { syncing: false, failed: false };
const listeners = new Set();

const publish = () => {
  const syncing = active.size > 0;
  if (snapshot.syncing === syncing && snapshot.failed === failed) return;
  snapshot = { syncing, failed };
  listeners.forEach((listener) => listener());
};

export const beginSync = () => {
  const token = nextToken++;
  active.add(token);
  failed = false;
  publish();
  return token;
};

export const endSync = (token) => {
  active.delete(token);
  publish();
};

export const failSync = (token) => {
  active.delete(token);
  failed = true;
  publish();
};

export const resetSync = () => {
  active.clear();
  failed = false;
  publish();
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useSyncActivity = () => useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
