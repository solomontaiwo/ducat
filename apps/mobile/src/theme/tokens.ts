export interface ThemePalette {
  background: string;
  card: string;
  secondarySurface: string;
  foreground: string;
  mutedForeground: string;
  border: string;
  primary: string;
  primaryForeground: string;
  hero: string;
  heroEnd: string;
  heroForeground: string;
  heroMuted: string;
  income: string;
  chartExpense: string;
  warning: string;
  destructive: string;
}

export const LIGHT_THEME: ThemePalette = {
  background: "#F5F7FA",
  card: "#FFFFFF",
  secondarySurface: "#EDF0F5",
  foreground: "#141924",
  mutedForeground: "#5D6370",
  border: "#E0E3E9",
  primary: "#2563EB",
  primaryForeground: "#FFFFFF",
  hero: "#1D4ED8",
  heroEnd: "#1E40AF",
  heroForeground: "#FFFFFF",
  heroMuted: "#DBEAFE",
  income: "#0B7A55",
  chartExpense: "#C3C8D2",
  warning: "#D97706",
  destructive: "#C92A2A",
};

export const DARK_THEME: ThemePalette = {
  background: "#0B0E14",
  card: "#141821",
  secondarySurface: "#1E2330",
  foreground: "#ECEFF4",
  mutedForeground: "#9AA1AE",
  border: "#2A303C",
  primary: "#5B93F9",
  primaryForeground: "#0D111A",
  hero: "#192B57",
  heroEnd: "#132042",
  heroForeground: "#F1F5F9",
  heroMuted: "#BFDBFE",
  income: "#3DCD93",
  chartExpense: "#5C6370",
  warning: "#F59E0B",
  destructive: "#EF4444",
};

export const CATEGORY_ICONS: Record<string, string> = {
  supermercato: "cart",
  alimentazione: "restaurant",
  trasporti: "train",
  casa: "home",
  abbonamenti: "repeat",
  shopping: "bag-handle",
  tecnologia: "phone-portrait",
  salute: "heart",
  intrattenimento: "film",
  viaggi: "airplane",
  regali: "gift",
  tasse: "document-text",
  stipendio: "briefcase",
  freelance: "laptop",
  bonus: "star",
  vendite: "pricetag",
  rimborso: "refresh-circle",
  investimenti: "trending-up",
  regalo: "gift",
  altro: "grid",
};
