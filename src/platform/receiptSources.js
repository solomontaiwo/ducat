/**
 * Caches receipt-scanner availability so opening the transaction form on iOS
 * never waits on a dynamic import or a native VisionKit check mid-animation.
 * Kept separate from `receiptScanner.js` so `@capacitor/core` stays out of
 * web and desktop bundles.
 */

import { isMobile } from "./index.js";

let cachedSources;
let pendingSources = null;

const canScanReceipts = () => isMobile() && document.documentElement.dataset.host !== "macos";

/** Returns cached receipt sources synchronously when already warmed up. */
export const getCachedReceiptSources = () => (canScanReceipts() && cachedSources !== undefined ? cachedSources : null);

/** Loads and caches receipt sources once per session on iOS. */
export const loadReceiptSources = () => {
  if (!canScanReceipts()) return Promise.resolve(null);
  if (cachedSources !== undefined) return Promise.resolve(cachedSources);
  pendingSources ??= import("./receiptScanner.js")
    .then(({ getReceiptSources }) => getReceiptSources())
    .then((sources) => {
      if (sources) cachedSources = sources;
      return sources;
    })
    .catch(() => null)
    .finally(() => {
      pendingSources = null;
    });
  return pendingSources;
};
