import { normalizeLanguage } from "./language.js";

/** Language of the auth emails (stored as user_metadata.lang): one of the app languages, Italian by default. */
export const toEmailLanguage = (language) => normalizeLanguage(language);
