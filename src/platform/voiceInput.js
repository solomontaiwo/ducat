import { registerPlugin } from "@capacitor/core";
import { isMobile } from "./index.js";
import { accountFractionDigits } from "../utils/currency.js";
import { todayDateKey } from "../utils/dateUtils.js";
import { parseVoiceTransaction, sanitizeVoiceDraft } from "../utils/voiceTransaction.js";

const DEFAULT_LOCALES = {
  it: "it-IT",
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  de: "de-DE",
  pt: "pt-PT",
  nl: "nl-NL",
  pl: "pl-PL",
  sv: "sv-SE",
  ro: "ro-RO",
};

const voicePlugin = () => registerPlugin("VoiceInput");

const getWebSpeechConstructor = () =>
  typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition || null) : null;

export const resolveSpeechLocale = (language = "en") => {
  const short = String(language || "en").slice(0, 2).toLowerCase();
  if (typeof navigator !== "undefined" && Array.isArray(navigator.languages)) {
    const preferred = navigator.languages.find((entry) => String(entry).toLowerCase().startsWith(`${short}-`));
    if (preferred) return preferred;
  }
  if (String(language || "").includes("-")) return language;
  return DEFAULT_LOCALES[short] || "en-US";
};

export async function getVoiceSupport({ language } = {}) {
  if (isMobile()) {
    try {
      const { supported, foundationModels } = await voicePlugin().isSupported({
        locale: language ? resolveSpeechLocale(language) : undefined,
      });
      if (supported === true) {
        return { native: true, foundationModels: foundationModels === true };
      }
    } catch {
      // Fall back to Web Speech API if the native bridge is absent.
    }
  }
  return getWebSpeechConstructor() ? { web: true } : null;
}

const makeError = (code, message) => Object.assign(new Error(message), { code });

function startNativeVoiceSession({
  locale,
  today,
  maxDecimals,
  expenseCategories,
  incomeCategories,
  onPartial,
  onState,
}) {
  const plugin = voicePlugin();
  const serializeCategories = (list = []) =>
    list.map((item) => (typeof item === "string" ? { value: item, label: item } : { value: item.value, label: item.label || item.value }));

  let cancelled = false;
  let partialHandle = null;
  let stateHandle = null;

  const cleanupListeners = async () => {
    await Promise.allSettled([
      partialHandle?.remove?.(),
      stateHandle?.remove?.(),
    ]);
    partialHandle = null;
    stateHandle = null;
  };

  const result = (async () => {
    try {
      if (typeof plugin.addListener === "function") {
        partialHandle = await plugin.addListener("partial", (data) => {
          if (!cancelled && typeof data?.transcript === "string") onPartial?.(data.transcript);
        });
        stateHandle = await plugin.addListener("state", (data) => {
          if (!cancelled && data?.status) onState?.(data.status);
        });
      }
      const response = await plugin.listen({
        locale,
        today,
        expenseCategories: serializeCategories(expenseCategories),
        incomeCategories: serializeCategories(incomeCategories),
      });
      if (cancelled || response?.cancelled) return null;
      const transcript = String(response?.transcript || "").trim();
      if (!transcript) return { transcript: "", draft: {}, parser: response?.parser || "fallback" };
      const draft = sanitizeVoiceDraft(response?.parsed, transcript, {
        today,
        maxDecimals,
        expenseCategories,
        incomeCategories,
      });
      return {
        transcript,
        draft,
        parser: response?.parser === "foundationModels" ? "foundationModels" : "local",
      };
    } catch (error) {
      if (cancelled) return null;
      const code = error?.code || "voiceError";
      throw makeError(code, error?.message || "Voice input failed");
    } finally {
      await cleanupListeners();
    }
  })();

  return {
    result,
    stop: () => {
      plugin.stop().catch(() => {});
    },
    cancel: () => {
      cancelled = true;
      return plugin.cancel().catch(() => {});
    },
  };
}

function startWebVoiceSession({
  locale,
  today,
  maxDecimals,
  expenseCategories,
  incomeCategories,
  onPartial,
  onState,
}) {
  const SpeechRecognition = getWebSpeechConstructor();
  if (!SpeechRecognition) {
    return {
      result: Promise.reject(makeError("unavailable", "Speech recognition unavailable")),
      stop: () => {},
      cancel: () => {},
    };
  }

  let settled = false;
  let cancelled = false;
  let latestTranscript = "";
  let silenceTimer = null;
  let maxTimer = null;
  const recognition = new SpeechRecognition();
  recognition.lang = locale;
  recognition.interimResults = true;
  recognition.continuous = true;
  recognition.maxAlternatives = 1;

  const clearTimers = () => {
    if (silenceTimer) clearTimeout(silenceTimer);
    if (maxTimer) clearTimeout(maxTimer);
    silenceTimer = null;
    maxTimer = null;
  };

  let resolvePromise;
  let rejectPromise;
  const result = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  const scheduleSilence = (ms) => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors if already ended.
      }
    }, ms);
  };

  const finishWithTranscript = () => {
    if (settled) return;
    settled = true;
    clearTimers();
    if (cancelled) {
      resolvePromise(null);
      return;
    }
    const transcript = latestTranscript.trim();
    if (!transcript) {
      resolvePromise({ transcript: "", draft: {}, parser: "local" });
      return;
    }
    onState?.("processing");
    try {
      const draft = parseVoiceTransaction(transcript, {
        today,
        maxDecimals,
        expenseCategories,
        incomeCategories,
      });
      resolvePromise({ transcript, draft, parser: "local" });
    } catch (error) {
      rejectPromise(makeError("voiceError", error?.message || "Failed to parse voice input"));
    }
  };

  recognition.onstart = () => {
    if (cancelled || settled) return;
    onState?.("listening");
    scheduleSilence(8000);
    maxTimer = setTimeout(() => {
      try {
        recognition.stop();
      } catch {
        finishWithTranscript();
      }
    }, 30000);
  };

  recognition.onresult = (event) => {
    if (cancelled || settled) return;
    const pieces = [];
    for (let i = 0; i < event.results.length; i += 1) {
      const piece = event.results[i]?.[0]?.transcript;
      if (piece) pieces.push(piece.trim());
    }
    const combined = pieces.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if (combined && combined !== latestTranscript) {
      latestTranscript = combined;
      onPartial?.(combined);
      scheduleSilence(1600);
    }
  };

  recognition.onerror = (event) => {
    if (settled) return;
    const errorType = event?.error;
    if (cancelled || errorType === "aborted") {
      settled = true;
      clearTimers();
      resolvePromise(null);
      return;
    }
    if (errorType === "no-speech") {
      finishWithTranscript();
      return;
    }
    if (errorType === "not-allowed" || errorType === "service-not-allowed") {
      settled = true;
      clearTimers();
      rejectPromise(makeError("microphonePermission", "Microphone permission denied"));
      return;
    }
    if (latestTranscript.trim()) {
      finishWithTranscript();
      return;
    }
    settled = true;
    clearTimers();
    rejectPromise(makeError("voiceError", errorType || "Speech recognition error"));
  };

  recognition.onend = () => {
    finishWithTranscript();
  };

  try {
    recognition.start();
  } catch (error) {
    settled = true;
    clearTimers();
    rejectPromise(makeError("unavailable", error?.message || "Unable to start speech recognition"));
  }

  return {
    result,
    stop: () => {
      if (settled || cancelled) return;
      clearTimers();
      try {
        recognition.stop();
      } catch {
        finishWithTranscript();
      }
    },
    cancel: () => {
      if (settled) return Promise.resolve();
      cancelled = true;
      clearTimers();
      try {
        recognition.abort();
      } catch {
        // Ignore abort errors.
      }
      if (!settled) {
        settled = true;
        resolvePromise(null);
      }
      return Promise.resolve();
    },
  };
}

/**
 * Starts a voice dictation session using the native iOS Speech + Apple
 * FoundationModels plugin when available, falling back to Web Speech API +
 * Ducat's local multi-language parser elsewhere.
 */
export function startVoiceSession({
  language = "en",
  today = todayDateKey(),
  maxDecimals = accountFractionDigits(),
  expenseCategories = [],
  incomeCategories = [],
  preferNative = isMobile(),
  onPartial,
  onState,
} = {}) {
  const locale = resolveSpeechLocale(language);
  const shared = {
    locale,
    today,
    maxDecimals,
    expenseCategories,
    incomeCategories,
    onPartial,
    onState,
  };
  if (preferNative) {
    return startNativeVoiceSession(shared);
  }
  return startWebVoiceSession(shared);
}
