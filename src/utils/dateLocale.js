import { enUS, it } from "date-fns/locale";
import { normalizeLanguage } from "./language.js";

/**
 * date-fns locales by app language. Italian and English ship with the app;
 * every other locale is registered by `loadLanguage` together with that
 * language's translations, so it stays out of the initial bundle.
 */
const locales = { it, en: enUS };

export const registerDateLocale = (language, locale) => {
  locales[normalizeLanguage(language)] = locale;
};

/** The date-fns locale for a language (English until the real one is loaded). */
export const dateLocale = (language) => locales[normalizeLanguage(language)] ?? enUS;

// Day-and-month order and punctuation differ by language, so the patterns are
// explicit rather than derived from the locale.
const DEFAULT_PATTERNS = {
  shortDay: "d MMM",
  longDay: "d MMMM",
  fullDate: "d MMMM yyyy",
  numeric: "dd/MM/yyyy",
};

const PATTERNS = {
  en: { shortDay: "MMM d", longDay: "d MMMM", fullDate: "MMMM d, yyyy", numeric: "dd/MM/yyyy" },
  de: { shortDay: "d. MMM", longDay: "d. MMMM", fullDate: "d. MMMM yyyy", numeric: "dd.MM.yyyy" },
  es: { shortDay: "d MMM", longDay: "d 'de' MMMM", fullDate: "d 'de' MMMM 'de' yyyy", numeric: "dd/MM/yyyy" },
  pt: { shortDay: "d MMM", longDay: "d 'de' MMMM", fullDate: "d 'de' MMMM 'de' yyyy", numeric: "dd/MM/yyyy" },
  nl: { ...DEFAULT_PATTERNS, numeric: "dd-MM-yyyy" },
  pl: { ...DEFAULT_PATTERNS, numeric: "dd.MM.yyyy" },
  ro: { ...DEFAULT_PATTERNS, numeric: "dd.MM.yyyy" },
  sv: { ...DEFAULT_PATTERNS, numeric: "yyyy-MM-dd" },
};

/**
 * date-fns pattern for a language.
 * `shortDay` "9 ott" / "Oct 9", `longDay` "9 ottobre", `fullDate` "9 ottobre 2026",
 * `numeric` "09/10/2026".
 */
export const datePattern = (language, kind) => (
  (PATTERNS[normalizeLanguage(language)] ?? DEFAULT_PATTERNS)[kind]
);

/** Drops the full stop of an abbreviated month ("ott." → "ott", "27. Sep." → "27. Sep"). */
export const withoutMonthDot = (label) => label.replace(/(\p{L})\./gu, "$1");
