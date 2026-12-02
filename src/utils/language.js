/** Language persisted by the app (also written by older versions). */
export const LANGUAGE_STORAGE_KEY = "appLanguage";
const LEGACY_KEY = "i18nextLng";

export const DEFAULT_LANGUAGE = "it";

/**
 * Every interface language, in the order of the language picker.
 * `name` is the endonym (shown in its own language), `locale` the BCP 47 tag
 * used for numbers, dates and currencies, `anchor` the language section of the
 * support page. Portuguese is European (pt-PT).
 */
export const LANGUAGES = [
  { code: "it", name: "Italiano", locale: "it-IT", anchor: "italiano" },
  { code: "en", name: "English", locale: "en-GB", anchor: "english" },
  { code: "es", name: "Español", locale: "es-ES", anchor: "espanol" },
  { code: "fr", name: "Français", locale: "fr-FR", anchor: "francais" },
  { code: "de", name: "Deutsch", locale: "de-DE", anchor: "deutsch" },
  { code: "pt", name: "Português", locale: "pt-PT", anchor: "portugues" },
  { code: "nl", name: "Nederlands", locale: "nl-NL", anchor: "nederlands" },
  { code: "pl", name: "Polski", locale: "pl-PL", anchor: "polski" },
  { code: "sv", name: "Svenska", locale: "sv-SE", anchor: "svenska" },
  { code: "ro", name: "Română", locale: "ro-RO", anchor: "romana" },
];

export const SUPPORTED_LANGUAGES = LANGUAGES.map(({ code }) => code);

/** "de-AT", "DE_de", "pt-BR" → the supported language code; anything else → Italian. */
export const normalizeLanguage = (value) => {
  const code = String(value || "").toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_LANGUAGES.includes(code) ? code : DEFAULT_LANGUAGE;
};

/** True when the value names a language the app is translated into. */
export const isSupportedLanguage = (value) => {
  const code = String(value || "").toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_LANGUAGES.includes(code);
};

/** Fragment of the support page that holds the language ("#english"). */
export const supportAnchor = (language) => (
  LANGUAGES.find(({ code }) => code === normalizeLanguage(language))?.anchor ?? "italiano"
);

/** BCP 47 locale for numbers, currencies and dates ("sv" → "sv-SE"). */
export const intlLocale = (language) => (
  LANGUAGES.find(({ code }) => code === normalizeLanguage(language))?.locale ?? "it-IT"
);

/**
 * Stored choice first, then the first browser language the app supports;
 * Italian is the default.
 */
export const detectLanguage = () => {
  if (typeof window === "undefined") return DEFAULT_LANGUAGE;
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY) || window.localStorage.getItem(LEGACY_KEY);
    if (saved) return normalizeLanguage(saved);
  } catch {
    // Storage can be unavailable in private browsing: fall back to navigator.
  }
  const preferred = [...(window.navigator?.languages ?? []), window.navigator?.language].filter(Boolean);
  return normalizeLanguage(preferred.find(isSupportedLanguage));
};

export const persistLanguage = (language) => {
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, normalizeLanguage(language));
    // The old detector key would otherwise win over the stored choice.
    window.localStorage.removeItem(LEGACY_KEY);
  } catch {
    // Nothing to persist without storage.
  }
};
