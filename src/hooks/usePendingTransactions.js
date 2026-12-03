import { useCallback, useMemo } from "react";
import { minorToMajor } from "../utils/money.js";
import { dateKeyToDate } from "../utils/dateUtils.js";

const loadOfflineQueue = () => import("../utils/offlineQueue.js");

export const usePendingTransactions = (serverTransactions, pendingTransactions, pendingMutations) => {
  // Apply queued offline updates/deletes to server rows before merging queued adds.
  const effectiveServerTransactions = useMemo(() => {
    if (!pendingMutations.length) return serverTransactions;
    const deleted = new Set();
    const updates = new Map();
    for (const item of pendingMutations) {
      if (item.op === "delete") deleted.add(item.id);
      else if (item.op === "update") updates.set(item.id, item.patch);
    }
    return serverTransactions.flatMap((row) => {
      if (deleted.has(row.id)) return [];
      const patch = updates.get(row.id);
      if (!patch) return [row];
      const nextMinor = patch.amountMinor ?? row.amountMinor;
      const nextDate = patch.dateKey ? dateKeyToDate(patch.dateKey) : row.date;
      return [{ ...row, ...patch, date: nextDate, amountMinor: nextMinor, amount: minorToMajor(nextMinor), pendingSync: true }];
    });
  }, [pendingMutations, serverTransactions]);

  // Merge optimistic pending offline items ahead of server rows, deduplicating by id.
  const transactions = useMemo(() => {
    if (!pendingTransactions.length) return effectiveServerTransactions;
    const seen = new Set(effectiveServerTransactions.map((item) => item.id));
    const extras = pendingTransactions.filter((item) => !seen.has(item.id));
    return extras.length ? [...extras, ...effectiveServerTransactions] : effectiveServerTransactions;
  }, [pendingTransactions, effectiveServerTransactions]);

  const withPending = useCallback(async (remote, options) => {
    if (!pendingTransactions.length && !pendingMutations.length) return remote;
    const { applyOfflineMutations, mergePendingTransactions } = await loadOfflineQueue();
    const mutated = applyOfflineMutations(remote, pendingMutations);
    return mergePendingTransactions(mutated, pendingTransactions, options);
  }, [pendingTransactions, pendingMutations]);

  return { effectiveServerTransactions, transactions, withPending };
};
