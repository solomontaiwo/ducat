import type { SupportedLanguage } from "@ducat/core";

export interface MobileStrings {
  dashboard: string;
  transactions: string;
  plan: string;
  insights: string;
  settings: string;
  income: string;
  expense: string;
  balance: string;
  forecast: string;
  recentTransactions: string;
  emptyTransactions: string;
  noSearchResults: string;
  searchPlaceholder: string;
  addTransaction: string;
  editTransaction: string;
  amount: string;
  description: string;
  category: string;
  date: string;
  save: string;
  cancel: string;
  delete: string;
  undo: string;
  deletedNotice: string;
  localBadge: string;
  onboardingTitle: string;
  onboardingIntro: string;
  onboardingPrivacyTitle: string;
  onboardingPrivacyBody: string;
  onboardingReadyTitle: string;
  onboardingLocalNote: string;
  onboardingStart: string;
  onboardingContinue: string;
  onboardingLocal: string;
  signIn: string;
  createAccount: string;
  signOut: string;
  email: string;
  password: string;
  name: string;
  forgotPassword: string;
  vaultSetup: string;
  vaultUnlock: string;
  recoveryCode: string;
  passphrase: string;
  approveDevice: string;
  requestPairing: string;
  syncNow: string;
  pendingSync: string;
  recurring: string;
  recurringEmpty: string;
  recurringNew: string;
  recurringRecord: string;
  recurringSkip: string;
  recurringPause: string;
  recurringResume: string;
  budgets: string;
  budgetEdit: string;
  budgetSuggestions: string;
  insightsMonth: string;
  insightsYear: string;
  insightsTrend: string;
  insightsCategories: string;
  insightsDailyAvg: string;
  exportCsv: string;
  importCsv: string;
  fullBackup: string;
  restoreBackup: string;
  currency: string;
  monthStart: string;
  appearance: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  language: string;
  hideAmounts: string;
  biometricLock: string;
  protectionCode: string;
  unlock: string;
  wrongCode: string;
  reminders: string;
  privacyPolicy: string;
  termsOfUse: string;
  categories: Record<string, string>;
}

const EN: MobileStrings = {
  dashboard: "Overview",
  transactions: "Transactions",
  plan: "Plan",
  insights: "Insights",
  settings: "Settings",
  income: "Income",
  expense: "Expense",
  balance: "Monthly balance",
  forecast: "End-of-month forecast",
  recentTransactions: "Recent transactions",
  emptyTransactions: "No transactions yet. Add one to see your summary here.",
  noSearchResults: "No transactions found",
  searchPlaceholder: "Search description, category or amount",
  addTransaction: "New transaction",
  editTransaction: "Edit transaction",
  amount: "Amount",
  description: "Description",
  category: "Category",
  date: "Date",
  save: "Save",
  cancel: "Cancel",
  delete: "Delete",
  undo: "Undo",
  deletedNotice: "Transaction deleted",
  localBadge: "On this device only",
  onboardingTitle: "Your money, finally clear.",
  onboardingIntro: "Log expenses in seconds, track your month from payday to payday, automate recurring bills and see what’s left to spend.",
  onboardingPrivacyTitle: "Readable only by you",
  onboardingPrivacyBody: "With the encrypted archive, Ducat encrypts your movements on your device before syncing them.",
  onboardingReadyTitle: "Choose how to start",
  onboardingLocalNote: "All your data stays locally on this device, starting completely empty.",
  onboardingStart: "Let’s start",
  onboardingContinue: "Continue",
  onboardingLocal: "Continue without an account",
  signIn: "Sign in",
  createAccount: "Create account",
  signOut: "Sign out",
  email: "Email",
  password: "Password",
  name: "Name",
  forgotPassword: "Reset password",
  vaultSetup: "Protect your archive",
  vaultUnlock: "Unlock archive",
  recoveryCode: "Recovery code",
  passphrase: "Passphrase",
  approveDevice: "Approve a device",
  requestPairing: "Approve from another device",
  syncNow: "Sync now",
  pendingSync: "Queued",
  recurring: "Recurring",
  recurringEmpty: "No recurring movements.",
  recurringNew: "Add recurring",
  recurringRecord: "Record",
  recurringSkip: "Skip",
  recurringPause: "Pause",
  recurringResume: "Resume",
  budgets: "Monthly budgets",
  budgetEdit: "Edit limits",
  budgetSuggestions: "Use suggestions",
  insightsMonth: "Month",
  insightsYear: "Year",
  insightsTrend: "Last 6 months",
  insightsCategories: "By category",
  insightsDailyAvg: "Average daily spending",
  exportCsv: "Export CSV",
  importCsv: "Import CSV",
  fullBackup: "Full backup",
  restoreBackup: "Restore backup",
  currency: "Currency",
  monthStart: "Start of the month",
  appearance: "Appearance",
  themeSystem: "System",
  themeLight: "Light",
  themeDark: "Dark",
  language: "Language",
  hideAmounts: "Hide amounts",
  biometricLock: "Biometric lock",
  protectionCode: "Protection code",
  unlock: "Unlock",
  wrongCode: "Wrong code.",
  reminders: "Recurring reminders",
  privacyPolicy: "Privacy policy",
  termsOfUse: "Terms of use",
  categories: {
    supermercato: "Groceries",
    alimentazione: "Eating out",
    trasporti: "Transportation",
    casa: "Home & bills",
    abbonamenti: "Subscriptions",
    shopping: "Shopping",
    tecnologia: "Technology",
    salute: "Health",
    intrattenimento: "Entertainment",
    viaggi: "Travel",
    regali: "Gifts",
    tasse: "Taxes & fees",
    stipendio: "Salary",
    freelance: "Freelance",
    bonus: "Bonus",
    vendite: "Sales",
    rimborso: "Refund",
    investimenti: "Investments",
    regalo: "Gift",
    altro: "Other",
  },
};

const IT: MobileStrings = {
  dashboard: "Panoramica",
  transactions: "Movimenti",
  plan: "Piano",
  insights: "Analisi",
  settings: "Impostazioni",
  income: "Entrata",
  expense: "Uscita",
  balance: "Saldo del mese",
  forecast: "Previsione di fine mese",
  recentTransactions: "Ultimi movimenti",
  emptyTransactions: "Nessun movimento. Aggiungine uno per vedere il riepilogo qui.",
  noSearchResults: "Nessun movimento trovato",
  searchPlaceholder: "Cerca descrizione, categoria o importo",
  addTransaction: "Nuovo movimento",
  editTransaction: "Modifica movimento",
  amount: "Importo",
  description: "Descrizione",
  category: "Categoria",
  date: "Data",
  save: "Salva",
  cancel: "Annulla",
  delete: "Elimina",
  undo: "Annulla",
  deletedNotice: "Movimento eliminato",
  localBadge: "Solo su questo dispositivo",
  onboardingTitle: "I tuoi soldi, finalmente chiari.",
  onboardingIntro: "Registra le spese in un attimo, segui il mese da stipendio a stipendio, automatizza le ricorrenze e vedi cosa ti resta.",
  onboardingPrivacyTitle: "Leggibile solo da te",
  onboardingPrivacyBody: "Con l’archivio cifrato, Ducat cifra i tuoi movimenti sul dispositivo prima di sincronizzarli.",
  onboardingReadyTitle: "Scegli come iniziare",
  onboardingLocalNote: "Tutti i dati restano in locale su questo dispositivo, partendo da zero.",
  onboardingStart: "Iniziamo",
  onboardingContinue: "Continua",
  onboardingLocal: "Continua senza account",
  signIn: "Accedi",
  createAccount: "Crea account",
  signOut: "Esci",
  email: "Email",
  password: "Password",
  name: "Nome",
  forgotPassword: "Recupera password",
  vaultSetup: "Proteggi il tuo archivio",
  vaultUnlock: "Sblocca archivio",
  recoveryCode: "Codice di recupero",
  passphrase: "Frase di accesso",
  approveDevice: "Approva un dispositivo",
  requestPairing: "Approva da un altro dispositivo",
  syncNow: "Sincronizza ora",
  pendingSync: "In coda",
  recurring: "Ricorrenti",
  recurringEmpty: "Nessun movimento ricorrente.",
  recurringNew: "Nuova ricorrenza",
  recurringRecord: "Registra",
  recurringSkip: "Salta",
  recurringPause: "Metti in pausa",
  recurringResume: "Riprendi",
  budgets: "Budget mensili",
  budgetEdit: "Modifica limiti",
  budgetSuggestions: "Usa suggerimenti",
  insightsMonth: "Mese",
  insightsYear: "Anno",
  insightsTrend: "Ultimi 6 mesi",
  insightsCategories: "Per categoria",
  insightsDailyAvg: "Spesa media giornaliera",
  exportCsv: "Esporta CSV",
  importCsv: "Importa CSV",
  fullBackup: "Backup completo",
  restoreBackup: "Ripristina backup",
  currency: "Valuta",
  monthStart: "Inizio del mese",
  appearance: "Aspetto",
  themeSystem: "Sistema",
  themeLight: "Chiaro",
  themeDark: "Scuro",
  language: "Lingua",
  hideAmounts: "Nascondi importi",
  biometricLock: "Blocco biometrico",
  protectionCode: "Codice di protezione",
  unlock: "Sblocca",
  wrongCode: "Codice errato.",
  reminders: "Promemoria ricorrenze",
  privacyPolicy: "Informativa privacy",
  termsOfUse: "Termini d’uso",
  categories: {
    supermercato: "Supermercato",
    alimentazione: "Ristoranti e bar",
    trasporti: "Trasporti",
    casa: "Casa e bollette",
    abbonamenti: "Abbonamenti",
    shopping: "Shopping",
    tecnologia: "Tecnologia",
    salute: "Salute",
    intrattenimento: "Intrattenimento",
    viaggi: "Viaggi",
    regali: "Regali",
    tasse: "Tasse e imposte",
    stipendio: "Stipendio",
    freelance: "Freelance",
    bonus: "Bonus",
    vendite: "Vendite",
    rimborso: "Rimborso",
    investimenti: "Investimenti",
    regalo: "Regalo",
    altro: "Altro",
  },
};

const DICTIONARIES: Partial<Record<SupportedLanguage, MobileStrings>> = {
  en: EN,
  it: IT,
};

export function getStrings(language: SupportedLanguage | ""): MobileStrings {
  if (language && DICTIONARIES[language]) return DICTIONARIES[language]!;
  return EN;
}

export function resolveLocaleTag(language: SupportedLanguage | ""): string {
  return language || "en-US";
}
