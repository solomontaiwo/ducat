import { format, isToday, isYesterday } from "date-fns";
import { dateLocale, datePattern } from "./dateLocale.js";
import { DEFAULT_LANGUAGE } from "./language.js";
import { compareTransactions } from "./transactionOrder.js";

/** "Today", "Yesterday" or a long date in the active language. */
export const formatGroupDate = (date, language, t) => {
  const lang = language || DEFAULT_LANGUAGE;
  if (isToday(date)) return t("transactions.today");
  if (isYesterday(date)) return t("transactions.yesterday");
  return format(date, datePattern(lang, "fullDate"), { locale: dateLocale(lang) });
};

/** Groups by calendar day, newest day first, with a stable order inside each day. */
export const groupTransactionsByDate = (transactions, formatDate) => {
  const groups = {};
  transactions.forEach((transaction) => {
    const date = transaction.date;
    const dayKey = format(date, "yyyy-MM-dd");
    if (!groups[dayKey]) groups[dayKey] = { date, displayDate: formatDate(date), transactions: [] };
    groups[dayKey].transactions.push(transaction);
  });
  return Object.values(groups)
    .map((group) => ({ ...group, transactions: group.transactions.sort(compareTransactions) }))
    .sort((first, second) => second.date - first.date);
};

/** Compact date for list rows: "Oggi", "Ieri" or "9 ott". */
export const formatRowDate = (date, language, t) => {
  if (isToday(date)) return t("transactions.today");
  if (isYesterday(date)) return t("transactions.yesterday");
  return format(date, datePattern(language, "shortDay"), { locale: dateLocale(language) });
};

/** Net movement of a day: income minus expenses, in major units. */
export const groupNetAmount = (transactions) =>
  transactions.reduce((sum, item) => sum + (item.type === "income" ? item.amount : -item.amount), 0);
