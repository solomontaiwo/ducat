export type MovementType = "expense" | "income";

export type Frequency = "weekly" | "monthly" | "yearly";

export type RuleMode = "confirm" | "auto";

export type AppTheme = "system" | "light" | "dark";

export type SupportedLanguage =
  | "en"
  | "it"
  | "es"
  | "fr"
  | "de"
  | "pt"
  | "nl"
  | "pl"
  | "sv"
  | "ro";

export const SUPPORTED_LANGUAGES: ReadonlyArray<{ code: SupportedLanguage; nativeName: string }> = [
  { code: "it", nativeName: "Italiano" },
  { code: "en", nativeName: "English" },
  { code: "es", nativeName: "Español" },
  { code: "fr", nativeName: "Français" },
  { code: "de", nativeName: "Deutsch" },
  { code: "pt", nativeName: "Português" },
  { code: "nl", nativeName: "Nederlands" },
  { code: "pl", nativeName: "Polski" },
  { code: "sv", nativeName: "Svenska" },
  { code: "ro", nativeName: "Română" },
];

export const SUPPORTED_CURRENCIES: readonly string[] = [
  "EUR", "USD", "GBP", "CHF", "PLN", "SEK", "RON", "BRL", "CAD", "AUD", "JPY", "NZD",
];

export interface CategoryDefinition {
  readonly id: string;
  readonly type: MovementType | null;
  readonly icon: string;
}

export const CATEGORIES: readonly CategoryDefinition[] = [
  { id: "supermercato", type: "expense", icon: "cart" },
  { id: "alimentazione", type: "expense", icon: "utensils" },
  { id: "trasporti", type: "expense", icon: "train" },
  { id: "casa", type: "expense", icon: "home" },
  { id: "abbonamenti", type: "expense", icon: "repeat" },
  { id: "shopping", type: "expense", icon: "bag" },
  { id: "tecnologia", type: "expense", icon: "smartphone" },
  { id: "salute", type: "expense", icon: "heart" },
  { id: "intrattenimento", type: "expense", icon: "film" },
  { id: "viaggi", type: "expense", icon: "plane" },
  { id: "regali", type: "expense", icon: "gift" },
  { id: "tasse", type: "expense", icon: "file-text" },
  { id: "stipendio", type: "income", icon: "briefcase" },
  { id: "freelance", type: "income", icon: "laptop" },
  { id: "bonus", type: "income", icon: "star" },
  { id: "vendite", type: "income", icon: "tag" },
  { id: "rimborso", type: "income", icon: "rotate-ccw" },
  { id: "investimenti", type: "income", icon: "trending-up" },
  { id: "regalo", type: "income", icon: "gift" },
  { id: "altro", type: null, icon: "grid" },
];

export function categoriesForType(
  type: MovementType,
  preferences?: Pick<LedgerPreferences, "hiddenCategories" | "expenseOrder" | "incomeOrder">,
  includeHidden = false,
): CategoryDefinition[] {
  const supported = CATEGORIES.filter((cat) => cat.type === null || cat.type === type);
  const order = type === "expense" ? preferences?.expenseOrder ?? [] : preferences?.incomeOrder ?? [];
  const rank = new Map(order.map((id, idx) => [id, idx]));
  const sorted = [...supported].sort((a, b) => {
    const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b);
  });
  if (includeHidden || !preferences?.hiddenCategories.length) return sorted;
  const hidden = new Set(preferences.hiddenCategories);
  const visible = sorted.filter((cat) => !hidden.has(cat.id));
  return visible.length > 0 ? visible : sorted;
}

export interface Movement {
  id: string;
  type: MovementType;
  amountMinor: number;
  description: string;
  dateKey: string; // YYYY-MM-DD
  category: string;
  currency: string;
}

export interface RecurringRule {
  id: string;
  type: MovementType;
  amountMinor: number;
  description: string;
  category: string;
  currency: string;
  anchorDateKey: string; // YYYY-MM-DD
  frequency: Frequency;
  mode: RuleMode;
  nextIndex: number;
  paused: boolean;
}

export interface LedgerPreferences {
  monthStartDay: number;
  defaultType: "last" | "expense" | "income";
  defaultCategory: string | null;
  quickAmounts: number[];
  hiddenCategories: string[];
  expenseOrder: string[];
  incomeOrder: string[];
  lastBackupAt: number | null;
}

export const DEFAULT_PREFERENCES: LedgerPreferences = {
  monthStartDay: 1,
  defaultType: "last",
  defaultCategory: null,
  quickAmounts: [5, 10, 20, 50, 100],
  hiddenCategories: [],
  expenseOrder: [],
  incomeOrder: [],
  lastBackupAt: null,
};

export interface Ledger {
  currency: string;
  movements: Movement[];
  recurring: RecurringRule[];
  budgets: Record<string, number>;
  preferences: LedgerPreferences;
  owner: string;
}

export interface Totals {
  income: number;
  expenses: number;
  balance: number;
}

export interface Projection {
  income: number;
  expenses: number;
  balance: number;
  fixedExpenses: number;
  scheduledExpenses: number;
  variableExpenses: number;
}

export interface MovementFilters {
  type?: MovementType | null;
  category?: string | null;
  from?: string | null;
  to?: string | null;
  minAmount?: number | null;
  maxAmount?: number | null;
  sort?: "date_desc" | "amount_desc" | "amount_asc";
}

export interface CloudUser {
  uid: string;
  email: string;
  verified: boolean;
  name: string;
}

export interface CloudSession {
  access: string;
  refresh: string;
  expiresAt: number;
  user: CloudUser;
}

export interface VaultKeysEnvelope {
  v: 1 | 2;
  recovery: string;
  id?: string;
  salt?: string;
  password?: string;
}

export interface VaultAccount {
  keys: VaultKeysEnvelope;
  active: boolean;
  revision: number;
}

export interface ReceiptFields {
  amountMinor: number | null;
  dateKey: string | null;
  description: string | null;
}
