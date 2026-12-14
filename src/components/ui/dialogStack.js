import { createContext, useSyncExternalStore } from "react";

/**
 * Tracks the dialogs and sheets currently on screen, so the layout can step
 * aside while one is open (the native tab bar in the iPhone Duo vertical bar
 * would otherwise sit on top of their buttons) and the native vertical bar's
 * close button can dismiss the topmost open dialog. Kept apart from
 * `dialog.jsx` so the layout can read it without loading the dialog library.
 *
 * A dialog can also offer one extra action to that vertical bar (the receipt
 * scan of the transaction form): it reaches the bar only while the dialog is
 * the topmost one.
 */
const openDialogs = [];
const listeners = new Set();

const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

let nativeControls = false;

/** The entry of the dialog a component is rendered in, or null outside dialogs. */
export const DialogEntryContext = createContext(null);

export const createDialogEntry = () => ({ close: null, action: null });

/**
 * Registers one open dialog (with an optional close handler for the topmost
 * dismiss action) and returns the function that releases it.
 */
export const trackOpenDialog = (onClose, entry = createDialogEntry()) => {
  entry.close = typeof onClose === "function" ? onClose : null;
  openDialogs.push(entry);
  notify();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const index = openDialogs.lastIndexOf(entry);
    if (index >= 0) openDialogs.splice(index, 1);
    notify();
  };
};

/** Dismisses the topmost open dialog that registered a close handler. */
export const closeTopDialog = () => {
  for (let index = openDialogs.length - 1; index >= 0; index -= 1) {
    const { close } = openDialogs[index];
    if (close) {
      close();
      return true;
    }
  }
  return false;
};

/** True while at least one dialog or sheet is on screen. */
export const useAnyDialogOpen = () => useSyncExternalStore(subscribe, () => openDialogs.length > 0, () => false);

/** Sets or clears (null) the extra action a dialog offers to the vertical bar. */
export const setDialogAction = (entry, action) => {
  entry.action = action;
  notify();
};

export const getTopDialogAction = () => openDialogs[openDialogs.length - 1]?.action ?? null;

export const useTopDialogAction = () => useSyncExternalStore(subscribe, getTopDialogAction, () => null);

/** Set by the layout while the native vertical bar hosts the dialog controls. */
export const setNativeDialogControls = (value) => {
  if (nativeControls === value) return;
  nativeControls = value;
  notify();
};

export const useNativeDialogControls = () => useSyncExternalStore(subscribe, () => nativeControls, () => false);
