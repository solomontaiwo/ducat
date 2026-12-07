import { useLayoutEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { differenceInCalendarDays } from "date-fns";
import { useTranslation } from "react-i18next";
import { FiCheckCircle, FiPlus } from "react-icons/fi";
import { Link } from "../../router/RouterProvider";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import formatCurrency from "../../utils/formatCurrency.jsx";
import { minorToMajor } from "../../utils/money.js";
import { todayDateKey } from "../../utils/dateUtils.js";
import { upcomingOccurrences } from "../../utils/recurrence.js";
import { useFitRows } from "../../hooks/useFitRows.js";
import { cn } from "../../lib/utils.js";
import UpcomingList from "../Planning/UpcomingList.jsx";

const ROW_HEIGHT = 65;
const CLEAR_HEIGHT = 66;
// Below this the daily spending chart would be too flat to read.
const MIN_CHART = 84;

const signedMinor = (rule) => (rule.type === "income" ? rule.amountMinor : -rule.amountMinor);

/**
 * The rest of the cycle in one card, for the overview when it fits the screen:
 * the recurring payments still due, as many as fit, then what is left to
 * spend each day and where today sits in the cycle. With nothing due the card
 * says so and gives the space to the margin, so it never stands empty.
 */
const PlanCard = ({ balance, startDate, endDate, projection, expenseTrend = [] }) => {
  const { t, i18n } = useTranslation();
  const { recurring } = usePlanning();
  const today = new Date();
  const totalDays = differenceInCalendarDays(endDate, startDate) + 1;
  const dayIndex = Math.min(totalDays - 1, Math.max(0, differenceInCalendarDays(today, startDate)));
  const daysLeft = Math.max(1, totalDays - dayIndex);

  const due = useMemo(
    () => upcomingOccurrences(recurring, todayDateKey(), daysLeft - 1),
    [recurring, daysLeft]
  );
  const dueExpenses = due.filter((item) => item.rule.type === "expense");
  const fit = useFitRows({ enabled: true, rowHeight: ROW_HEIGHT, minRows: 0 });
  const marginRef = useRef(null);
  const [marginHeight, setMarginHeight] = useState(140);
  useLayoutEffect(() => {
    const element = marginRef.current;
    if (!element) return undefined;
    const update = () => setMarginHeight((previous) => (
      element.offsetHeight && Math.abs(previous - element.offsetHeight) > 1 ? element.offsetHeight : previous
    ));
    update();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Payments first, as many as fit above the margin; what is left draws the
  // spending of each day of the cycle against what can be spent per day.
  const clear = dueExpenses.length ? 0 : CLEAR_HEIGHT;
  const rows = Math.max(0, Math.floor((fit.available - marginHeight - clear) / ROW_HEIGHT));
  const shown = due.slice(0, rows);
  const chartRoom = fit.available - marginHeight - clear - shown.length * ROW_HEIGHT - 12;

  const daily = useMemo(() => {
    const totals = Array.from({ length: totalDays }, () => 0);
    for (const { x, y } of expenseTrend) {
      const index = differenceInCalendarDays(x, startDate);
      if (index >= 0 && index < totalDays) totals[index] += y;
    }
    return totals;
  }, [expenseTrend, startDate, totalDays]);

  // What can still be spent without going below zero, once the recurring
  // movements still due this cycle have been recorded.
  const spendable = projection
    ? balance + projection.remainingRecurringIncome + projection.scheduledIncome
      - projection.remainingRecurringExpense - projection.scheduledExpense
    : balance + minorToMajor(due.reduce((sum, item) => sum + signedMinor(item.rule), 0));
  const perDay = spendable / daysLeft;
  const top = Math.max(...daily, perDay > 0 ? perDay : 0) * 1.15 || 1;
  const showChart = chartRoom >= MIN_CHART && daily.some((value) => value > 0);
  const roomyMargin = !showChart && fit.available >= marginHeight + clear + 16;
  const endLabel = endDate.toLocaleDateString(i18n.language, { day: "numeric", month: "short" });

  return (
    <section className="dashboard-plan surface flex flex-col p-4 sm:p-5" aria-labelledby="plan-title">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 id="plan-title" className="text-base font-bold">{t("plan.title")}</h2>
        <Link to="/recurring" className="text-sm font-semibold text-primary hover:underline">{t("recurring.manage")}</Link>
      </div>

      <div ref={fit.ref} className="flex min-h-0 flex-1 flex-col px-1">
        {shown.length > 0 && <UpcomingList items={shown} />}
        {!dueExpenses.length && (
          <p className={cn("plan-clear flex items-center gap-3", roomyMargin ? "py-3" : "py-1.5")}>
            <FiCheckCircle className="h-5 w-5 shrink-0 text-income" aria-hidden="true" />
            <span className="flex min-w-0 flex-col">
              <span className="text-[15px] font-semibold leading-snug">{t("plan.nothingDue")}</span>
              <span className="text-[13px] font-medium text-muted-foreground">{t("plan.nothingDueUntil", { date: endLabel })}</span>
            </span>
          </p>
        )}

        {showChart && (
          <div className="plan-chart" style={{ height: chartRoom }} role="img" aria-label={t("plan.dailyChart")}>
            {perDay > 0 && <span className="plan-chart-line" style={{ bottom: `${(perDay / top) * 100}%` }} />}
            {daily.map((value, index) => (
              <i
                key={index}
                className={cn(index > dayIndex && "future", value > perDay && perDay > 0 && "over")}
                style={{ height: index > dayIndex ? undefined : `${Math.max(2, (value / top) * 100)}%` }}
              />
            ))}
          </div>
        )}
        <div className={cn("flex flex-col", roomyMargin ? "plan-margin-roomy" : "mt-auto")}>
        <div ref={marginRef} className={cn("flex flex-col", roomyMargin ? "gap-3 pt-3" : "gap-2 pt-2", (showChart || shown.length > 0) && "border-t border-border")}>
          <div>
            <p className="text-sm font-semibold text-muted-foreground">{t("plan.margin")}</p>
            {spendable > 0 ? (
              <>
                <p className="amount text-2xl leading-tight" data-testid="plan-margin">
                  {t("plan.perDay", { amount: formatCurrency(perDay) })}
                </p>
                <p className="text-[13px] font-medium text-muted-foreground">{t("plan.marginHint", { count: daysLeft })}</p>
              </>
            ) : (
              <p className="text-[15px] font-semibold text-warning-strong" data-testid="plan-margin">{t(dueExpenses.length ? "plan.noMargin" : "plan.overspent")}</p>
            )}
          </div>
          <div className="plan-days" aria-label={t("plan.day", { day: dayIndex + 1, total: totalDays })} role="img">
            {Array.from({ length: totalDays }, (_, index) => (
              <i key={index} className={cn(index < dayIndex && "past", index === dayIndex && "today")} />
            ))}
          </div>
          {!recurring.length && (
            <Link to="/recurring" className="plan-add flex items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2.5 text-sm font-semibold text-primary hover:bg-muted/60">
              <FiPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("plan.addRecurring")}</span>
            </Link>
          )}
        </div>
        </div>
      </div>
    </section>
  );
};

PlanCard.propTypes = {
  balance: PropTypes.number.isRequired,
  startDate: PropTypes.instanceOf(Date).isRequired,
  endDate: PropTypes.instanceOf(Date).isRequired,
  projection: PropTypes.shape({
    remainingRecurringIncome: PropTypes.number,
    remainingRecurringExpense: PropTypes.number,
    scheduledIncome: PropTypes.number,
    scheduledExpense: PropTypes.number,
  }),
  expenseTrend: PropTypes.arrayOf(PropTypes.shape({ x: PropTypes.instanceOf(Date), y: PropTypes.number })),
};

export default PlanCard;
