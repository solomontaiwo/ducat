/**
 * One fixed colour per category, wherever categories are drawn (cash flow,
 * "Where your money goes", the shared image). The colour follows the category
 * and never its rank, so it stays the same from one month to the next.
 *
 * Plain hex values rather than CSS variables: the shared image is painted on a
 * canvas. They work on both themes, always next to the category's name.
 */
const EXPENSE_COLORS = {
  supermercato: "#dda10a",
  alimentazione: "#ee7631",
  trasporti: "#7a68f2",
  casa: "#2f9fe8",
  abbonamenti: "#8fb52b",
  shopping: "#e4559b",
  tecnologia: "#4a55c7",
  regali: "#c63fc0",
  salute: "#e5525f",
  intrattenimento: "#a45be0",
  viaggi: "#12b0a0",
  tasse: "#a9714b",
};

const INCOME_COLORS = {
  stipendio: "#12a06f",
  freelance: "#0ea5b7",
  bonus: "#7cb518",
  vendite: "#c98a1b",
  rimborso: "#4f8ff7",
  investimenti: "#7a68f2",
  regalo: "#e4559b",
};

export const OTHER_COLOR = "#8a93a5";
export const LEFT_COLOR = "#12a06f";
export const OVERSPENT_COLOR = "#d97706";
export const FLOW_HUB_COLOR = "#2f62ea";

export const categoryColor = (category, type = "expense") => (
  (type === "income" ? INCOME_COLORS : EXPENSE_COLORS)[category] || OTHER_COLOR
);
