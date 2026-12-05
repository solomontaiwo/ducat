/**
 * Motion style of the platform the app runs on. The CSS motion tokens in
 * src/styles/motion.css (`--ease-*`, `--motion-*`) follow `data-motion` on <html>:
 * - `apple`  — iOS app and macOS desktop app: the long, soft deceleration of
 *              UIKit springs and sheets;
 * - `fluent` — Windows desktop app: Fluent 2 decelerate curves and its short,
 *              fixed durations;
 * - `web`    — the website and the PWA.
 */

import { DESKTOP, MOBILE, runtime } from "./index.js";

export const APPLE = "apple";
export const FLUENT = "fluent";
export const WEB_MOTION = "web";

/** @returns {"apple"|"fluent"|"web"} */
export const motionStyle = (platform = typeof navigator === "undefined" ? "" : navigator.platform || "") => {
  const shell = runtime();
  if (shell === MOBILE) return APPLE;
  if (shell === DESKTOP) {
    if (/^Mac/i.test(platform)) return APPLE;
    if (/^Win/i.test(platform)) return FLUENT;
  }
  return WEB_MOTION;
};

export const applyMotionStyle = (root = document.documentElement) => {
  root.dataset.motion = motionStyle();
};

export const prefersReducedMotion = () => typeof window !== "undefined"
  && typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
