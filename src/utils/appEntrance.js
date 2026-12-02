import { flushSync } from "react-dom";
import { prefersReducedMotion } from "../platform/motion.js";

/**
 * Cross-fade from the sign-in page to the app.
 *
 * The switch is triggered by the session arriving (AuthProvider), not by a
 * navigation, and between the two screens the router goes through a redirect
 * and, at times, a full-page loader. With a View Transition the browser keeps
 * the sign-in page on screen as a still image while that happens, and once
 * the first page of the app has rendered it cross-fades the two.
 *
 * 1. The sign-in page arms the entrance just before signing in, so the network
 *    round trip happens with the page still live (its spinner keeps turning).
 * 2. AuthProvider applies the new session through `runAppEntrance`.
 * 3. The first page that renders calls `signalPageReady` (AppRouter), and the
 *    cross-fade starts; after `READY_TIMEOUT_MS` it starts anyway, because the
 *    screen is frozen meanwhile.
 *
 * Without View Transitions or with reduced motion nothing changes: the app
 * shell plays its own entrance (`.app-shell-reveal`).
 */

export const ENTRANCE_ATTRIBUTE = "transition";
export const ENTER_APP = "enter-app";
/** Longest the sign-in page stays frozen waiting for the app. */
export const READY_TIMEOUT_MS = 1200;
/** An entrance armed and never used (sign-in abandoned) expires. */
const ARMED_FOR_MS = 60_000;

let armedUntil = 0;
let readyWaiters = [];

const supported = () => typeof document !== "undefined"
  && typeof document.startViewTransition === "function"
  && !prefersReducedMotion();

export const armAppEntrance = () => {
  armedUntil = Date.now() + ARMED_FOR_MS;
};

export const disarmAppEntrance = () => {
  armedUntil = 0;
};

/** Whether the entrance is armed (and consumes it: it plays once). */
const takeAppEntrance = () => {
  const armed = armedUntil > Date.now();
  armedUntil = 0;
  return armed;
};

/** A page of the app has rendered: the frozen sign-in page can cross-fade. */
export const signalPageReady = () => {
  const waiters = readyWaiters;
  readyWaiters = [];
  waiters.forEach((resolve) => resolve());
};

const waitForPageReady = (timeoutMs) => new Promise((resolve) => {
  const timer = setTimeout(resolve, timeoutMs);
  readyWaiters.push(() => {
    clearTimeout(timer);
    resolve();
  });
});

/** True while the cross-fade into the app is running. */
export const isAppEntranceRunning = () => typeof document !== "undefined"
  && document.documentElement.dataset[ENTRANCE_ATTRIBUTE] === ENTER_APP;

/**
 * Applies `update` (the new session) inside the cross-fade when the sign-in
 * page armed it, otherwise right away. Returns whether the cross-fade ran.
 */
export const runAppEntrance = (update) => {
  if (!takeAppEntrance() || !supported()) {
    update();
    return false;
  }
  const root = document.documentElement;
  root.dataset[ENTRANCE_ATTRIBUTE] = ENTER_APP;
  readyWaiters = [];
  const ready = waitForPageReady(READY_TIMEOUT_MS);
  let transition;
  try {
    transition = document.startViewTransition(async () => {
      flushSync(update);
      await ready;
    });
  } catch {
    delete root.dataset[ENTRANCE_ATTRIBUTE];
    update();
    return false;
  }
  const done = () => {
    if (root.dataset[ENTRANCE_ATTRIBUTE] === ENTER_APP) delete root.dataset[ENTRANCE_ATTRIBUTE];
  };
  // `finished` also settles when the transition is skipped (the update still applies).
  Promise.resolve(transition?.finished).then(done, done);
  return true;
};

/** For tests. */
export const resetAppEntranceForTests = () => {
  armedUntil = 0;
  readyWaiters = [];
  if (typeof document !== "undefined") delete document.documentElement.dataset[ENTRANCE_ATTRIBUTE];
};
