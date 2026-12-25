/**
 * Native tab bar of the iOS app (`NativeTabBarNavigation.swift`).
 *
 * On iPhone with iOS 27+, a native Liquid Glass tab bar replaces the web
 * bottom navigation; on the iPhone Duo outer screen (iOS 27.1+) it sits in the
 * vertical bar beside the status bar, with Profile as a tab
 * (`profileNavigation`). On the Duo inner screen it is a floating avatar above
 * the vertical bar's tabs while there is room for it (`profileButton`). Everywhere else — older iOS, iPad, web and desktop,
 * or an older app build without the plugin — `available` stays false and the
 * web navigation stays.
 */

import { MOBILE, runtime } from "./index.js";

let pluginPromise = null;

const getPlugin = () => {
  if (runtime() !== MOBILE) return null;
  // Loaded on demand so @capacitor/core stays out of the initial web bundle.
  // The plugin proxy answers every property, `then` included: wrap it, or the
  // promise would treat it as a thenable and call a native `then()`.
  pluginPromise ??= import("@capacitor/core").then(({ registerPlugin }) => ({ plugin: registerPlugin("NativeNavigation") }));
  return pluginPromise;
};

/**
 * Listens to the native tab bar. Returns an unsubscribe function.
 * `onAvailability(boolean)` reports whether the native bar replaces the web one.
 */
export const subscribeNativeNavigation = ({ onAvailability, onSelect, onAdd, onQuickActions, onProfile, onModalClose, onReceipt }) => {
  const pending = getPlugin();
  if (!pending) return () => {};
  let active = true;
  const handles = [];
  pending.then(async ({ plugin }) => {
    const listen = async (event, handler) => {
      const handle = await plugin.addListener(event, handler);
      if (active) handles.push(handle);
      else handle.remove();
    };
    const emitAvailability = ({ available, profileNavigation, verticalBar, planningNavigation, profileButton } = {}) => {
      const isAvailable = Boolean(available);
      const hasProfile = Boolean(profileNavigation);
      const hasVerticalBar = verticalBar !== undefined ? Boolean(verticalBar) : hasProfile;
      const hasPlanning = Boolean(planningNavigation);
      onAvailability(isAvailable, hasProfile, hasVerticalBar, hasPlanning, Boolean(profileButton));
    };
    await Promise.all([
      listen("stateChanged", emitAvailability),
      listen("tabSelected", ({ path }) => onSelect(path)),
      listen("addRequested", () => onAdd()),
      // Long press on "+": the quick actions sheet.
      listen("quickActionsRequested", () => (onQuickActions ? onQuickActions() : onAdd())),
      listen("profileRequested", () => onProfile?.()),
      listen("modalCloseRequested", () => onModalClose?.()),
      listen("receiptRequested", ({ source }) => onReceipt?.(source)),
    ]);
    const state = await plugin.getState();
    if (active) emitAvailability(state);
  }).catch(() => {
    // Older app builds have no NativeNavigation plugin: keep the web navigation.
    if (active) onAvailability(false);
  });
  return () => {
    active = false;
    handles.forEach((handle) => handle.remove());
  };
};

/** Sends the current navigation state to the native tab bar. */
export const updateNativeNavigation = (state) => {
  const pending = getPlugin();
  if (!pending) return Promise.resolve();
  return pending.then(({ plugin }) => plugin.update(state)).catch(() => {});
};
