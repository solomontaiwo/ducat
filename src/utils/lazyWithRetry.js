import { createElement, lazy, useState } from "react";

const RELOAD_KEY = "ducat:chunk-reload";
const RELOAD_WINDOW_MS = 30_000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** True for the errors browsers raise when a code-split chunk cannot be downloaded. */
export const isChunkLoadError = (error) => {
  const message = String(error?.message ?? error ?? "");
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError/i.test(message);
};

/**
 * Reloads the page once to recover from a missing chunk: a dropped connection
 * or a tab still pointing at the files of a previous deployment. A second
 * failure within the window is left to the error boundary, so a broken
 * deployment never turns into a reload loop.
 */
export const reloadOnceForChunkError = () => {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < RELOAD_WINDOW_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
};

/** Retries a dynamic import a few times before giving up, for flaky networks. */
export const retryImport = async (loader, { retries = 2, delayMs = 600 } = {}) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await loader();
    } catch (error) {
      if (!isChunkLoadError(error) || attempt >= retries) throw error;
      await wait(delayMs * (attempt + 1));
    }
  }
};

/**
 * Wraps a module loader so it remembers the module once loaded (`loaded`).
 * Prefetching through the same loader lets `lazyWithRetry` render the page
 * at once, without going through its Suspense fallback.
 */
export const trackModule = (loader) => {
  const tracked = () => loader().then((module) => {
    tracked.loaded = module;
    return module;
  });
  tracked.loaded = null;
  return tracked;
};

/**
 * `React.lazy` with retries, and a single page reload as a last resort.
 *
 * A component whose module is already loaded (prefetched with a tracked
 * loader, or rendered before) is rendered directly: `React.lazy` would still
 * suspend once, and React then holds the Suspense fallback on screen for up
 * to 300 ms before revealing the content, which on a cold start keeps the
 * splash screen up for nothing.
 */
const lazyWithRetry = (loader) => {
  let loaded = null;
  const Lazy = lazy(async () => {
    try {
      loaded = await retryImport(loader);
      return loaded;
    } catch (error) {
      // Keep the boundary from flashing while the page reloads.
      if (isChunkLoadError(error) && reloadOnceForChunkError()) return new Promise(() => {});
      throw error;
    }
  });
  // Decided once per mounted instance, so a component never switches type
  // (which would remount it and lose its state).
  const Preloadable = (props) => {
    const [Component] = useState(() => (loaded ?? loader.loaded)?.default ?? Lazy);
    return createElement(Component, props);
  };
  return Preloadable;
};

export default lazyWithRetry;
