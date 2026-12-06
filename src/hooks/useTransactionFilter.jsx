import { useMemo, useState } from 'react';
import { transactionComparator } from '../utils/transactionOrder.js';
import { matchesSearch, MIN_SEARCH_LENGTH, prepareSearchNeedle } from '../utils/transactionSearch.js';
import { minorToMajor, parseMoneyToMinor } from '../utils/money.js';

const parseAmountBound = (raw) => {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  try {
    return minorToMajor(parseMoneyToMinor(trimmed, { allowZero: true }));
  } catch {
    return null;
  }
};

/**
 * Filters for the movements list. While a search is active it runs over
 * `searchSource` (the whole history) and ignores the selected month.
 */
export const useTransactionFilter = (
  transactions,
  dateRange,
  { searchSource = null, getCategoryLabel, initialCategory = "all", initialType = "all", searchTerm: controlledSearch, setSearchTerm: setControlledSearch } = {}
) => {
  const [localSearch, setLocalSearch] = useState("");
  const searchTerm = controlledSearch ?? localSearch;
  const setSearchTerm = setControlledSearch ?? setLocalSearch;
  const [selectedCategory, setSelectedCategory] = useState(initialCategory || "all");
  const [selectedType, setSelectedType] = useState(initialType || "all");
  const [sortBy, setSortBy] = useState("date-desc");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");

  const isSearching = searchTerm.trim().length >= MIN_SEARCH_LENGTH;

  const startDate = dateRange?.startDate ?? null;
  const endDate = dateRange?.endDate ?? null;
  const startMs = startDate?.getTime() ?? null;
  const endMs = endDate?.getTime() ?? null;

  const filteredTransactions = useMemo(() => {
    const source = searchTerm.trim() && searchSource ? searchSource : transactions;
    if (!source || source.length === 0) return [];

    const checkRange = !isSearching && (startMs !== null || endMs !== null);
    const min = parseAmountBound(minAmount);
    const max = parseAmountBound(maxAmount);
    const preparedNeedle = searchTerm.trim() ? prepareSearchNeedle(searchTerm) : "";
    const filtered = [];

    for (let i = 0; i < source.length; i += 1) {
      const transaction = source[i];
      if (checkRange) {
        const d = transaction.date;
        if (!d) continue;
        const ms = d instanceof Date ? d.getTime() : new Date(d).getTime();
        if (Number.isNaN(ms)) continue;
        if (startMs !== null && ms < startMs) continue;
        if (endMs !== null && ms > endMs) continue;
      }
      if (selectedCategory !== "all" && transaction.category !== selectedCategory) continue;
      if (selectedType !== "all" && transaction.type !== selectedType) continue;
      if (min !== null && transaction.amount < min) continue;
      if (max !== null && transaction.amount > max) continue;
      if (preparedNeedle && !matchesSearch(transaction, searchTerm, getCategoryLabel, preparedNeedle)) continue;
      filtered.push(transaction);
    }

    if (filtered.length > 1) filtered.sort(transactionComparator(sortBy));
    return filtered;
  }, [transactions, searchSource, isSearching, startMs, endMs, searchTerm, selectedCategory, selectedType, sortBy, minAmount, maxAmount, getCategoryLabel]);

  return {
    filteredTransactions,
    searchTerm,
    setSearchTerm,
    isSearching,
    selectedCategory,
    setSelectedCategory,
    selectedType,
    setSelectedType,
    sortBy,
    setSortBy,
    minAmount,
    setMinAmount,
    maxAmount,
    setMaxAmount,
  };
};
