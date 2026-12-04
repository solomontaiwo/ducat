import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { endOfYear, format, startOfYear } from "date-fns";
import { dateLocale } from "../../utils/dateLocale.js";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { useAuth } from "../../context/AuthProvider.jsx";
import formatCurrency, { formatCompactCurrency, formatSignedAmount } from "../../utils/formatCurrency.jsx";
import { useCategories } from "../../utils/categories.jsx";
import Skeleton, { SkeletonTheme } from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useMonthRange } from "../../hooks/useMonthRange.js";
import { useTransactionRange } from "../../hooks/useTransactionRange.js";
import { SeriesTooltip } from "./ChartTooltips.jsx";
import {
  CATEGORY_CHART_COLORS, PERIOD_PREFERENCE_KEY, buildAnnualSummary, buildExtendedStats, categoryDeltas, compareValues,
  describeComparisonRange, getAnalyticsQueryRange, getComparisonRange, getEffectiveEnd, readPeriodPreference, withChartColors,
} from "../../utils/analyticsModel";
import { getPeriodRange } from "../../utils/statsUtils.jsx";
import { computeMonthProjection } from "../../utils/projection.js";
import MonthSwitcher from "../ui/MonthSwitcher.jsx";
import { exportAnalyticsCsv, exportAnalyticsPdf } from "../../utils/analyticsExport";
import { calculateStats } from "../../utils/statsUtils.jsx";
import { formatRowDate } from "../../utils/transactionGrouping.js";
import { useTheme } from "../../utils/ThemeProvider.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { writeLocalValue } from "../../utils/storage.js";
import { cn } from "../../lib/utils.js";
import { handleRadioKeyDown } from "../../utils/radioGroup.js";
import TransactionRow from "../Transaction/TransactionRow.jsx";
import { Link, useOptionalLocation, useOptionalNavigate, useRouteActive } from "../../router/RouterProvider";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import HeaderProfileButton from "../Layout/HeaderProfileButton.jsx";
import HeaderPrivacyButton from "../Layout/HeaderPrivacyButton.jsx";
import PullToRefresh from "../ui/PullToRefresh.jsx";
import Sheet from "../ui/sheet";
import { FiChevronLeft, FiChevronRight, FiDownload, FiFileText, FiGrid } from "react-icons/fi";

// "Last month" is one tap back on the month switcher, so it needs no chip of its own.
const PERIODS = ["month", "year", "custom"];

// Concrete colours for SVG attributes (CSS variables do not resolve there).
const CHART_THEME = {
  light: { income: "#0b7a55", expense: "#c3c8d2", axis: "#5d6370", grid: "#e6e8ec", tooltip: { background: "#ffffff", border: "#e0e3e9", text: "#141924" } },
  dark: { income: "#3dcd93", expense: "#5c6370", axis: "#9aa1ae", grid: "#232834", tooltip: { background: "#1a1e27", border: "#2a303c", text: "#eceff4" } },
};

const DELTA_TONE = {
  good: "text-income",
  bad: "text-warning-strong",
  neutral: "text-muted-foreground",
};

const KpiTile = ({ label, value, note, tone, delta, maskNote = false }) => {
  const [showDetail, setShowDetail] = useState(false);
  return (
    <div className="surface row-span-4 grid [grid-template-rows:subgrid] gap-y-1 p-4 sm:p-5 cols2:p-4">
      <span className="self-start text-[13px] font-semibold leading-snug text-muted-foreground">{label}</span>
      {/* Four tiles in a row on `cols2` screens: the figure shrinks with its
          tile, so even five-digit amounts fit on one line. Keeping container
          containment on an inner wrapper avoids interfering with row subgrid. */}
      <div className="min-w-0 self-baseline [container-type:inline-size]">
        <span className={cn("amount block [overflow-wrap:anywhere] text-2xl sm:text-[1.75rem] cols2:whitespace-nowrap cols2:[font-size:clamp(1.0625rem,15cqi,1.75rem)]", tone === "income" && "text-income")}>{value}</span>
      </div>
      <span
        className="self-start text-xs font-medium leading-snug text-muted-foreground"
        aria-hidden={!note || undefined}
        data-amount={note && maskNote ? "true" : undefined}
      >
        {note || null}
      </span>
      <div className="flex flex-col items-start gap-1 self-start">
        {delta && (
          <button
            type="button"
            onClick={() => setShowDetail((open) => !open)}
            aria-expanded={showDetail}
            title={delta.detail}
            className={cn("rounded text-left text-xs font-bold underline decoration-dotted decoration-1 underline-offset-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", DELTA_TONE[delta.tone])}
            data-testid="kpi-delta"
          >
            {delta.text}
          </button>
        )}
        {delta && showDetail && <span className="text-xs text-muted-foreground" data-testid="kpi-delta-detail">{delta.detail}</span>}
      </div>
    </div>
  );
};

// The trend chart grows in only the first time it appears in a session (and
// never with reduced motion): coming back to the tab shows it already drawn.
let chartAlreadyAnimated = false;
const shouldAnimateChart = () => !chartAlreadyAnimated
  && !(typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

const TransactionAnalytics = () => {
  const [animateChart] = useState(shouldAnimateChart);
  useEffect(() => { chartAlreadyAnimated = true; }, []);
  // A tab kept alive in the background is `hidden` and measures 0×0: the chart
  // is only drawn while the page is on screen.
  const routeActive = useRouteActive();
  const { isDemo, transactions: recentTransactions, maxTransactions, loading: contextLoading } = useUnifiedTransactions();
  const { currentUser } = useAuth();
  const { expenseCategories, incomeCategories } = useCategories();
  const { t, i18n } = useTranslation();
  const { hideAmounts } = usePrivacy();
  const notification = useNotification();
  const navigate = useOptionalNavigate();
  const location = useOptionalLocation();
  const { isDarkMode } = useTheme();
  const [categoryType, setCategoryType] = useState("expense");
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const { budgets, recurring, ready: planningReady, preferences } = usePlanning();
  const startDay = preferences?.monthStartDay || 1;
  const showBudgetInvite = planningReady && categoryType === "expense" && Object.keys(budgets).length === 0;

  const initialPreference = useMemo(readPeriodPreference, []);
  const [period, setPeriod] = useState(initialPreference.period);
  const [customRange, setCustomRange] = useState(() => {
    const saved = initialPreference.customRange || { from: "", to: "" };
    if (initialPreference.period === "custom" && (!saved.from || !saved.to)) {
      const range = getPeriodRange("custom", saved, startDay);
      return {
        from: saved.from || format(range.start, "yyyy-MM-dd"),
        to: saved.to || format(range.end, "yyyy-MM-dd"),
      };
    }
    return saved;
  });
  // The month is the one chosen on the overview, and the other way round.
  const monthRange = useMonthRange(null, { shared: true });
  const { setMonth } = monthRange;

  // "?period=month" (the overview's month-end forecast) opens the current month.
  const requestedPeriod = new URLSearchParams(location?.search || "").get("period");
  useEffect(() => {
    if (!PERIODS.includes(requestedPeriod)) return;
    setPeriod(requestedPeriod);
    if (requestedPeriod === "month") setMonth(null);
  }, [requestedPeriod, location?.search, setMonth]);

  const { startDate, endDate } = useMemo(() => {
    if (period === "month") return { startDate: monthRange.startDate, endDate: monthRange.endDate };
    if (period === "year") {
      const anchor = new Date(selectedYear, 0, 1);
      return { startDate: startOfYear(anchor), endDate: endOfYear(anchor) };
    }
    const range = getPeriodRange("custom", customRange, startDay);
    return { startDate: range.start, endDate: range.end };
  }, [period, monthRange.startDate, monthRange.endDate, selectedYear, customRange, startDay]);

  const effectiveEnd = useMemo(() => getEffectiveEnd(endDate), [endDate]);
  const comparison = useMemo(() => getComparisonRange(period, startDate, endDate), [period, startDate, endDate]);

  // One bounded range: the period, its comparison and the six-month trend.
  const queryRange = useMemo(
    () => getAnalyticsQueryRange(startDate, endDate, new Date(), comparison.startDate, startDay),
    [startDate, endDate, comparison.startDate, startDay]
  );
  const rememberAnalytics = period === "month";
  const {
    data: analyticsData, loading: isLoadingAnalyticsData, error: analyticsError, refresh: handleRefresh,
  } = useTransactionRange({ ...queryRange, remember: rememberAnalytics, headStart: rememberAnalytics });

  useEffect(() => {
    writeLocalValue(PERIOD_PREFERENCE_KEY, JSON.stringify({ period, customRange }));
  }, [period, customRange]);

  // Averages run over the days that have actually passed, not the whole month.
  const stats = useMemo(() => calculateStats(analyticsData, startDate, effectiveEnd), [analyticsData, startDate, effectiveEnd]);
  const previousStats = useMemo(
    () => calculateStats(analyticsData, comparison.startDate, comparison.endDate),
    [analyticsData, comparison]
  );

  const extendedStats = useMemo(() => buildExtendedStats({
    analyticsData, startDate, endDate: effectiveEnd, stats, expenseCategories, incomeCategories, t, startDay,
  }), [analyticsData, startDate, effectiveEnd, stats, expenseCategories, incomeCategories, t, startDay]);

  const categoryList = useMemo(() => withChartColors(
    categoryType === "expense" ? extendedStats.topExpenseCategories : extendedStats.topIncomeCategories,
    CATEGORY_CHART_COLORS
  ), [categoryType, extendedStats.topExpenseCategories, extendedStats.topIncomeCategories]);
  const topList = categoryType === "expense" ? extendedStats.topExpenseTransactions : extendedStats.topIncomeTransactions;

  const chart = isDarkMode ? CHART_THEME.dark : CHART_THEME.light;
  const locale = dateLocale(i18n.language);

  const hasPreviousData = previousStats.transactionCount > 0;
  const comparisonLabel = useMemo(
    () => describeComparisonRange(comparison, { startDay, locale }),
    [comparison, startDay, locale]
  );
  const reference = comparisonLabel.short;
  const comparisonDetail = [
    t("analytics.compare.detail", { range: comparisonLabel.long }),
    comparisonLabel.wholePeriod ? null : t("analytics.compare.sameDays"),
  ].filter(Boolean).join(" ");
  const describeDelta = (current, previous, higherIsBetter) => {
    if (!hasPreviousData) return null;
    const change = compareValues(current, previous);
    if (!change) return null;
    if (change.direction === "flat") return { text: t("analytics.compare.flat", { ref: reference }), tone: "neutral", detail: comparisonDetail };
    const better = (change.direction === "up") === higherIsBetter;
    return {
      text: t(change.direction === "up" ? "analytics.compare.up" : "analytics.compare.down", { pct: change.pct, ref: reference }),
      tone: better ? "good" : "bad",
      detail: comparisonDetail,
    };
  };
  const deltasByCategory = useMemo(
    () => (hasPreviousData
      ? categoryDeltas(analyticsData, categoryType, { startDate, endDate: effectiveEnd }, comparison)
      : {}),
    [hasPreviousData, analyticsData, categoryType, startDate, effectiveEnd, comparison]
  );
  const trend = useMemo(() => (extendedStats.monthlyTrend || []).map((month) => ({
    ...month,
    label: format(month.monthStart, "MMM", { locale }).replace(".", ""),
  })), [extendedStats.monthlyTrend, locale]);
  const hasTrend = trend.some((month) => month.income > 0 || month.expense > 0);
  // The forecast lives here in full; the overview shows only its total.
  const projection = useMemo(() => {
    if (period !== "month" || !monthRange.isCurrentMonth) return null;
    const monthTransactions = analyticsData.filter((item) => item.date && item.date >= startDate && item.date <= endDate);
    return computeMonthProjection({ stats, monthTransactions, recurring, startDate, endDate });
  }, [period, monthRange.isCurrentMonth, analyticsData, stats, recurring, startDate, endDate]);
  const annualSummary = useMemo(
    () => (period === "year" ? buildAnnualSummary(analyticsData, selectedYear, { expenseCategories, t, locale }) : null),
    [period, analyticsData, selectedYear, expenseCategories, t, locale]
  );

  // Runs an export and offers a retry action when it fails.
  const periodLabel = period === "custom"
    ? `${t("analytics.custom")} (${customRange.from} - ${customRange.to})`
    : period === "month"
      ? format(monthRange.month, "LLLL yyyy", { locale })
      : String(selectedYear);
  const csvHeaders = [t("pdf.date"), t("pdf.type"), t("pdf.description"), t("pdf.category"), t("pdf.amount")];
  const csvTypeLabels = { income: t("pdf.income"), expense: t("pdf.expense") };
  const runExport = (thunk) => thunk().catch(() => {
    notification.error(t("profilePage.export.error"), {
      action: { label: t("notifications.retry"), onClick: () => runExport(thunk) },
    });
  });
  const exportCsv = () => runExport(() => exportAnalyticsCsv({
    transactions: extendedStats.filteredTransactions, currentUser, period, periodLabel, startDate, endDate,
    headers: csvHeaders, typeLabels: csvTypeLabels,
  }));
  const exportPdf = () => runExport(() => exportAnalyticsPdf({
    transactions: extendedStats.filteredTransactions, currentUser, period, periodLabel, customRange, startDate, endDate,
    t, language: i18n.language,
  }));
  const canExport = !!extendedStats?.filteredTransactions?.length;

  // While a period loads, the header and the period controls stay: only the figures wait.
  const showSkeleton = contextLoading || isLoadingAnalyticsData;

  const savingsRate = stats.totalIncome > 0 ? extendedStats.savingsRate ?? 0 : null;
  const demoCount = recentTransactions.filter((item) => !item.isSample).length;

  return (
    <PullToRefresh onRefresh={handleRefresh} disabled={contextLoading || isLoadingAnalyticsData}>
    <div className="page-shell analytics-workspace">
      {analyticsError && (
        <div role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {analyticsError}
        </div>
      )}

      <header className="mobile-glass-header flex items-center justify-between gap-2">
        <h1 className="min-w-0 truncate pl-1 text-[1.75rem] font-extrabold leading-tight md:pl-0 md:text-3xl">{t("analytics.title")}</h1>
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Narrow screens: one compact button opening a choice of formats. */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setExportSheetOpen(true)}
            disabled={!canExport || showSkeleton}
            aria-label={t("analytics.export")}
            title={t("analytics.export")}
            className="analytics-compact-export sm:hidden"
          >
            <FiDownload aria-hidden="true" />
            <span className="analytics-export-label">{t("analytics.export")}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!canExport} className="hidden sm:inline-flex">
            {t("analytics.exportCsv")}
          </Button>
          <Button variant="outline" size="sm" onClick={exportPdf} disabled={!canExport} className="hidden sm:inline-flex">
            {t("analytics.exportPdf")}
          </Button>
          <HeaderPrivacyButton />
          <HeaderProfileButton className="ml-0.5" />
        </div>
      </header>
      <div className="space-y-4">
        <Sheet
          open={exportSheetOpen}
          onOpenChange={setExportSheetOpen}
          title={t("analytics.export")}
          description={t("analytics.exportDescription")}
          className="sm:max-w-sm"
        >
          <div className="grid gap-2">
            <Button variant="outline" className="h-12 justify-start" onClick={() => { setExportSheetOpen(false); exportPdf(); }}>
              <FiFileText aria-hidden="true" />
              {t("analytics.exportPdf")}
            </Button>
            <Button variant="outline" className="h-12 justify-start" onClick={() => { setExportSheetOpen(false); exportCsv(); }}>
              <FiGrid aria-hidden="true" />
              {t("analytics.exportCsv")}
            </Button>
          </div>
        </Sheet>
        <div
          role="radiogroup"
          aria-label={t("analytics.period")}
          className="scroll-row-bleed flex gap-2 overflow-x-auto overflow-y-hidden pb-1 scrollbar-none md:mx-0 md:flex-wrap md:px-0"
          data-swipe-ignore="true"
        >
          {PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={period === value}
              className="chip"
              onClick={() => {
                if (value === "custom" && (!customRange.from || !customRange.to)) {
                  const fallback = getPeriodRange("custom", customRange, startDay);
                  setCustomRange({
                    from: customRange.from || format(fallback.start, "yyyy-MM-dd"),
                    to: customRange.to || format(fallback.end, "yyyy-MM-dd"),
                  });
                }
                setPeriod(value);
              }}
            >
              {t(`analytics.periods.${value}`)}
            </button>
          ))}
        </div>
        {period === "month" && (
          <MonthSwitcher
            month={monthRange.month}
            onPrevious={monthRange.goToPrevious}
            onNext={monthRange.goToNext}
            canGoNext={monthRange.canGoNext}
            size="sm"
            className="-ml-2 w-fit"
          />
        )}
        {period === "year" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-1 py-0.5">
              <button
                type="button"
                aria-label={t("analytics.annual.prevYear")}
                onClick={() => setSelectedYear((y) => y - 1)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-foreground transition hover:bg-muted"
              >
                <FiChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="px-2 text-sm font-bold tabular-nums" data-testid="selected-year">{selectedYear}</span>
              <button
                type="button"
                aria-label={t("analytics.annual.nextYear")}
                disabled={selectedYear >= currentYear}
                onClick={() => setSelectedYear((y) => Math.min(currentYear, y + 1))}
                className="flex h-8 w-8 items-center justify-center rounded-full text-foreground transition hover:bg-muted disabled:opacity-40"
              >
                <FiChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
        {period === "custom" && (
          <div className="grid w-full max-w-md grid-cols-2 gap-3">
            <label className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold">
              {t("analytics.from")}
              <Input type="date" value={customRange.from} onChange={(event) => setCustomRange((range) => ({ ...range, from: event.target.value }))} className="block min-w-0 max-w-full appearance-none" />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold">
              {t("analytics.to")}
              <Input type="date" value={customRange.to} onChange={(event) => setCustomRange((range) => ({ ...range, to: event.target.value }))} className="block min-w-0 max-w-full appearance-none" />
            </label>
          </div>
        )}
        {isDemo && (
          <p className="px-1 text-sm text-muted-foreground">
            {t("analytics.demoDescription", { current: demoCount, max: maxTransactions })}
          </p>
        )}
      </div>

      {showSkeleton ? (
        <SkeletonTheme baseColor={isDarkMode ? "#1a1e27" : "#e6e8ec"} highlightColor={isDarkMode ? "#232834" : "#f3f4f6"}>
          <div className="space-y-5 md:space-y-6" data-testid="analytics-loading">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[...Array(4)].map((_, i) => <Skeleton key={i} height={104} borderRadius={18} />)}
            </div>
            <Skeleton height={280} borderRadius={18} />
          </div>
        </SkeletonTheme>
      ) : (<>
      <section className="analytics-summary grid grid-cols-2 gap-3 cols2:grid-cols-4 lg:grid-cols-4 lg:gap-4" aria-label={t("analytics.summary")}>
        <KpiTile
          label={t("dashboard.income")}
          value={formatCurrency(stats.totalIncome)}
          tone="income"
          delta={describeDelta(stats.totalIncome, previousStats.totalIncome, true)}
        />
        <KpiTile
          label={t("dashboard.expenses")}
          value={formatCurrency(stats.totalExpense)}
          delta={describeDelta(stats.totalExpense, previousStats.totalExpense, false)}
        />
        <KpiTile
          label={t("analytics.saved")}
          value={savingsRate === null ? "—" : `${Math.round(savingsRate)}%`}
          note={stats.balance >= 0
            ? t("analytics.savedAmount", { amount: formatCurrency(stats.balance) })
            : t("analytics.overspentAmount", { amount: formatCurrency(Math.abs(stats.balance)) })}
          maskNote
          delta={describeDelta(stats.balance, previousStats.balance, true)}
        />
        <KpiTile
          label={t("analytics.avgDailyExpense")}
          value={formatCurrency(stats.dailyAverageExpense || 0)}
          note={t("transactions.summary.count", { count: stats.transactionCount || 0 })}
          delta={describeDelta(stats.dailyAverageExpense, previousStats.dailyAverageExpense, false)}
        />
      </section>

      <div className="analytics-content space-y-5 md:space-y-6">
      {projection && (
        <section className="analytics-projection surface space-y-3 p-5 sm:p-6" aria-labelledby="projection-title" data-testid="month-projection-detail">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id="projection-title" className="text-lg font-bold">{t("dashboard.projectionLabel")}</h2>
            <strong data-amount="true" className="font-display text-xl font-extrabold tabular-nums">{formatCurrency(projection.projectedBalance)}</strong>
          </div>
          <dl className="space-y-2 text-sm">
            {[
              ["current", formatCurrency(stats.balance)],
              ["income", formatSignedAmount(projection.remainingRecurringIncome, "income")],
              ["expense", formatSignedAmount(projection.remainingRecurringExpense, "expense")],
              ["scheduledIncome", formatSignedAmount(projection.scheduledIncome, "income")],
              ["scheduledExpense", formatSignedAmount(projection.scheduledExpense, "expense")],
              ["variable", formatSignedAmount(projection.remainingVariableExpense, "expense")],
            ].map(([key, value]) => (
              <div key={key} className="flex items-baseline justify-between gap-x-3 text-muted-foreground">
                <dt className="min-w-0">{t(`dashboard.forecast.${key}`, { days: projection.remainingDays })}</dt>
                <dd data-amount="true" className="shrink-0 tabular-nums text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {annualSummary && (
        <section className="analytics-annual surface space-y-3 p-5 sm:p-6" aria-labelledby="annual-recap-title" data-testid="annual-summary">
          <h2 id="annual-recap-title" className="text-lg font-bold">
            {t("analytics.annual.title", { year: annualSummary.year })}
          </h2>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {annualSummary.bestSavingMonth && (
              <div className="flex flex-col justify-between gap-1 rounded-2xl bg-muted/60 p-3.5">
                <dt className="text-xs font-semibold text-muted-foreground">{t("analytics.annual.bestMonth")}</dt>
                <div>
                  <dd className="text-base font-bold capitalize">{annualSummary.bestSavingMonth.label}</dd>
                  <dd data-amount="true" className="text-xs font-semibold tabular-nums text-income">
                    {formatCurrency(annualSummary.bestSavingMonth.net)}
                  </dd>
                </div>
              </div>
            )}
            {annualSummary.highestExpenseMonth && (
              <div className="flex flex-col justify-between gap-1 rounded-2xl bg-muted/60 p-3.5">
                <dt className="text-xs font-semibold text-muted-foreground">{t("analytics.annual.highestSpend")}</dt>
                <div>
                  <dd className="text-base font-bold capitalize">{annualSummary.highestExpenseMonth.label}</dd>
                  <dd data-amount="true" className="text-xs font-semibold tabular-nums text-muted-foreground">
                    {formatCurrency(annualSummary.highestExpenseMonth.expense)}
                  </dd>
                </div>
              </div>
            )}
            {annualSummary.topCategory && (
              <div className="flex flex-col justify-between gap-1 rounded-2xl bg-muted/60 p-3.5">
                <dt className="text-xs font-semibold text-muted-foreground">{t("analytics.annual.topCategory")}</dt>
                <div>
                  <dd className="truncate text-base font-bold">{annualSummary.topCategory.label}</dd>
                  <dd data-amount="true" className="text-xs font-semibold tabular-nums text-muted-foreground">
                    {formatCurrency(annualSummary.topCategory.amount)}
                  </dd>
                </div>
              </div>
            )}
          </dl>
        </section>
      )}

      <div className="analytics-charts grid grid-cols-1 gap-4 lg:gap-5">
        <section className="analytics-trend surface flex min-w-0 flex-col gap-4 p-5 sm:p-6" aria-labelledby="trend-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="trend-title" className="text-lg font-bold">{t("analytics.monthlyTrend")}</h2>
            <div className="flex gap-4 text-[13px] font-semibold text-muted-foreground">
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[4px]" style={{ background: chart.income }} />{t("dashboard.income")}</span>
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[4px]" style={{ background: chart.expense }} />{t("dashboard.expenses")}</span>
            </div>
          </div>
          {hasTrend ? (
            <div className="h-72 w-full min-w-0 sm:h-80 lg:h-96 short:h-60" data-swipe-ignore="true">
              {routeActive && <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={4} barCategoryGap="22%">
                  <CartesianGrid vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="label" tick={{ fill: chart.axis, fontSize: 12, fontWeight: 600 }} axisLine={false} tickLine={false} />
                  <YAxis
                    // Privacy mode hides the scale too: WebKit does not blur SVG text
                    // with a CSS filter, so the labels themselves are masked.
                    tickFormatter={(value) => (hideAmounts ? "•••" : formatCompactCurrency(value, i18n.language))}
                    tick={{ fill: chart.axis, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={72}
                  />
                  <Tooltip cursor={{ fill: chart.grid, opacity: 0.5 }} content={<SeriesTooltip colors={chart.tooltip} />} />
                  <Bar dataKey="income" name={t("dashboard.income")} fill={chart.income} radius={[6, 6, 0, 0]} isAnimationActive={animateChart} />
                  <Bar dataKey="expense" name={t("dashboard.expenses")} fill={chart.expense} radius={[6, 6, 0, 0]} isAnimationActive={animateChart} />
                </BarChart>
              </ResponsiveContainer>}
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">{t("analytics.insufficientData")}</p>
          )}
        </section>

        <section className="category-card surface flex min-w-0 flex-col gap-4 p-5 sm:p-6" aria-labelledby="category-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="category-title" className="text-lg font-bold">{t("analytics.byCategory")}</h2>
            <div
              role="radiogroup"
              aria-label={t("analytics.byCategory")}
              className="segmented grid-cols-2 p-0.5"
              onKeyDown={(event) => handleRadioKeyDown(event, ["expense", "income"], categoryType, setCategoryType)}
            >
              {["expense", "income"].map((type) => (
                <button key={type} type="button" role="radio" aria-checked={categoryType === type} className="!h-8 !px-3 !text-[13px]" onClick={() => setCategoryType(type)}>
                  {type === "expense" ? t("dashboard.expenses") : t("dashboard.income")}
                </button>
              ))}
            </div>
          </div>

          {categoryList.length ? (
            <ul className="space-y-1.5">
              {categoryList.map((category) => {
                const drillParams = new URLSearchParams({ category: category.category, type: categoryType });
                if (period === "month") {
                  drillParams.set("month", format(endDate, "yyyy-MM"));
                } else {
                  drillParams.set("allTime", "1");
                }
                const openCategory = () => navigate?.(`/transactions?${drillParams.toString()}`);
                return (
                  <li key={category.category}>
                    <button
                      type="button"
                      onClick={openCategory}
                      className="block w-full space-y-1.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-muted/60"
                    >
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="category-heading flex min-w-0 items-baseline gap-2">
                          <span className="max-w-full truncate font-semibold">{category.label}</span>
                          <CategoryDelta
                            value={deltasByCategory[category.category]}
                            higherIsBetter={categoryType === "income"}
                            label={t("analytics.compare.categoryLabel", { ref: reference })}
                          />
                        </span>
                        <span className="flex shrink-0 items-center gap-2 tabular-nums">
                          <strong className="text-right font-semibold" data-amount="true">{formatCurrency(category.amount)}</strong>
                          <span className="w-10 text-right text-muted-foreground">{Math.round(category.percentage)}%</span>
                          <FiChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full" style={{ width: `${Math.max(category.percentage, 2)}%`, background: category.fill }} />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-4 text-sm text-muted-foreground">
              {categoryType === "expense" ? t("analytics.noExpenseData") : t("analytics.noIncomeData")}
            </p>
          )}

          {showBudgetInvite && categoryList.length > 0 && (
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-accent px-3 py-2.5 text-[13px] text-accent-foreground">
              <span className="text-foreground/80">{t("budgets.invite")}</span>
              <Link to="/budgets" className="font-bold hover:underline">{t("budgets.inviteAction")}</Link>
            </p>
          )}

          {topList?.length > 0 && (
            <div className="space-y-1 border-t border-border pt-4">
              <h3 className="font-sans text-[13px] font-bold text-muted-foreground">
                {categoryType === "expense" ? t("analytics.topExpenseTransactions") : t("analytics.topIncomeTransactions")}
              </h3>
              <ul className="divide-y divide-border">
                {topList.map((transaction) => (
                  <li key={transaction.id || `${transaction.description}-${transaction.date}`}>
                    <TransactionRow
                      transaction={transaction}
                      meta={`${t(`categories.${transaction.category}`, { defaultValue: transaction.category })} · ${formatRowDate(transaction.date, i18n.language, t)}`}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
      </div>
      </>)}

    </div>
    </PullToRefresh>
  );
};

const CategoryDelta = ({ value, higherIsBetter, label }) => {
  const { i18n } = useTranslation();
  if (!value || Math.abs(value) < 1) return null;
  const better = (value > 0) === higherIsBetter;
  const amount = formatCompactCurrency(Math.abs(value), i18n.language);
  return (
    <span
      data-amount="true"
      className={cn("shrink-0 text-xs font-bold tabular-nums", better ? "text-income" : "text-warning-strong")}
      title={label}
      data-testid="category-delta"
    >
      <span className="sr-only">{label}: </span>
      {value > 0 ? "+" : "−"}{amount}
    </span>
  );
};

CategoryDelta.propTypes = {
  value: PropTypes.number,
  higherIsBetter: PropTypes.bool,
  label: PropTypes.string.isRequired,
};

KpiTile.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  note: PropTypes.string,
  tone: PropTypes.string,
  delta: PropTypes.shape({ text: PropTypes.string, tone: PropTypes.string, detail: PropTypes.string }),
  maskNote: PropTypes.bool,
};

export default TransactionAnalytics;
