import { format } from "date-fns";
import { dateLocale } from "./dateLocale.js";
import { DEFAULT_LANGUAGE } from "./language.js";
import { compareTransactions } from "./transactionOrder.js";

// eslint-disable-next-line no-control-regex -- Fast ASCII check skips expensive NFD normalization for plain text.
const NON_ASCII_RE = /[^\x00-\x7F]/;
const NUMERIC_NEEDLE_RE = /^\d+([.,]\d{0,2})?$/;

const fold = (text = "") => {
  const str = typeof text === "string" ? text : String(text);
  if (!str) return "";
  if (!NON_ASCII_RE.test(str)) return str.toLowerCase();
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    // Letters that do not decompose into a base letter plus an accent.
    .replace(/ł/g, "l");
};

const foldedTxCache = new WeakMap();
const foldedLabelCache = new Map();

const getFoldedLabel = (label) => {
  const str = typeof label === "string" ? label : String(label ?? "");
  let cached = foldedLabelCache.get(str);
  if (cached === undefined) {
    cached = fold(str);
    if (foldedLabelCache.size > 256) foldedLabelCache.clear();
    foldedLabelCache.set(str, cached);
  }
  return cached;
};

const getFoldedTx = (transaction) => {
  let cached = foldedTxCache.get(transaction);
  if (cached && cached.rawDesc === transaction.description && cached.rawCat === transaction.category) {
    return cached;
  }
  cached = {
    rawDesc: transaction.description,
    rawCat: transaction.category,
    desc: fold(transaction.description),
    cat: fold(transaction.category),
  };
  foldedTxCache.set(transaction, cached);
  return cached;
};

/** Minimum length before a search runs across the whole history. */
export const MIN_SEARCH_LENGTH = 2;

export const prepareSearchNeedle = (term) => fold(term).trim();

/**
 * Matches a search term against description, category (key and translated
 * label) and amount. Accent- and case-insensitive; "21" or "21,5" match the
 * amount 21,50.
 */
export const matchesSearch = (transaction, term, getCategoryLabel, preparedNeedle = null) => {
  const needle = preparedNeedle ?? prepareSearchNeedle(term);
  if (!needle) return true;
  const cached = getFoldedTx(transaction);
  if (cached.desc.includes(needle)) return true;
  if (cached.cat.includes(needle)) return true;
  if (getCategoryLabel && getFoldedLabel(getCategoryLabel(transaction.category)).includes(needle)) return true;
  if (NUMERIC_NEEDLE_RE.test(needle) && Number.isFinite(transaction.amount)) {
    const amount = transaction.amount.toFixed(2);
    if (amount.startsWith(needle.replace(",", "."))) return true;
  }
  return false;
};

/** Combines a full-history snapshot with the realtime stream (newer copies win). */
export const mergeTransactions = (base = [], fresh = [], removedIds = new Set()) => {
  if (!fresh.length && !removedIds.size) return base;
  const merged = new Map();
  for (let i = 0; i < base.length; i += 1) merged.set(base[i].id, base[i]);
  for (let i = 0; i < fresh.length; i += 1) merged.set(fresh[i].id, fresh[i]);
  removedIds.forEach((id) => merged.delete(id));
  return Array.from(merged.values());
};

/** Groups by calendar month, newest first, with the net amount of each month. */
export const groupTransactionsByMonth = (transactions, language = DEFAULT_LANGUAGE) => {
  const locale = dateLocale(language);
  const groups = new Map();
  for (let i = 0; i < transactions.length; i += 1) {
    const transaction = transactions[i];
    const d = transaction.date;
    const year = d.getFullYear();
    const month = d.getMonth();
    const key = year * 12 + month;
    let group = groups.get(key);
    if (!group) {
      const monthStart = new Date(year, month, 1);
      const label = format(monthStart, "LLLL yyyy", { locale });
      group = {
        date: monthStart,
        displayDate: label.charAt(0).toUpperCase() + label.slice(1),
        transactions: [],
      };
      groups.set(key, group);
    }
    group.transactions.push(transaction);
  }
  const result = Array.from(groups.values());
  for (let i = 0; i < result.length; i += 1) {
    if (result[i].transactions.length > 1) result[i].transactions.sort(compareTransactions);
  }
  return result.sort((first, second) => second.date - first.date);
};
