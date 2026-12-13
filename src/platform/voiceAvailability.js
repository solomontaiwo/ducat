/**
 * Caches voice-input availability so opening the transaction form renders the
 * microphone button without waiting on a dynamic import or a native Speech
 * check mid-animation. Kept separate from `voiceInput.js` so `@capacitor/core`
 * and the voice parser stay out of the initial web and desktop bundles.
 */

import { isMobile } from "./index.js";

let cachedVoiceSupport;
let pendingVoiceSupport = null;

const hasWebSpeech = () =>
  typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

/** Returns cached voice support synchronously when already known. */
export const getCachedVoiceSupport = () => {
  if (isMobile()) return cachedVoiceSupport ?? (hasWebSpeech() ? { web: true } : null);
  return hasWebSpeech() ? { web: true } : null;
};

/** Loads and caches voice support once per session. */
export const loadVoiceSupport = () => {
  if (!isMobile()) return Promise.resolve(hasWebSpeech() ? { web: true } : null);
  if (cachedVoiceSupport !== undefined) return Promise.resolve(cachedVoiceSupport);
  pendingVoiceSupport ??= import("./voiceInput.js")
    .then(({ getVoiceSupport }) => getVoiceSupport())
    .then((support) => {
      if (support) cachedVoiceSupport = support;
      return support;
    })
    .catch(() => (hasWebSpeech() ? { web: true } : null))
    .finally(() => {
      pendingVoiceSupport = null;
    });
  return pendingVoiceSupport;
};
