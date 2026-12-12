import { differenceInCalendarDays, startOfDay } from "date-fns";

/**
 * The running balance of a cycle as SVG polyline points, on a real time
 * scale: one point at the end of every calendar day, so quiet days keep the
 * line flat and two movements twenty days apart sit twenty days apart. Days
 * after `until` (today, in the current month) are left out and the line stops
 * where the month is.
 *
 * Returns "" when fewer than two days have movements: one day alone would
 * only draw a diagonal that says nothing.
 */
export const buildBalanceLine = (
  { incomeTrend = [], expenseTrend = [] } = {},
  startDate,
  endDate,
  until = endDate,
  { left = 2, width = 196, top = 4, height = 50 } = {}
) => {
  if (!startDate || !endDate) return "";
  const start = startOfDay(startDate);
  const totalDays = differenceInCalendarDays(startOfDay(endDate), start) + 1;
  if (totalDays < 2) return "";
  const lastIndex = Math.min(totalDays - 1, Math.max(0, differenceInCalendarDays(startOfDay(until), start)));
  const changes = new Array(lastIndex + 1).fill(0);
  const activeDays = new Set();
  for (const [entries, sign] of [[incomeTrend, 1], [expenseTrend, -1]]) {
    for (const { x, y } of entries) {
      const index = differenceInCalendarDays(startOfDay(x), start);
      if (index < 0 || index > lastIndex || !y) continue;
      changes[index] += sign * y;
      activeDays.add(index);
    }
  }
  if (activeDays.size < 2) return "";

  // values[k] is the balance when day k begins; the last one closes the last day.
  let running = 0;
  const values = [0, ...changes.map((change) => (running += change))];
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const round = (value) => Math.round(value * 100) / 100;
  return values
    .map((value, index) => `${round(left + (width * index) / totalDays)},${round(top + height - (height * (value - low)) / span)}`)
    .join(" ");
};
