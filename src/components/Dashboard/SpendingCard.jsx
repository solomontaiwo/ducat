import { memo, useMemo } from "react";
import PropTypes from "prop-types";
import { differenceInCalendarDays } from "date-fns";
import { useTranslation } from "react-i18next";
import Skeleton from "../ui/skeleton.jsx";
import { FiChevronRight } from "react-icons/fi";
import { Link } from "../../router/RouterProvider";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import formatCurrency, { formatCompactCurrency } from "../../utils/formatCurrency.jsx";
import { minorToMajor } from "../../utils/money.js";
import { budgetRows } from "../../utils/budgets.js";
import { projectBudgetRow } from "../../utils/projection.js";
import { cn } from "../../lib/utils.js";

const CATEGORY_COLORS = ["hsl(var(--cat-1))", "hsl(var(--cat-2))", "hsl(var(--cat-3))", "hsl(var(--cat-4))", "hsl(var(--cat-5))"];
const MAX_VISIBLE_CATEGORIES = 4;
const BAR_TONE = { ok: "bg-primary", near: "bg-warning", over: "bg-warning-strong" };

/**
 * Where the month's money goes, budgets included: the largest categories by
 * share, and every category with a limit shown against it. One card instead
 * of a spending card and a budget card about the same categories.
 */
const SpendingCard = ({ breakdown, totalExpense, loading, isCurrentMonth, startDate, endDate, monthParam, maxVisible = MAX_VISIBLE_CATEGORIES, capTotal = false }) => {
  const { t, i18n } = useTranslation();
  const { budgets } = usePlanning();

  const rows = useMemo(() => {
    const limits = budgetRows(budgets, breakdown, (category) => t(`categories.${category}`, { defaultValue: category }));
    const budgetByCategory = new Map(limits.map((row) => [row.category, row]));
    const ranked = Object.entries(breakdown).filter(([, amount]) => amount > 0).sort(([, first], [, second]) => second - first);
    // Every budgeted category stays visible; the others fill up to `maxVisible`.
    // When `capTotal` is set (compact fit screens), reserve one slot for
    // "Other categories" so the card does not exceed `maxVisible` total rows.
    const others = ranked.filter(([category]) => !budgetByCategory.has(category));
    const unbudgetedSlots = Math.max(0, maxVisible - limits.length);
    const freeSlots = capTotal && others.length > unbudgetedSlots && unbudgetedSlots > 0
      ? unbudgetedSlots - 1
      : unbudgetedSlots;
    const shown = new Set([...budgetByCategory.keys(), ...others.slice(0, freeSlots).map(([category]) => category)]);
    const list = [...shown]
      .map((category) => ({ category, amount: breakdown[category] || 0, budget: budgetByCategory.get(category) || null }))
      .sort((first, second) => second.amount - first.amount || (second.budget?.ratio ?? 0) - (first.budget?.ratio ?? 0));
    const remaining = others.slice(freeSlots).reduce((sum, [, amount]) => sum + amount, 0);
    if (remaining > 0) list.push({ category: "remaining", amount: remaining, budget: null });
    return list.map((item, index) => ({
      ...item,
      label: item.category === "remaining" ? t("dashboard.remainingCategories") : t(`categories.${item.category}`, { defaultValue: item.category }),
      color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
      percentage: totalExpense ? (item.amount / totalExpense) * 100 : 0,
    }));
  }, [budgets, breakdown, totalExpense, t, maxVisible, capTotal]);

  const hasBudgets = rows.some((row) => row.budget);
  const hasSpending = rows.some((row) => row.amount > 0);
  const daysLeft = endDate ? differenceInCalendarDays(endDate, new Date()) : 0;
  const compact = (value) => formatCompactCurrency(value, i18n.language);
  const budgetText = (budget) => (budget.status === "over"
    ? t("budgets.over", { amount: compact(minorToMajor(budget.spentMinor - budget.limitMinor)) })
    : t("budgets.of", { spent: compact(minorToMajor(budget.spentMinor)), limit: compact(minorToMajor(budget.limitMinor)) }));

  return (
    <section className="spending-card surface flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="where-money-goes">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="where-money-goes" className="text-lg font-bold cols2:text-base short:text-base">{t("dashboard.whereMoneyGoes")}</h2>
        <Link to="/analytics" className="text-sm font-semibold text-primary hover:underline">{t("navbar.analytics")}</Link>
      </div>
      {loading ? (
        <Skeleton height={120} borderRadius={12} />
      ) : rows.length ? (
        <>
          {hasSpending && (
            <div className="flex h-3 gap-[3px] overflow-hidden rounded-full" aria-hidden="true">
              {rows.filter((row) => row.amount > 0).map((row) => (
                <span key={row.category} style={{ flexGrow: Math.max(row.percentage, 1), background: row.color }} />
              ))}
            </div>
          )}
          <ul className="space-y-1">
            {rows.map((row) => {
              const pace = row.budget && isCurrentMonth ? projectBudgetRow(row.budget, { startDate, endDate }) : null;
              const body = (
                <>
                  <span className="spending-line flex items-center gap-3">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-[4px]" style={{ background: row.color }} aria-hidden="true" />
                    <span className="spending-name min-w-0 flex-1 truncate font-semibold">{row.label}</span>
                    <span className="spending-figures flex shrink-0 items-center gap-3">
                      {row.budget ? (
                        <span data-amount="true" className={cn("tabular-nums", row.budget.status === "over" ? "font-bold text-warning-strong" : "font-semibold")}>
                          {budgetText(row.budget)}
                        </span>
                      ) : (
                        <>
                          <span className="font-semibold tabular-nums" data-amount="true">{formatCurrency(row.amount)}</span>
                          <span className="w-10 text-right tabular-nums text-muted-foreground">{Math.round(row.percentage)}%</span>
                        </>
                      )}
                    </span>
                    {row.category !== "remaining" ? (
                      <FiChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                    ) : (
                      <span className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                  </span>
                  {row.budget && (
                    <span
                      className="ml-[1.375rem] mr-7 block h-1.5 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-label={row.label}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, Math.round(row.budget.ratio * 100))}
                      aria-valuetext={budgetText(row.budget)}
                    >
                      <span className={cn("block h-full rounded-full", BAR_TONE[row.budget.status])} style={{ width: `${Math.max(2, Math.min(100, row.budget.ratio * 100))}%` }} />
                    </span>
                  )}
                  {pace && (
                    <span className="ml-[1.375rem] block text-[11px] font-semibold text-warning-strong" data-testid="budget-pace">
                      {t("budgets.paceWarning", { days: pace.daysUntilOver })}
                    </span>
                  )}
                </>
              );
              const rowClass = "spending-row flex flex-col gap-1.5 rounded-xl px-1.5 py-1.5 text-sm";
              if (row.category === "remaining") {
                return <li key={row.category} className={rowClass}>{body}</li>;
              }
              const query = new URLSearchParams({ category: row.category, type: "expense", month: monthParam }).toString();
              return (
                <li key={row.category} data-testid={row.budget ? "budget-row" : undefined} data-status={row.budget?.status}>
                  <Link to={`/transactions?${query}`} className={cn(rowClass, "transition-colors hover:bg-muted/60")}>
                    {body}
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">{t("dashboard.noExpenses")}</p>
      )}
      {!loading && (
        hasBudgets ? (
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground">
            <span>{isCurrentMonth && daysLeft > 0 ? t("budgets.daysLeft", { count: daysLeft }) : null}</span>
            <Link to="/budgets" className="text-sm font-semibold text-primary hover:underline">{t("budgets.editLimits")}</Link>
          </p>
        ) : (
          <Link to="/budgets" className="self-start text-sm font-semibold text-primary hover:underline">{t("budgets.inviteAction")}</Link>
        )
      )}
    </section>
  );
};

SpendingCard.propTypes = {
  breakdown: PropTypes.object.isRequired,
  totalExpense: PropTypes.number,
  loading: PropTypes.bool,
  isCurrentMonth: PropTypes.bool,
  startDate: PropTypes.instanceOf(Date),
  endDate: PropTypes.instanceOf(Date),
  monthParam: PropTypes.string.isRequired,
  maxVisible: PropTypes.number,
  capTotal: PropTypes.bool,
};

export default memo(SpendingCard);
