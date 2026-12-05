import { useCallback, useSyncExternalStore } from "react";

const length = (value) => (typeof value === "number" ? `${value}px` : value);

const FEATURES = [
  ["minWidth", "min-width"],
  ["maxWidth", "max-width"],
  ["minHeight", "min-height"],
  ["maxHeight", "max-height"],
];

/** `{ maxWidth: 767, query: "(pointer: coarse)" }` → "(pointer: coarse) and (max-width: 767px)". */
export const toMediaQuery = (options = {}) => {
  if (typeof options === "string") return options;
  const parts = options.query ? [options.query] : [];
  for (const [key, feature] of FEATURES) {
    if (options[key] !== undefined) parts.push(`(${feature}: ${length(options[key])})`);
  }
  return parts.join(" and ");
};

const mediaList = (query) => (
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query) : null
);

/**
 * Whether a CSS media query matches, kept current as the window changes.
 * Accepts a query string or `{ query, minWidth, maxWidth, minHeight, maxHeight }`.
 * Without `matchMedia` (server, some tests) it reports false.
 */
export const useMediaQuery = (options) => {
  const query = toMediaQuery(options);
  const subscribe = useCallback((onChange) => {
    const list = mediaList(query);
    if (!list) return () => {};
    if (typeof list.addEventListener === "function") {
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    }
    // Safari before 14.
    list.addListener?.(onChange);
    return () => list.removeListener?.(onChange);
  }, [query]);
  const getSnapshot = () => Boolean(mediaList(query)?.matches);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
};

export default useMediaQuery;
