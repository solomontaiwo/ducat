import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import translationIT from '../locales/it/translation.json';
import { setMoneyLanguage } from './formatCurrency.jsx';
import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES, detectLanguage, normalizeLanguage, persistLanguage } from './language.js';
import { ensureNamespace, loadLanguage } from './loadLanguage.js';

// Italian is bundled with the app: it is the fallback and the most common
// choice. Every other language is a separate chunk, fetched only when it is
// needed, which keeps the initial bundle well under the CI budget.
const resources = {
  it: { translation: translationIT },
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
 * if the language chunk cannot be loaded (the app then starts in Italian).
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
    loadLanguage(i18n, language)
      .then(() => (i18n.resolvedLanguage !== language ? i18n.changeLanguage(language) : undefined))
      .catch(() => {
        // Offline or failed chunk: keep Italian and let the user switch later.
      })
  );
  await Promise.all(tasks);
  return i18n;
};

i18n.on('languageChanged', (language) => {
  syncLanguage(language);
  persistLanguage(language);
});

syncLanguage(i18n.language);

export default i18n;
