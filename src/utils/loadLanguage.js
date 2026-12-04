import { registerDateLocale } from "./dateLocale.js";
import { normalizeLanguage } from "./language.js";

// Italian is bundled with the app (see i18n.jsx). Every other language, and
// every secondary namespace, is a separate chunk fetched only when needed,
// which keeps the initial bundle well under the CI budget.
const translations = import.meta.glob(["../locales/*/translation.json", "!../locales/it/translation.json"], { import: "default" });
const namespaces = import.meta.glob("../locales/*/{pairing,recovery,ios,onboarding}.json", { import: "default" });

// date-fns locales (English and Italian are always available, see dateLocale.js).
const dateLocales = {
  es: () => import("date-fns/locale/es"),
  fr: () => import("date-fns/locale/fr"),
  de: () => import("date-fns/locale/de"),
  pt: () => import("date-fns/locale/pt"),
  nl: () => import("date-fns/locale/nl"),
  pl: () => import("date-fns/locale/pl"),
  sv: () => import("date-fns/locale/sv"),
  ro: () => import("date-fns/locale/ro"),
};

// Secondary namespaces the running app has asked for ("recovery", "pairing",
// "ios"): they follow the language when the user switches it.
const activeNamespaces = new Set();

const addBundle = async (i18nInstance, language, namespace, load) => {
  if (!load || i18nInstance.hasResourceBundle(language, namespace)) return;
  i18nInstance.addResourceBundle(language, namespace, await load(), true, true);
};

const addDateLocale = async (language) => {
  const load = dateLocales[language];
  if (load) registerDateLocale(language, (await load())[language]);
};

const bundlesFor = (i18nInstance, language, names) => names.map((namespace) => addBundle(
  i18nInstance,
  language,
  namespace,
  namespace === "translation"
    ? translations[`../locales/${language}/translation.json`]
    : namespaces[`../locales/${language}/${namespace}.json`],
));

/**
 * Makes a language ready: its translations, the secondary namespaces already
 * in use and its date-fns locale. Safe to call repeatedly.
 */
export const loadLanguage = async (i18nInstance, language) => {
  const code = normalizeLanguage(language);
  await Promise.all([
    ...bundlesFor(i18nInstance, code, ["translation", ...activeNamespaces]),
    addDateLocale(code),
  ]);
};

/**
 * Loads a secondary namespace for the current (or specified) language and keeps
 * it in step with later language changes.
 */
export const ensureNamespace = async (i18nInstance, namespace, language = i18nInstance.resolvedLanguage || i18nInstance.language) => {
  activeNamespaces.add(namespace);
  await Promise.all(bundlesFor(i18nInstance, normalizeLanguage(language), [namespace]));
};
