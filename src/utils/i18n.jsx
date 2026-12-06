import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import translationEN from '../locales/en/translation.json';
import { setMoneyLanguage } from './formatCurrency.jsx';
import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES, detectLanguage, normalizeLanguage, persistLanguage } from './language.js';
import { ensureNamespace, switchLanguage, syncActiveNamespaces } from './loadLanguage.js';

// English is bundled with the app: it is the default and fallback language.
// Every other language is a separate chunk, fetched only when it is needed,
// which keeps the initial bundle well under the CI budget.
const resources = {
  en: { translation: translationEN },
};

i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: SUPPORTED_LANGUAGES,
  interpolation: {
    escapeValue: false, // React already escapes by default
  },
});

const syncLanguage = (language) => {
  document.documentElement.lang = normalizeLanguage(language);
  setMoneyLanguage(language);
};

/**
 * Applies the stored/browser language before the first render. Resolves even
 * if the language chunk cannot be loaded (the app then starts in English).
 */
export const ensureLanguage = async () => {
  const language = detectLanguage();
  const tasks = [];
  if (import.meta.env.MODE === 'mobile') {
    tasks.push(ensureNamespace(i18n, 'ios', language).catch(() => {
      // The native bundle can still start with its base translations.
    }));
  }
  tasks.push(
    switchLanguage(i18n, language).catch(async () => {
      // Offline or failed chunk: keep English and make sure any active
      // secondary namespaces are available in English too.
      await syncActiveNamespaces(i18n, DEFAULT_LANGUAGE).catch(() => {});
    })
  );
  await Promise.all(tasks);
  return i18n;
};

i18n.on('languageChanged', (language) => {
  syncLanguage(language);
  persistLanguage(language);
  syncActiveNamespaces(i18n, language).catch(() => {});
});

syncLanguage(i18n.language);

export default i18n;
