import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { addMonths, isSameMonth } from "date-fns";
import { usePlanning } from "../context/PlanningProvider.jsx";
import { useAuth } from "../context/AuthProvider.jsx";
import { cycleMonthFor, cycleRange } from "../utils/monthCycle.js";

/**
 * Keeps the selected "month" and exposes its boundaries. A month follows the
 * user's chosen start day (payday), so October may run 27 Sep – 26 Oct.
 * Allows stepping up to 12 months ahead to inspect planned/future movements.
 *
 * With `{ shared: true }` the overview and analytics show the same month:
 * moving to March in one shows March in the other. The choice belongs to the
 * signed-in account and starts over for another one.
 */
const MAX_FUTURE_MONTHS = 12;

let sharedSelection = { owner: null, month: null };
const listeners = new Set();
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getSharedSelection = () => sharedSelection;

const useSelectedMonth = (initialMonth, shared) => {
  const owner = useAuth()?.currentUser?.uid ?? null;
  const [local, setLocal] = useState(initialMonth);
  const snapshot = useSyncExternalStore(subscribe, getSharedSelection, getSharedSelection);
  const setShared = useCallback((update) => {
    const current = sharedSelection.owner === owner ? sharedSelection.month : null;
    const month = typeof update === "function" ? update(current) : update;
    if (month === current && sharedSelection.owner === owner) return;
    sharedSelection = { owner, month };
    listeners.forEach((listener) => listener());
  }, [owner]);
  if (!shared) return [local, setLocal];
  return [snapshot.owner === owner ? snapshot.month : null, setShared];
};

/** Test helper: forgets the month shared by the overview and analytics. */
export const resetSharedMonthForTests = () => {
  sharedSelection = { owner: null, month: null };
  listeners.forEach((listener) => listener());
};

export const useMonthRange = (initialMonth = null, { shared = false } = {}) => {
  const { preferences } = usePlanning();
  const startDay = preferences?.monthStartDay || 1;
  const currentMonth = cycleMonthFor(new Date(), startDay);
  const maxMonth = addMonths(currentMonth, MAX_FUTURE_MONTHS);
  // null = follow the current cycle, so changing the start day moves with it.
  const [selected, setSelected] = useSelectedMonth(
    initialMonth && !isSameMonth(initialMonth, currentMonth) && initialMonth <= maxMonth ? initialMonth : null,
    shared
  );
  const month = selected || currentMonth;

  const goToPrevious = useCallback(() => setSelected((value) => {
    const current = cycleMonthFor(new Date(), startDay);
    const prev = addMonths(value || current, -1);
    return isSameMonth(prev, current) ? null : prev;
  }), [startDay, setSelected]);
  const goToNext = useCallback(() => setSelected((value) => {
    const current = cycleMonthFor(new Date(), startDay);
    const limit = addMonths(current, MAX_FUTURE_MONTHS);
    const next = addMonths(value || current, 1);
    if (next > limit) return value;
    return isSameMonth(next, current) ? null : next;
  }), [startDay, setSelected]);

  const monthKey = month.getTime();
  return useMemo(() => {
    const { startDate, endDate } = cycleRange(month, startDay);
    return {
      month,
      setMonth: setSelected,
      startDate,
      endDate,
      startDay,
      isCurrentMonth: isSameMonth(month, currentMonth),
      canGoNext: month < maxMonth,
      goToPrevious,
      goToNext,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthKey, startDay, goToPrevious, goToNext, setSelected]);
};
