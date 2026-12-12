import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiZap } from "react-icons/fi";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useCategories } from "../../utils/categories.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { useNavigate } from "../../router/RouterProvider";
import { CategoryBadge } from "../Transaction/TransactionRow.jsx";
import { Button } from "../ui/button";
import formatCurrency, { moneyLocale } from "../../utils/formatCurrency.jsx";
import { currencyFractionDigits, currencySymbol } from "../../utils/currency.js";
import { useAccountCurrency } from "../../hooks/useAccountCurrency.js";
import { minorToMajor, parseMoneyToMinor } from "../../utils/money.js";
import { AVERAGE_MONTHS, averageByCategory, averageRange, budgetRows, suggestLimitMinor } from "../../utils/budgets.js";
import BackButton from "./BackButton.jsx";
import { normalizeLanguage } from "../../utils/language.js";
import { useMonthRange } from "../../hooks/useMonthRange.js";
import { useTransactionRange } from "../../hooks/useTransactionRange.js";
import { calculateStats } from "../../utils/statsUtils.jsx";
import { todayDateKey } from "../../utils/dateUtils.js";
import { hapticSuccess, hapticTap } from "../../platform/haptics.js";
import { useFitScreen } from "../../hooks/useFitRows.js";
import { cn } from "../../lib/utils.js";

const toInput = (minor, language, currency) => {
  if (!minor) return "";
  const major = minorToMajor(minor);
  const digits = currency ? currencyFractionDigits(currency) : 2;
  const raw = String(digits === 0 ? Math.round(major) : major);
  return normalizeLanguage(language) === "en" ? raw : raw.replace(".", ",");
};

const toBudgetInputs = (budgets, language, currency) => Object.fromEntries(
  Object.entries(budgets).map(([category, minor]) => [category, toInput(minor, language, currency)])
);

const BudgetsPage = ({ embedded = false, active = true }) => {
  const { t, i18n } = useTranslation();
  const currency = useAccountCurrency();
  const { budgets, ready, saveBudgets, preferences } = usePlanning();
  const { expenseCategories } = useCategories();
  const startDay = preferences.monthStartDay || 1;
  const { month, startDate, endDate } = useMonthRange();
  const { data: currentTransactions, loading: currentLoading, error: currentError } = useTransactionRange({
    startDate,
    endDate,
    enabled: ready,
    headStart: true,
  });
  const monthKey = month.getTime();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const avgRange = useMemo(() => averageRange(new Date(), AVERAGE_MONTHS, startDay), [startDay, monthKey]);
  const { data: averageTransactions, error: averageError } = useTransactionRange({
    startDate: avgRange.startDate,
    endDate: avgRange.endDate,
    remember: true,
    headStart: true,
  });
  const averages = useMemo(
    () => (averageError ? {} : averageByCategory(averageTransactions, avgRange)),
    [averageError, averageTransactions, avgRange]
  );
  const progressByCategory = useMemo(() => {
    if (!ready || currentLoading || currentError) return {};
    const today = todayDateKey();
    const actual = currentTransactions.filter((item) => !item.dateKey || item.dateKey <= today);
    const breakdown = calculateStats(actual, startDate, endDate).categoryBreakdown;
    return Object.fromEntries(budgetRows(budgets, breakdown).map((row) => [row.category, row]));
  }, [ready, currentLoading, currentError, currentTransactions, startDate, endDate, budgets]);
  const notification = useNotification();
  const navigate = useNavigate();
  const [values, setValues] = useState(() => (ready ? toBudgetInputs(budgets, i18n.language, currency) : {}));
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (ready && !touched) setValues(toBudgetInputs(budgets, i18n.language, currency));
  }, [budgets, touched, ready, i18n.language, currency]);

  const categories = useMemo(() => expenseCategories.filter((category) => category.value !== "altro"), [expenseCategories]);

  const totalMinor = useMemo(() => Object.values(values).reduce((sum, value) => {
    try {
      return value ? sum + parseMoneyToMinor(value.replace(",", ".")) : sum;
    } catch {
      return sum;
    }
  }, 0), [values]);

  const isDirty = useMemo(() => {
    if (!ready || !touched) return false;
    return categories.some(({ value }) => {
      const raw = (values[value] || "").trim();
      const saved = budgets[value] || 0;
      if (!raw) return saved > 0;
      try {
        const parsed = parseMoneyToMinor(raw, { allowZero: true });
        return parsed !== saved;
      } catch {
        return true;
      }
    });
  }, [ready, touched, categories, values, budgets]);

  const setValue = (category, value) => {
    setTouched(true);
    setValues((current) => ({ ...current, [category]: value.replace(/[^0-9.,]/g, "") }));
  };

  const applySuggestions = () => {
    hapticTap();
    setTouched(true);
    setValues((current) => {
      const next = { ...current };
      categories.forEach(({ value }) => {
        const suggestion = suggestLimitMinor(averages[value]);
        if (!next[value] && suggestion) next[value] = toInput(suggestion, i18n.language, currency);
      });
      return next;
    });
  };

  const discardChanges = () => {
    hapticTap();
    setValues(toBudgetInputs(budgets, i18n.language, currency));
    setTouched(false);
  };

  const handleSave = async () => {
    const limits = {};
    for (const [category, value] of Object.entries(values)) {
      if (!value) continue;
      try {
        const minor = parseMoneyToMinor(value, { allowZero: true });
        if (minor > 0) limits[category] = minor;
      } catch {
        notification.error(t("transaction.invalidAmount"));
        return;
      }
    }
    setSaving(true);
    try {
      if (await saveBudgets(limits)) {
        hapticSuccess();
        setTouched(false);
        if (!embedded) navigate("/dashboard");
      }
    } finally {
      setSaving(false);
    }
  };

  const hasSuggestions = categories.some(({ value }) => !values[value] && suggestLimitMinor(averages[value]));
  // One note for the whole page instead of "no spending" on every row; a
  // failed load says so instead of looking like an empty history.
  const hasAnyAverage = Object.values(averages).some(Boolean);
  const averageNote = averageError
    ? t("budgets.averageError")
    : averageTransactions && !hasAnyAverage ? t("budgets.noHistory") : "";
  const showSavePill = active && (isDirty || saving);
  const fitScreen = useFitScreen();

  return (
    <div
      data-dirty={showSavePill ? "true" : undefined}
      className={cn(
        embedded
          ? "budgets-workspace w-full space-y-5 md:space-y-6 short:space-y-4"
          : "budgets-workspace mx-auto w-full max-w-2xl space-y-5 md:space-y-6 short:space-y-4",
        fitScreen && "budgets-fit"
      )}
    >
      {!embedded && (
        <header className="mobile-glass-header flex items-center gap-2">
          <div className="subpage-back-slot md:hidden"><BackButton /></div>
          <h1 className="min-w-0 truncate text-[1.75rem] font-extrabold leading-tight md:text-3xl">{t("budgets.title")}</h1>
        </header>
      )}

      <div className="budget-layout space-y-5 md:space-y-6 short:space-y-4">
        <section className="budget-summary surface flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t("budgets.total")}</p>
            <p className="amount text-2xl">{formatCurrency(minorToMajor(totalMinor))}</p>
          </div>
          <div className="budget-summary-meta flex flex-col items-start gap-2.5 sm:max-w-[19rem] sm:items-end">
            <p className="text-[13px] leading-snug text-muted-foreground sm:text-right">{t("budgets.intro")}</p>
            {averageNote && (
              <p
                role={averageError ? "alert" : "status"}
                data-testid="budget-average-note"
                className={cn("text-[13px] font-medium leading-snug sm:text-right", averageError ? "text-warning-strong" : "text-muted-foreground")}
              >
                {averageNote}
              </p>
            )}
            {hasSuggestions && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={applySuggestions}
                disabled={!ready || saving}
                className="h-9 rounded-full border-primary/25 bg-accent/60 px-3.5 text-xs font-bold text-accent-foreground hover:bg-accent"
              >
                <FiZap className="h-3.5 w-3.5" aria-hidden="true" />
                {t("budgets.useSuggestions")}
              </Button>
            )}
          </div>
        </section>

        <ul className="budget-categories surface divide-y divide-border px-4">
          {categories.map(({ value, label }) => {
            const average = averages[value];
            const suggestion = suggestLimitMinor(average);
            const progress = progressByCategory[value];
            const inputId = embedded ? `plan-budget-${value}` : `budget-${value}`;
            return (
              <li key={value} className="budget-category flex flex-wrap items-center gap-3 py-3">
                <CategoryBadge category={value} type="expense" size="sm" />
                <label htmlFor={inputId} className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[15px] font-semibold leading-snug">{label}</span>
                  {average > 0 && (
                    <span data-amount="true" className="text-xs text-muted-foreground">
                      {t("budgets.average", { amount: formatCurrency(minorToMajor(average)) })}
                    </span>
                  )}
                </label>
                <div className="budget-input relative w-28 shrink-0">
                  <input
                    id={inputId}
                    inputMode="decimal"
                    autoComplete="off"
                    value={values[value] || ""}
                    disabled={!ready || saving}
                    onChange={(event) => setValue(value, event.target.value)}
                    placeholder={suggestion ? toInput(suggestion, i18n.language, currency) : "—"}
                    aria-label={t("budgets.limitFor", { category: label })}
                    className="h-11 w-full rounded-xl border border-input bg-card pl-3 pr-8 text-right text-base font-semibold tabular-nums outline-none transition placeholder:font-normal placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)_and_(pointer:fine)]:text-sm"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden="true">{currencySymbol(currency, moneyLocale(i18n.language))}</span>
                </div>
                {progress && (
                  <div className="budget-progress basis-full space-y-1 pt-0.5 md:pt-0">
                    <p data-amount="true" className="text-xs font-semibold text-muted-foreground">
                      {t("budgets.of", {
                        spent: formatCurrency(minorToMajor(progress.spentMinor)),
                        limit: formatCurrency(minorToMajor(progress.limitMinor)),
                      })}
                    </p>
                    <progress max={1} value={Math.min(progress.ratio, 1)} data-status={progress.status} aria-label={label} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {showSavePill && (
        <div data-testid="budget-actions" className="budget-save-pill" role="region" aria-label={t("budgets.unsavedChanges")}>
          <div className="budget-save-pill-inner glass-thick flex items-center gap-1.5 rounded-full p-1.5 pl-4">
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground/85">
              {t("budgets.unsavedChanges")}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-9 shrink-0 rounded-full px-3 text-xs font-semibold"
              onClick={discardChanges}
              disabled={saving}
            >
              {t("budgets.discard")}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-9 shrink-0 rounded-full px-4 text-xs font-bold"
              onClick={handleSave}
              disabled={saving || !ready}
            >
              {saving ? t("transactionModal.saving") : t("budgets.save")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

BudgetsPage.propTypes = {
  embedded: PropTypes.bool,
  active: PropTypes.bool,
};

export default BudgetsPage;
