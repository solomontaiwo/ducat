const timeOf = (date) => {
  if (date instanceof Date) return date.getTime();
  if (typeof date === "number") return date;
  return new Date(date).getTime();
};

/** Newest first; ties on the same date fall back to a stable ID order. */
export const compareTransactions = (first, second) => {
  const dateDifference = timeOf(second.date) - timeOf(first.date);
  if (dateDifference) return dateDifference;
  const secondId = second.id ? String(second.id) : "";
  const firstId = first.id ? String(first.id) : "";
  if (secondId === firstId) return 0;
  return secondId > firstId ? 1 : -1;
};

const compareAmountDesc = (a, b) => b.amount - a.amount || compareTransactions(a, b);
const compareAmountAsc = (a, b) => a.amount - b.amount || compareTransactions(a, b);

export const transactionComparator = (sortBy) => {
  if (sortBy === "amount-desc") return compareAmountDesc;
  if (sortBy === "amount-asc") return compareAmountAsc;
  return compareTransactions;
};
