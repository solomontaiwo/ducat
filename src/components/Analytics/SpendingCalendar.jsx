import { useMemo, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { addDays, differenceInCalendarDays, format, startOfDay, startOfWeek } from "date-fns";
import { dateLocale } from "../../utils/dateLocale.js";
import { localDateKey } from "../../utils/dateUtils.js";
import { getTransactionAmountMinor, minorToMajor } from "../../utils/money.js";
import formatCurrency, { formatCompactCurrency } from "../../utils/formatCurrency.jsx";
import { cn } from "../../lib/utils.js";
import TransactionRow from "../Transaction/TransactionRow.jsx";

/** Five intensity steps, relative to the busiest day of the period. */
const LEVELS = ["", "bg-primary/10", "bg-primary/25", "bg-primary/45 text-primary-foreground", "bg-primary/75 text-primary-foreground"];
const MAX_DAYS = 42;

const levelFor = (amountMinor, maxMinor) => {
  if (!amountMinor || !maxMinor) return 0;
  return Math.min(4, Math.max(1, Math.ceil((amountMinor / maxMinor) * 4)));
};

/**
 * Month view of daily spending: one cell per day, darker when more was spent.
 * Selecting a day lists its expenses below the grid.
 */
const SpendingCalendar = ({ transactions, startDate, endDate }) => {
  const { t, i18n } = useTranslation();
  const locale = dateLocale(i18n.language);
  const [selected, setSelected] = useState(null);

  const { days, byDay, maxMinor, leading, weekdays } = useMemo(() => {
    const start = startOfDay(startDate);
    const count = Math.min(MAX_DAYS, differenceInCalendarDays(endDate, start) + 1);
    const list = Array.from({ length: Math.max(0, count) }, (_, index) => addDays(start, index));
    const totals = {};
    for (const item of transactions) {
      if (item?.type !== "expense" || !item.date) continue;
      const key = localDateKey(new Date(item.date));
      if (!totals[key]) totals[key] = { amountMinor: 0, items: [] };
      totals[key].amountMinor += getTransactionAmountMinor(item);
      totals[key].items.push(item);
    }
    const keys = list.map(localDateKey);
    const max = Math.max(0, ...keys.map((key) => totals[key]?.amountMinor || 0));
    const weekStart = startOfWeek(start, { locale });
    return {
      days: list,
      byDay: totals,
      maxMinor: max,
      leading: differenceInCalendarDays(start, weekStart),
      weekdays: Array.from({ length: 7 }, (_, index) => format(addDays(weekStart, index), "EEEEEE", { locale })),
    };
  }, [transactions, startDate, endDate, locale]);

  if (!days.length || !maxMinor) return null;

  const todayKey = localDateKey(new Date());
  const selectedEntry = selected ? byDay[selected] : null;
  const selectedItems = selectedEntry?.items
    .slice()
    .sort((first, second) => getTransactionAmountMinor(second) - getTransactionAmountMinor(first)) || [];

  return (
    <section className="analytics-calendar surface space-y-4 p-5 sm:p-6" aria-labelledby="spending-calendar-title" data-testid="spending-calendar">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="spending-calendar-title" className="text-lg font-bold">{t("calendar.title")}</h2>
        <p className="text-xs text-muted-foreground">{t("calendar.hint")}</p>
      </div>
      <div className="grid grid-cols-7 gap-1.5 text-center sm:gap-2" role="grid" aria-label={t("calendar.title")}>
        {weekdays.map((label) => (
          <span key={label} className="pb-1 text-[0.6875rem] font-semibold uppercase text-muted-foreground" aria-hidden="true">{label}</span>
        ))}
        {Array.from({ length: leading }, (_, index) => <span key={`pad-${index}`} aria-hidden="true" />)}
        {days.map((day) => {
          const key = localDateKey(day);
          const amountMinor = byDay[key]?.amountMinor || 0;
          const level = levelFor(amountMinor, maxMinor);
          const isSelected = selected === key;
          const label = `${format(day, "PPPP", { locale })}: ${amountMinor ? formatCurrency(minorToMajor(amountMinor)) : t("calendar.noSpending")}`;
          return (
            <button
              key={key}
              type="button"
              aria-label={label}
              aria-pressed={isSelected}
              disabled={!amountMinor}
              onClick={() => setSelected(isSelected ? null : key)}
              data-testid={`calendar-day-${key}`}
              className={cn(
                "flex aspect-square min-h-9 flex-col sm:aspect-auto sm:h-14 items-center justify-center rounded-xl text-sm font-semibold tabular-nums transition-colors",
                level ? LEVELS[level] : "bg-muted/40 text-muted-foreground",
                amountMinor > 0 && "hover:ring-2 hover:ring-primary/40",
                key === todayKey && "ring-1 ring-foreground/30",
                isSelected && "ring-2 ring-primary",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              )}
            >
              <span>{format(day, "d")}</span>
              {amountMinor > 0 && (
                <span className="hidden text-[0.625rem] font-medium leading-none opacity-80 sm:block" data-amount="true">
                  {formatCompactCurrency(minorToMajor(amountMinor), i18n.language)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {selectedEntry && (
        <div className="space-y-2 border-t border-border/60 pt-4" data-testid="calendar-day-detail">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">{format(new Date(`${selected}T12:00:00`), "PPPP", { locale })}</h3>
            <span className="text-sm font-bold tabular-nums" data-amount="true">
              {formatCurrency(minorToMajor(selectedEntry.amountMinor))}
            </span>
          </div>
          <ul className="divide-y divide-border/60">
            {selectedItems.map((transaction) => (
              <li key={transaction.id}>
                <TransactionRow
                  transaction={transaction}
                  meta={t(`categories.${transaction.category}`, { defaultValue: transaction.category })}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};

SpendingCalendar.propTypes = {
  transactions: PropTypes.array.isRequired,
  startDate: PropTypes.instanceOf(Date).isRequired,
  endDate: PropTypes.instanceOf(Date).isRequired,
};

export default SpendingCalendar;
