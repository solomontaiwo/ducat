import { format } from "date-fns";
import { dateLocale, datePattern, withoutMonthDot } from "./dateLocale.js";

/** "Ottobre 2026" / "Ott 2026", capitalised, in the active language. */
export const formatMonthLabel = (month, language, short = false) => {
  const label = format(month, short ? "MMM yyyy" : "MMMM yyyy", { locale: dateLocale(language) });
  return label.charAt(0).toUpperCase() + label.slice(1);
};

/** "27 set – 26 ott" / "Sep 27 – Oct 26". */
export const formatCycleRange = (startDate, endDate, language) => {
  const locale = dateLocale(language);
  const pattern = datePattern(language, "shortDay");
  return `${withoutMonthDot(format(startDate, pattern, { locale }))} – ${withoutMonthDot(format(endDate, pattern, { locale }))}`;
};
