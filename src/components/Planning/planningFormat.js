import { format } from "date-fns";
import { dateKeyToDate } from "../../utils/dateUtils.js";
import { dateLocale, datePattern } from "../../utils/dateLocale.js";
import { minorToMajor } from "../../utils/money.js";
import { normalizeLanguage } from "../../utils/language.js";

/** Decimal input value for an amount in minor units, formatted for the active locale. */
export const toAmountInput = (minor, language) => {
  const raw = String(minorToMajor(minor));
  return normalizeLanguage(language) === "en" ? raw : raw.replace(".", ",");
};

/** "9 nov" / "Nov 9". */
export const shortDate = (dateKey, language) =>
  format(dateKeyToDate(dateKey), datePattern(language, "shortDay"), { locale: dateLocale(language) });

/** "oggi", "domani", "tra 3 giorni" or "dal 2 ott" for overdue items. */
export const describeWhen = ({ daysAway, dateKey }, language, t) => {
  if (daysAway < 0) return t("recurring.overdue", { date: shortDate(dateKey, language) });
  if (daysAway === 0) return t("recurring.today");
  if (daysAway === 1) return t("recurring.tomorrow");
  return t("recurring.inDays", { count: daysAway });
};
