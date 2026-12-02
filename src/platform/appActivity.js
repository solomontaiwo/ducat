/**
 * Whether the iOS app is active. While a system sheet such as the Face ID
 * prompt is on screen the app is inactive and WebKit throttles rendering, so
 * an animation started then plays in jerks or not at all: `whenAppActive`
 * waits for the app to be active again before running it.
 *
 * The native shell reports the state with `ducat:app-active` and
 * `ducat:app-inactive` (main.jsx). Elsewhere the app is always active.
 */

let inactive = false;

if (typeof window !== "undefined") {
  window.addEventListener("ducat:app-inactive", () => { inactive = true; });
  window.addEventListener("ducat:app-active", () => { inactive = false; });
}

export const isAppActive = () => !inactive;

/**
 * Runs `callback` now if the app is active, otherwise as soon as it becomes
 * active (or after `timeoutMs`, so nothing waits forever). Returns a function
 * that cancels the pending call.
 */
export const whenAppActive = (callback, timeoutMs = 1500) => {
  if (!inactive) {
    callback();
    return () => {};
  }
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    window.removeEventListener("ducat:app-active", onActive);
    window.clearTimeout(timer);
    callback();
  };
  // The flag flips in a listener registered earlier; run after it.
  const onActive = () => window.setTimeout(run, 0);
  window.addEventListener("ducat:app-active", onActive);
  const timer = window.setTimeout(run, timeoutMs);
  return () => {
    done = true;
    window.removeEventListener("ducat:app-active", onActive);
    window.clearTimeout(timer);
  };
};

/** For tests. */
export const resetAppActivityForTests = () => { inactive = false; };
