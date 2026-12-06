import { format } from "date-fns";
import { dateLocale, datePattern } from "./dateLocale.js";
import { localDateKey } from "./dateUtils.js";
import { DEFAULT_LANGUAGE } from "./language.js";
import { compareTransactions } from "./transactionOrder.js";

const formattedDateCache = new Map();

const relativeDayKeys = () => {
  const now = new Date();
  const todayKey = localDateKey(now);
  now.setDate(now.getDate() - 1);
  return { todayKey, yesterdayKey: localDateKey(now) };
};

const formatCachedDay = (date, dayKey, lang, kind) => {
  const locale = dateLocale(lang);
  const cacheKey = `${kind}|${lang}|${locale?.code || ""}|${dayKey}`;
  let label = formattedDateCache.get(cacheKey);
  if (label === undefined) {
    label = format(date, datePattern(lang, kind), { locale });
    if (formattedDateCache.size > 512) formattedDateCache.clear();
    formattedDateCache.set(cacheKey, label);
  }
  return label;
};

/** "Today", "Yesterday" or a long date in the active language. */
export const formatGroupDate = (date, language, t) => {
  const d = date instanceof Date ? date : new Date(date);
  const lang = language || DEFAULT_LANGUAGE;
  const dayKey = localDateKey(d);
  const { todayKey, yesterdayKey } = relativeDayKeys();
  if (dayKey === todayKey) return t("transactions.today");
  if (dayKey === yesterdayKey) return t("transactions.yesterday");
  return formatCachedDay(d, dayKey, lang, "fullDate");
};

/** Groups by calendar day, newest day first, with a stable order inside each day. */
export const groupTransactionsByDate = (transactions, formatDate) => {
  const groups = new Map();
  for (let i = 0; i < transactions.length; i += 1) {
    const transaction = transactions[i];
    const date = transaction.date;
    const dayKey = transaction.dateKey || localDateKey(date);
    let group = groups.get(dayKey);
    if (!group) {
      group = { date, displayDate: formatDate(date), transactions: [] };
      groups.set(dayKey, group);
    }
    group.transactions.push(transaction);
  }
  const result = Array.from(groups.values());
  for (let i = 0; i < result.length; i += 1) {
    if (result[i].transactions.length > 1) result[i].transactions.sort(compareTransactions);
  }
  return result.sort((first, second) => second.date - first.date);
};

/** Compact date for list rows: "Oggi", "Ieri" or "9 ott". */
export const formatRowDate = (date, language, t) => {
  const d = date instanceof Date ? date : new Date(date);
  const lang = language || DEFAULT_LANGUAGE;
  const dayKey = localDateKey(d);
  const { todayKey, yesterdayKey } = relativeDayKeys();
  if (dayKey === todayKey) return t("transactions.today");
  if (dayKey === yesterdayKey) return t("transactions.yesterday");
  return formatCachedDay(d, dayKey, lang, "shortDay");
};

/** Net movement of a day: income minus expenses, in major units. */
export const groupNetAmount = (transactions) => {
  let sum = 0;
  for (let i = 0; i < transactions.length; i += 1) {
    const item = transactions[i];
    sum += item.type === "income" ? item.amount : -item.amount;
  }
  return sum;
};
