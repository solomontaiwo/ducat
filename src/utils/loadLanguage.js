import { registerDateLocale } from "./dateLocale.js";
import { normalizeLanguage } from "./language.js";

// English is bundled with the app (see i18n.jsx). Every other language, and
// every secondary namespace, is a separate chunk fetched only when needed,
// which keeps the initial bundle well under the CI budget.
const translations = import.meta.glob(["../locales/*/translation.json", "!../locales/en/translation.json"], { import: "default" });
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
// "ios", "onboarding"): they follow the language when the user switches it.
const activeNamespaces = new Set();

// Languages currently being loaded or switched to, ref-counted per i18n
// instance so concurrent `ensureNamespace()` calls (e.g. from preloaded route
// chunks racing with boot `ensureLanguage()`) load the target language too.
const pendingLanguages = new WeakMap();
const inflightBundles = new WeakMap();

const pendingMapFor = (i18nInstance) => {
  let map = pendingLanguages.get(i18nInstance);
  if (!map) {
    map = new Map();
    pendingLanguages.set(i18nInstance, map);
  }
  return map;
};

const trackPending = (i18nInstance, code) => {
  const map = pendingMapFor(i18nInstance);
  map.set(code, (map.get(code) || 0) + 1);
  return () => {
    const next = (map.get(code) || 0) - 1;
    if (next <= 0) map.delete(code);
    else map.set(code, next);
  };
};

const inflightMapFor = (i18nInstance) => {
  let map = inflightBundles.get(i18nInstance);
  if (!map) {
    map = new Map();
    inflightBundles.set(i18nInstance, map);
  }
  return map;
};

const loaderFor = (language, namespace) => (
  namespace === "translation"
    ? translations[`../locales/${language}/translation.json`]
    : namespaces[`../locales/${language}/${namespace}.json`]
);

const addBundle = (i18nInstance, language, namespace) => {
  const load = loaderFor(language, namespace);
  if (!load || i18nInstance.hasResourceBundle(language, namespace)) return Promise.resolve();
  const key = `${language}:${namespace}`;
  const inflight = inflightMapFor(i18nInstance);
  if (inflight.has(key)) return inflight.get(key);
  const task = Promise.resolve()
    .then(() => load())
    .then((bundle) => {
      if (!i18nInstance.hasResourceBundle(language, namespace)) {
        i18nInstance.addResourceBundle(language, namespace, bundle, true, true);
      }
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, task);
  return task;
};

const addDateLocale = async (language) => {
  const load = dateLocales[language];
  if (load) registerDateLocale(language, (await load())[language]);
};

/**
 * Loads every active secondary namespace (and optionally `translation`) for
 * `language`, looping in case a concurrent `ensureNamespace()` adds another
 * namespace while chunks are in flight.
 */
export const syncActiveNamespaces = async (i18nInstance, language, { includeTranslation = false } = {}) => {
  const code = normalizeLanguage(language);
  const attempted = new Set();
  for (;;) {
    const names = includeTranslation ? ["translation", ...activeNamespaces] : [...activeNamespaces];
    const missing = names.filter((ns) => !attempted.has(ns));
    if (!missing.length) break;
    missing.forEach((ns) => attempted.add(ns));
    await Promise.all(missing.map((ns) => addBundle(i18nInstance, code, ns)));
  }
};

/**
 * Makes a language ready: its translations, the secondary namespaces already
 * in use and its date-fns locale. Safe to call repeatedly or concurrently with
 * `ensureNamespace()`.
 */
export const loadLanguage = async (i18nInstance, language) => {
  const code = normalizeLanguage(language);
  const release = trackPending(i18nInstance, code);
  try {
    await Promise.all([
      syncActiveNamespaces(i18nInstance, code, { includeTranslation: true }),
      addDateLocale(code),
    ]);
  } finally {
    release();
  }
};

/**
 * Loads a language and switches i18next to it atomically with respect to
 * concurrent `ensureNamespace()` calls (no window where a namespace only loads
 * for the previous language).
 */
export const switchLanguage = async (i18nInstance, language) => {
  const code = normalizeLanguage(language);
  const release = trackPending(i18nInstance, code);
  try {
    await loadLanguage(i18nInstance, code);
    if (normalizeLanguage(i18nInstance.resolvedLanguage || i18nInstance.language) !== code) {
      await i18nInstance.changeLanguage(code);
    }
    await syncActiveNamespaces(i18nInstance, code);
  } finally {
    release();
  }
};

/**
 * Loads a secondary namespace for the target/current (or specified) language
 * and keeps it in step with later or concurrent language changes.
 */
export const ensureNamespace = async (i18nInstance, namespace, language) => {
  activeNamespaces.add(namespace);
  if (language !== undefined) {
    await addBundle(i18nInstance, normalizeLanguage(language), namespace);
    return;
  }
  const attempted = new Set();
  for (;;) {
    const pending = [...pendingMapFor(i18nInstance).keys()];
    const current = normalizeLanguage(i18nInstance.resolvedLanguage || i18nInstance.language);
    const targets = pending.length ? pending : [current];
    const missing = targets.filter((code) => !attempted.has(code));
    if (!missing.length) break;
    missing.forEach((code) => attempted.add(code));
    await Promise.all(missing.map((code) => addBundle(i18nInstance, code, namespace)));
  }
};
