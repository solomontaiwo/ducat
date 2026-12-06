import type { Frequency, Ledger, Movement, MovementFilters, Projection, RecurringRule, Totals } from "./types.js";

export interface YearMonth {
  year: number;
  month: number; // 1..12
}

export function todayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidDateKey(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12) return false;
  return d >= 1 && d <= daysInMonth(y, m);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parseDateKey(key: string): { year: number; month: number; day: number } {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return { year: y, month: m, day: d };
}

export function formatDateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addDays(dateKey: string, delta: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  return formatDateKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonths(ym: YearMonth, delta: number): YearMonth {
  const total = ym.year * 12 + (ym.month - 1) + delta;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  return { year, month };
}

export function shiftDate(anchor: string, frequency: Frequency, steps: number): string {
  if (steps === 0) return anchor;
  if (frequency === "weekly") return addDays(anchor, steps * 7);
  const { year, month, day } = parseDateKey(anchor);
  const target = addMonths({ year, month }, frequency === "monthly" ? steps : steps * 12);
  const clampedDay = Math.min(day, daysInMonth(target.year, target.month));
  return formatDateKey(target.year, target.month, clampedDay);
}

export function daysBetween(startKey: string, endKey: string): number {
  const a = parseDateKey(startKey);
  const b = parseDateKey(endKey);
  const t1 = Date.UTC(a.year, a.month - 1, a.day);
  const t2 = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((t2 - t1) / 86_400_000);
}

export function ruleNextDate(rule: RecurringRule): string {
  return shiftDate(rule.anchorDateKey, rule.frequency, rule.nextIndex);
}

export function resumeRule(rule: RecurringRule, today: string): RecurringRule {
  let index = rule.nextIndex;
  while (index < 10_000 && shiftDate(rule.anchorDateKey, rule.frequency, index) < today) {
    index += 1;
  }
  return { ...rule, nextIndex: index, paused: false };
}

export function cycleMonth(dateKey: string, startDay: number): YearMonth {
  const { year, month, day } = parseDateKey(dateKey);
  if (startDay > 1 && day >= Math.min(startDay, daysInMonth(year, month))) {
    return addMonths({ year, month }, 1);
  }
  return { year, month };
}

export function cycleRange(month: YearMonth, startDay: number): { start: string; end: string } {
  if (startDay <= 1) {
    return {
      start: formatDateKey(month.year, month.month, 1),
      end: formatDateKey(month.year, month.month, daysInMonth(month.year, month.month)),
    };
  }
  const prev = addMonths(month, -1);
  const start = formatDateKey(prev.year, prev.month, Math.min(startDay, daysInMonth(prev.year, prev.month)));
  const endAnchor = formatDateKey(month.year, month.month, Math.min(startDay, daysInMonth(month.year, month.month)));
  return { start, end: addDays(endAnchor, -1) };
}

export function registerOccurrence(
  ledger: Ledger,
  ruleId: string,
  index: number,
  overrideAmountMinor?: number,
): Ledger {
  const rule = ledger.recurring.find((r) => r.id === ruleId);
  if (!rule || rule.paused || index !== rule.nextIndex || index >= 10_000) return ledger;
  const dateKey = ruleNextDate(rule);
  const id = `${ledger.owner}_rec-${rule.id}-${dateKey}`;
  const exists = ledger.movements.some((m) => m.id === id);
  const movements = exists
    ? ledger.movements
    : [
        ...ledger.movements,
        {
          id,
          type: rule.type,
          amountMinor: overrideAmountMinor ?? rule.amountMinor,
          description: rule.description,
          dateKey,
          category: rule.category,
          currency: rule.currency,
        },
      ];
  return {
    ...ledger,
    movements,
    recurring: ledger.recurring.map((r) => (r.id === ruleId ? { ...r, nextIndex: index + 1 } : r)),
  };
}

export function catchUpRecurring(ledger: Ledger, today: string): Ledger {
  let updated = ledger;
  for (const rule of ledger.recurring) {
    if (rule.mode !== "auto" || rule.paused) continue;
    const stop = Math.min(10_000, rule.nextIndex + 24);
    for (let index = rule.nextIndex; index < stop; index += 1) {
      if (shiftDate(rule.anchorDateKey, rule.frequency, index) > today) break;
      updated = registerOccurrence(updated, rule.id, index);
    }
  }
  return updated;
}

export function computeTotals(movements: readonly Movement[]): Totals {
  let income = 0;
  let expenses = 0;
  for (const m of movements) {
    if (m.type === "income") income += m.amountMinor;
    else expenses += m.amountMinor;
  }
  return { income, expenses, balance: income - expenses };
}

export function projectMonthEnd(
  ledger: Ledger,
  period: { start: string; end: string },
  today: string,
): Projection | null {
  if (today < period.start || today >= period.end) return null;
  const elapsed = daysBetween(period.start, today) + 1;
  const remaining = daysBetween(today, period.end);
  if (elapsed < 2) return null;

  const inPeriod = ledger.movements.filter((m) => m.dateKey >= period.start && m.dateKey <= period.end);
  const past = inPeriod.filter((m) => m.dateKey <= today);
  const future = inPeriod.filter((m) => m.dateKey > today);
  if (past.length === 0 && future.length === 0 && ledger.recurring.length === 0) return null;

  const active = ledger.recurring.filter((r) => !r.paused);
  const fixed: Movement[] = [];
  const scheduled = new Map(future.map((m) => [m.id, m]));

  for (const rule of active) {
    const first = resumeRule(rule, today).nextIndex;
    const limit = Math.min(10_000, first + 12);
    for (let idx = first; idx < limit; idx += 1) {
      const dateKey = shiftDate(rule.anchorDateKey, rule.frequency, idx);
      if (dateKey > period.end) break;
      if (dateKey <= today) continue;
      const id = `${ledger.owner}_rec-${rule.id}-${dateKey}`;
      const existing = scheduled.get(id);
      if (existing) {
        scheduled.delete(id);
        fixed.push(existing);
      } else {
        fixed.push({
          id,
          type: rule.type,
          amountMinor: rule.amountMinor,
          description: rule.description,
          dateKey,
          category: rule.category,
          currency: rule.currency,
        });
      }
    }
  }

  const variablePast = past.filter((row) => {
    if (row.type !== "expense" || row.id.includes("rec-")) return false;
    return !active.some(
      (rule) =>
        rule.type === "expense" &&
        rule.category === row.category &&
        (rule.amountMinor === row.amountMinor ||
          rule.description.trim().toLowerCase() === row.description.trim().toLowerCase()),
    );
  });

  const variable = computeTotals(variablePast).expenses;
  const variableRemaining = Math.round((variable * remaining) / elapsed);
  const existingTotals = computeTotals(past);
  const fixedTotals = computeTotals(fixed);
  const scheduledTotals = computeTotals(Array.from(scheduled.values()));

  const income = existingTotals.income + fixedTotals.income + scheduledTotals.income;
  const expenses = existingTotals.expenses + fixedTotals.expenses + scheduledTotals.expenses + variableRemaining;
  return {
    income,
    expenses,
    balance: income - expenses,
    fixedExpenses: fixedTotals.expenses,
    scheduledExpenses: scheduledTotals.expenses,
    variableExpenses: variableRemaining,
  };
}

export function searchKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "");
}

export function filterMovements(
  movements: readonly Movement[],
  query: string,
  filters: MovementFilters = {},
  categoryLabel?: (id: string) => string,
): Movement[] {
  const q = searchKey(query);
  const filtered = movements.filter((row) => {
    if (filters.type && row.type !== filters.type) return false;
    if (filters.category && row.category !== filters.category) return false;
    if (filters.from && row.dateKey < filters.from) return false;
    if (filters.to && row.dateKey > filters.to) return false;
    if (filters.minAmount != null && row.amountMinor < filters.minAmount) return false;
    if (filters.maxAmount != null && row.amountMinor > filters.maxAmount) return false;
    if (!q) return true;
    const desc = searchKey(row.description);
    const cat = searchKey(categoryLabel ? categoryLabel(row.category) : row.category);
    const rawCat = searchKey(row.category);
    const amt = String(row.amountMinor / 100);
    return desc.includes(q) || cat.includes(q) || rawCat.includes(q) || amt.includes(q) || row.dateKey.includes(q);
  });

  switch (filters.sort) {
    case "amount_desc":
      return filtered.sort((a, b) => (b.amountMinor - a.amountMinor) || b.dateKey.localeCompare(a.dateKey));
    case "amount_asc":
      return filtered.sort((a, b) => (a.amountMinor - b.amountMinor) || b.dateKey.localeCompare(a.dateKey));
    default:
      return filtered.sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.id.localeCompare(a.id));
  }
}
