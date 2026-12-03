import { useEffect, useMemo, useState } from "react";
import { useMediaQuery } from "react-responsive";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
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

const toInput = (minor, language, currency) => {
  if (!minor) return "";
  const major = minorToMajor(minor);
  const digits = currency ? currencyFractionDigits(currency) : 2;
  const raw = String(digits === 0 ? Math.round(major) : major);
  return normalizeLanguage(language) === "en" ? raw : raw.replace(".", ",");
};

const BudgetsPage = () => {
  const { t, i18n } = useTranslation();
  const currency = useAccountCurrency();
  const { currentUser } = useAuth();
  const { isDemo, transactions, fetchAllTransactions } = useUnifiedTransactions();
  const { budgets, ready, saveBudgets, preferences } = usePlanning();
  const { expenseCategories } = useCategories();
  const startDay = preferences.monthStartDay || 1;
  const wide = useMediaQuery({ query: "(min-width: 768px) and (hover: hover) and (pointer: fine)" });
  const desktop = wide && (document.documentElement.dataset.mode !== "mobile" || document.documentElement.dataset.host === "macos");
  const { startDate, endDate } = useMonthRange();
  const { data: currentTransactions, loading: currentLoading, error: currentError } = useTransactionRange({
    startDate,
    endDate,
    enabled: desktop && ready,
  });
  const progressByCategory = useMemo(() => {
    if (!desktop || !ready || currentLoading || currentError) return {};
    const today = todayDateKey();
    const actual = currentTransactions.filter((item) => !item.dateKey || item.dateKey <= today);
    const breakdown = calculateStats(actual, startDate, endDate).categoryBreakdown;
    return Object.fromEntries(budgetRows(budgets, breakdown).map((row) => [row.category, row]));
  }, [desktop, ready, currentLoading, currentError, currentTransactions, startDate, endDate, budgets]);
  const notification = useNotification();
  const navigate = useNavigate();
  const [values, setValues] = useState({});
  const [averages, setAverages] = useState({});
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (ready && !touched) setValues(Object.fromEntries(Object.entries(budgets).map(([category, minor]) => [category, toInput(minor, i18n.language, currency)])));
  }, [budgets, touched, ready, i18n.language, currency]);

  useEffect(() => {
    let cancelled = false;
    const range = averageRange(new Date(), AVERAGE_MONTHS, startDay);
    const load = async () => {
      try {
        const data = isDemo ? transactions : currentUser ? await fetchAllTransactions(range) : [];
        if (!cancelled) setAverages(averageByCategory(data, range));
      } catch {
        if (!cancelled) setAverages({});
      }
    };
    load();
    return () => { cancelled = true; };
  }, [isDemo, transactions, currentUser, fetchAllTransactions, startDay]);

  const categories = useMemo(() => expenseCategories.filter((category) => category.value !== "altro"), [expenseCategories]);

  const totalMinor = useMemo(() => Object.values(values).reduce((sum, value) => {
    try {
      return value ? sum + parseMoneyToMinor(value.replace(",", ".")) : sum;
    } catch {
      return sum;
    }
  }, 0), [values]);

  const setValue = (category, value) => {
    setTouched(true);
    setValues((current) => ({ ...current, [category]: value.replace(/[^0-9.,]/g, "") }));
  };

  const applySuggestions = () => {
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
        setTouched(false);
        navigate("/dashboard");
      }
    } finally {
      setSaving(false);
    }
  };

  const hasSuggestions = categories.some(({ value }) => !values[value] && suggestLimitMinor(averages[value]));

  return (
    <div className="budgets-workspace mx-auto w-full max-w-2xl space-y-5 md:space-y-6">
      <header className="mobile-glass-header flex items-center gap-2">
        <div className="md:hidden"><BackButton /></div>
        <h1 className="text-[1.75rem] font-extrabold leading-tight md:text-3xl">{t("budgets.title")}</h1>
      </header>

      <div className="budget-layout space-y-5 md:space-y-6">
      <section className="budget-summary surface flex items-center justify-between gap-4 p-5">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">{t("budgets.total")}</p>
          <p className="amount text-2xl">{formatCurrency(minorToMajor(totalMinor))}</p>
        </div>
        <p className="max-w-[16rem] text-right text-[13px] text-muted-foreground">{t("budgets.intro")}</p>
      </section>

      <ul className="budget-categories surface divide-y divide-border px-4">
        {categories.map(({ value, label }) => {
          const average = averages[value];
          const suggestion = suggestLimitMinor(average);
          const progress = progressByCategory[value];
          const inputId = `budget-${value}`;
          return (
            <li key={value} className="budget-category flex items-center gap-3 py-3">
              <CategoryBadge category={value} type="expense" size="sm" />
              <label htmlFor={inputId} className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[15px] font-semibold leading-snug">{label}</span>
                <span data-amount={average ? "true" : undefined} className="text-xs text-muted-foreground">
                  {average ? t("budgets.average", { amount: formatCurrency(minorToMajor(average)) }) : t("budgets.noAverage")}
                </span>
              </label>
              <div className="budget-input relative w-28 shrink-0">
                <input
                  id={inputId}
                  inputMode="decimal"
                  autoComplete="off"
                  value={values[value] || ""}
                  disabled={!ready || saving}
                  onChange={(event) => setValue(value, event.target.value)}
                  placeholder={suggestion ? toInput(suggestion, i18n.language) : "—"}
                  aria-label={t("budgets.limitFor", { category: label })}
                  className="h-11 w-full rounded-xl border border-input bg-card pl-3 pr-8 text-right text-base font-semibold tabular-nums outline-none transition placeholder:font-normal placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden="true">{currencySymbol(currency, moneyLocale(i18n.language))}</span>
              </div>
              {progress && (
                <div className="budget-progress space-y-1">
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

      <div data-testid="budget-actions" className="sticky bottom-[calc(var(--mobile-nav-height,76px)+var(--keyboard-inset,0px)+env(safe-area-inset-bottom)+0.75rem)] z-20 rounded-2xl bg-background/95 p-2 shadow-lg sm:ml-auto sm:w-fit sm:rounded-full sm:bg-transparent sm:p-0 sm:shadow-none md:static">
        <div className="grid grid-cols-1 gap-2 sm:ml-auto sm:w-fit sm:grid-flow-col sm:auto-cols-fr sm:grid-cols-none">
          {hasSuggestions && (
            <Button size="lg" variant="outline" className="order-2 sm:order-none" onClick={applySuggestions} disabled={!ready || saving}>{t("budgets.useSuggestions")}</Button>
          )}
          <Button size="lg" className="order-1 sm:order-none" onClick={handleSave} disabled={saving || !ready}>{t("budgets.save")}</Button>
        </div>
      </div>
    </div>
  );
};

export default BudgetsPage;
