import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { FiChevronRight, FiEye, FiEyeOff } from "react-icons/fi";
import Skeleton from "../ui/skeleton.jsx";
import { useMediaQuery } from "../../hooks/useMediaQuery.js";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { useAddTransaction } from "../../context/AddTransactionContext.jsx";
import { Link } from "../../router/RouterProvider";
import RecentTransactions from "./RecentTransactions";
import QuickAddForm from "./QuickAddForm.jsx";
import SpendingCard from "./SpendingCard.jsx";
import TransactionModal from "../Transaction/TransactionModal.jsx";
import DeleteTransactionDialog from "../Transaction/DeleteTransactionDialog.jsx";
import MakeRecurringSheet from "../Planning/MakeRecurringSheet.jsx";
import MonthSwitcher from "../ui/MonthSwitcher.jsx";
import formatCurrency, { formatSignedAmount } from "../../utils/formatCurrency.jsx";
import { calculateStats } from "../../utils/statsUtils.jsx";
import { formatCycleRange, formatMonthLabel } from "../../utils/monthLabel";
import { useMonthRange } from "../../hooks/useMonthRange.js";
import UpcomingCard from "../Planning/UpcomingCard.jsx";
import PlanCard from "./PlanCard.jsx";
import MonthGlance from "./MonthGlance.jsx";
import GettingStartedCard from "./GettingStartedCard.jsx";
import { useFitRows, useFitScreen } from "../../hooks/useFitRows.js";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import { hapticTap } from "../../platform/haptics.js";
import HeaderProfileButton from "../Layout/HeaderProfileButton.jsx";
import PullToRefresh from "../ui/PullToRefresh.jsx";
import PartialDataNotice from "../Layout/PartialDataNotice.jsx";
import { localDateKey, todayDateKey } from "../../utils/dateUtils.js";
import AnimatedNumber from "../ui/AnimatedNumber.jsx";
import { useTransactionRange } from "../../hooks/useTransactionRange.js";
import { upcomingOccurrences } from "../../utils/recurrence.js";
import { useWidgetSync } from "../../hooks/useWidgetSync.js";
import { computeDailyAllowance, computeMonthProjection } from "../../utils/projection.js";
import { buildBalanceLine } from "../../utils/balanceLine.js";
import { compareValues, describeComparisonRange, getComparisonRange } from "../../utils/analyticsModel.js";
import { dateLocale } from "../../utils/dateLocale.js";
import { formatGroupDate } from "../../utils/transactionGrouping.js";

const getGreetingKey = (hour, named = true) => {
  const key = hour >= 5 && hour < 12
    ? "greetingMorning"
    : hour >= 12 && hour < 18 ? "greetingAfternoon" : "greetingEvening";
  // Without a name (the local mode, an account that never set one) the
  // greeting stands on its own instead of addressing a generic "User".
  return named ? key : `${key}Plain`;
};

// Height of a recent-transaction row, divider included, and of the month's
// figures that fill what a short list leaves free.
const RECENT_ROW = 67;
const GLANCE_HEIGHT = 124;
const QUICK_ADD_HEIGHT = 172;
const EMPTY_LIST_HEIGHT = 140;

const formatBalance = (value) => (value < 0 ? formatSignedAmount(value, "expense") : formatCurrency(value));
const formatIncome = (value) => formatSignedAmount(value, "income");
const formatExpense = (value) => formatSignedAmount(value, "expense");

const Dashboard = () => {
  const { profileName, profileNameLoading } = useAuth();
  const { loading: transactionsLoading, deleteTransaction } = useTransactionActions();
  const { openAddTransaction, canAdd } = useAddTransaction();
  const { recurring, budgets, preferences } = usePlanning();
  const { hideAmounts, toggleHideAmounts } = usePrivacy();
  const { t, i18n } = useTranslation();
  // The same month as in analytics: moving to March here shows March there.
  const { month, startDate, endDate, startDay, isCurrentMonth, canGoNext, goToPrevious, goToNext } = useMonthRange(null, { shared: true });
  const {
    data: monthData, loading: monthLoading, error: loadError, partial: monthPartial, refresh: handleRefresh, removeLocally,
  } = useTransactionRange({ startDate, endDate, remember: isCurrentMonth, headStart: isCurrentMonth, trackSync: true });
  const [editing, setEditing] = useState(null);
  const [recurringTarget, setRecurringTarget] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [localHour, setLocalHour] = useState(() => new Date().getHours());
  const [todayKey, setTodayKey] = useState(todayDateKey);
  const monthParam = format(month, "yyyy-MM");

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setLocalHour(new Date().getHours());
      setTodayKey(todayDateKey());
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  const stats = useMemo(() => {
    if (transactionsLoading) return null;
    const actual = isCurrentMonth ? monthData.filter((item) => item.date && (item.dateKey || localDateKey(item.date)) <= todayKey) : monthData;
    return calculateStats(actual, startDate, endDate);
  }, [monthData, startDate, endDate, transactionsLoading, isCurrentMonth, todayKey]);

  const monthTransactions = useMemo(
    () => monthData.filter((item) => item.date && item.date >= startDate && item.date <= endDate),
    [monthData, startDate, endDate]
  );

  const projection = useMemo(
    () => (isCurrentMonth && stats
      ? computeMonthProjection({ stats, monthTransactions, recurring, startDate, endDate })
      : null),
    [isCurrentMonth, stats, monthTransactions, recurring, startDate, endDate]
  );

  // The running balance on a real time scale; it stops at today in the
  // current month, and stays hidden until two days have movements.
  const balanceLine = useMemo(() => {
    if (!stats?.transactionCount) return "";
    return buildBalanceLine(stats, startDate, endDate, isCurrentMonth ? new Date(`${todayKey}T12:00:00`) : endDate);
  }, [stats, startDate, endDate, isCurrentMonth, todayKey]);

  // The same days of the previous cycle, for "expenses -12% vs 1-12 Nov".
  const comparison = useMemo(
    () => (isCurrentMonth ? getComparisonRange("month", startDate, endDate) : null),
    // todayKey moves the end of the comparison with the day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isCurrentMonth, startDate, endDate, todayKey]
  );
  const { data: previousData, loading: previousLoading } = useTransactionRange({
    startDate: comparison?.startDate,
    endDate: comparison?.endDate,
    enabled: Boolean(comparison) && !transactionsLoading,
    live: false,
  });
  const expenseComparison = useMemo(() => {
    if (!comparison || previousLoading || !stats?.totalExpense) return null;
    const previous = calculateStats(previousData, comparison.startDate, comparison.endDate);
    const change = compareValues(stats.totalExpense, previous.totalExpense);
    if (!change) return null;
    const ref = describeComparisonRange(comparison, { startDay, locale: dateLocale(i18n.language) }).short;
    return { ...change, ref };
  }, [comparison, previousLoading, previousData, stats, startDay, i18n.language]);

  const isLoading = transactionsLoading || monthLoading || !stats;
  // On a screen the overview fits, the list runs to the bottom edge and shows
  // as many movements as fit; what a short list leaves free shows the month's
  // figures, and the rest of the cycle sits beside it.
  const fitScreen = useFitScreen();
  const landscape = useMediaQuery({ query: "(orientation: landscape)" });
  const shortScreen = useMediaQuery({ query: "(max-height: 740px) and (max-width: 1023.98px)" });
  const recentFit = useFitRows({ enabled: fitScreen && !isLoading, rowHeight: RECENT_ROW, minRows: landscape ? 2 : 3 });
  const recentLimit = fitScreen && recentFit.rows ? recentFit.rows : 3;
  const recentShown = Math.min(recentLimit, monthTransactions.length);
  // What a short list leaves free: first the quick entry, then the figures.
  const recentSpare = recentFit.available - (recentShown ? recentShown * RECENT_ROW : EMPTY_LIST_HEIGHT);
  const showQuickAdd = fitScreen && !isLoading && canAdd && recentSpare >= QUICK_ADD_HEIGHT;
  const showGlance = fitScreen && !isLoading && stats.transactionCount > 0
    && recentSpare - (showQuickAdd ? QUICK_ADD_HEIGHT : 0) >= GLANCE_HEIGHT;
  const showPlan = fitScreen && isCurrentMonth && !isLoading;
  const showUpcoming = useMemo(
    () => isCurrentMonth && upcomingOccurrences(recurring, todayKey).length > 0,
    [isCurrentMonth, recurring, todayKey]
  );
  const monthName = useMemo(() => formatMonthLabel(month, i18n.language), [month, i18n.language]);
  const balance = stats?.balance || 0;
  // The daily margin, on screens without the cycle card that already shows it.
  const allowance = useMemo(() => {
    if (!isCurrentMonth || showPlan || !stats?.transactionCount) return null;
    const { daysLeft } = computeDailyAllowance({ startDate, endDate });
    const due = upcomingOccurrences(recurring, todayKey, daysLeft - 1);
    return computeDailyAllowance({ balance, projection, due, startDate, endDate });
  }, [isCurrentMonth, showPlan, stats, recurring, todayKey, balance, projection, startDate, endDate]);
  // The iOS widgets show the same figures as this card, the budgets, the goals
  // and what is due soon.
  useWidgetSync({
    enabled: isCurrentMonth && !isLoading && !monthPartial,
    stats,
    projection,
    recurring,
    budgets,
    goals: preferences?.goals,
    transactions: monthTransactions,
    comparison: expenseComparison,
    todayKey,
    startDate,
    endDate,
    hideAmounts,
    monthLabel: monthName,
  });
  const expenseShare = stats?.totalIncome > 0 ? (stats.totalExpense / stats.totalIncome) * 100 : null;
  const balanceLabel = balance < 0
    ? t("dashboard.overspent")
    : isCurrentMonth ? t("dashboard.leftThisMonth") : t("dashboard.monthBalance", { month: monthName });

  const balanceCard = (
    <section
      aria-label={t("dashboard.summary")}
      className="dashboard-balance flex flex-col gap-5 rounded-3xl bg-hero p-6 text-hero-foreground shadow-[0_12px_32px_rgb(29_78_216/0.25)] dark:border dark:border-white/10 dark:shadow-none sm:p-7 cols2:p-6 short:gap-4 short:p-5"
    >
      {isLoading ? (
        <Skeleton height={150} baseColor="rgba(255,255,255,0.14)" highlightColor="rgba(255,255,255,0.26)" borderRadius={16} />
      ) : (
        <>
          {/* In a narrow card (cols2, short) the privacy button moves under
              the figure only when the figure itself does not fit beside
              it; a long label wraps instead. */}
          <div className="flex flex-wrap items-start justify-between gap-3 cols2:gap-2 short:gap-2">
            <div className="min-w-0 space-y-1.5 cols2:flex-1 cols2:basis-0 short:flex-1 short:basis-0">
              <p className="text-sm font-semibold text-hero-muted">{balanceLabel}</p>
              <p className="amount [overflow-wrap:anywhere] text-[2.75rem] leading-none sm:text-5xl lg:text-[3.5rem] cols2:whitespace-nowrap cols2:text-[2.25rem] short:whitespace-nowrap short:text-[2rem]">
                <AnimatedNumber value={balance} format={formatBalance} />
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                hapticTap();
                toggleHideAmounts();
              }}
              aria-pressed={hideAmounts}
              aria-label={hideAmounts ? t("privacy.showAmounts") : t("privacy.hideAmounts")}
              title={hideAmounts ? t("privacy.showAmounts") : t("privacy.hideAmounts")}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-hero-foreground transition hover:bg-white/25"
            >
              {hideAmounts ? <FiEyeOff className="h-[18px] w-[18px]" aria-hidden="true" /> : <FiEye className="h-[18px] w-[18px]" aria-hidden="true" />}
            </button>
          </div>
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5em),1fr))] gap-3 sm:gap-4 cols2:gap-3 short:gap-3">
            <div className="flex flex-col justify-between gap-0.5">
              <dt className="text-sm font-semibold text-hero-muted short:text-xs">{t("dashboard.income")}</dt>
              <dd className="amount whitespace-nowrap text-lg sm:text-xl cols2:text-base short:text-base"><AnimatedNumber value={stats.totalIncome} format={formatIncome} /></dd>
            </div>
            <div className="flex flex-col justify-between gap-0.5">
              <dt className="text-sm font-semibold text-hero-muted short:text-xs">
                {expenseShare !== null
                  ? t("dashboard.expensesWithShare", { percent: Math.round(expenseShare) })
                  : t("dashboard.expenses")}
              </dt>
              <dd className="amount whitespace-nowrap text-lg sm:text-xl cols2:text-base short:text-base"><AnimatedNumber value={stats.totalExpense} format={formatExpense} /></dd>
            </div>
          </dl>
          {(allowance || expenseComparison) && (
            <ul className="dashboard-hero-notes -mt-1 flex flex-col gap-1 text-sm font-semibold leading-snug text-hero-muted short:text-xs">
              {allowance && (
                <li data-testid="hero-allowance" data-amount="true">
                  {allowance.spendable > 0
                    ? t(allowance.upcomingExpense > 0 ? "dashboard.allowanceAfterUpcoming" : "dashboard.allowance", {
                      amount: formatCurrency(allowance.perDay),
                      upcoming: formatCurrency(allowance.upcomingExpense),
                      count: allowance.daysLeft,
                    })
                    : t(allowance.upcomingExpense > 0 ? "plan.noMargin" : "plan.overspent")}
                </li>
              )}
              {expenseComparison && (
                <li data-testid="hero-compare">
                  {t(`dashboard.compare.${expenseComparison.direction}`, { pct: expenseComparison.pct, ref: expenseComparison.ref })}
                </li>
              )}
            </ul>
          )}
          {balanceLine && (
            <svg className="dashboard-balance-line h-16 w-full text-hero-muted" viewBox="0 0 200 58" preserveAspectRatio="none" data-amount="true" aria-hidden="true">
              <polyline points={balanceLine} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            </svg>
          )}
          {projection && (
            <Link
              to="/analytics?period=month"
              data-testid="month-projection"
              className="-mx-2 -mb-2 flex items-center gap-2 rounded-xl border-t border-white/15 px-2 pb-2 pt-3 text-sm font-semibold text-hero-muted transition-colors hover:bg-white/10"
            >
              <span className="flex-1">{t("dashboard.projectionLabel")}</span>
              <span data-amount="true" className="tabular-nums text-hero-foreground">{formatCurrency(projection.projectedBalance)}</span>
              <FiChevronRight aria-hidden="true" />
            </Link>
          )}
        </>
      )}
    </section>
  );
  const recentCard = (
    <section className="recent-card surface flex flex-col space-y-3 p-4 sm:p-6" aria-labelledby="recent-transactions">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 id="recent-transactions" className="text-lg font-bold short:text-base">{t("recentTransactions.title")}</h2>
        <Link to="/transactions" className="text-sm font-semibold text-primary hover:underline">{t("recentTransactions.viewAll")}</Link>
      </div>
      {!fitScreen && <QuickAddForm />}
      <div ref={recentFit.ref} className="flex flex-1 flex-col" style={recentFit.available ? { minHeight: recentFit.available } : undefined}>
        <RecentTransactions
          transactions={monthTransactions}
          loading={isLoading}
          onSelect={setEditing}
          onAddFirst={canAdd ? openAddTransaction : undefined}
          emptyLabel={t("dashboard.noTransactionsInMonth", { month: monthName })}
          limit={recentLimit}
          resetKey={monthParam}
        />
        {showQuickAdd && <div className="pt-3"><QuickAddForm visible /></div>}
        {showGlance && <MonthGlance stats={stats} className="mt-auto flex flex-col gap-2 pt-3" />}
      </div>
    </section>
  );
  const spendingCard = (
    <SpendingCard
      breakdown={stats?.categoryBreakdown || {}}
      totalExpense={stats?.totalExpense || 0}
      loading={isLoading}
      isCurrentMonth={isCurrentMonth}
      startDate={startDate}
      endDate={endDate}
      monthParam={monthParam}
      maxVisible={fitScreen ? (landscape ? 3 : 4) : (shortScreen ? 3 : undefined)}
      capTotal={fitScreen || shortScreen}
    />
  );

  const confirmDelete = useCallback(async () => {
    if (!editing || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      if (await deleteTransaction(editing.id)) {
        removeLocally(editing.id);
        setDeleteConfirm(false);
        setEditing(null);
      }
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }, [deleteTransaction, editing, removeLocally]);

  return (
    <PullToRefresh onRefresh={handleRefresh} disabled={isLoading}>
    <div className="page-shell dashboard-page">
      <header className="mobile-glass-header dashboard-header flex items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="dashboard-greeting pl-1 text-sm font-semibold text-muted-foreground md:pl-0">
            {profileNameLoading
              ? <Skeleton width={140} height={14} />
              : t(`dashboard.${getGreetingKey(localHour, Boolean(profileName))}`, { name: profileName })}
          </p>
          <MonthSwitcher
            as="h1"
            month={month}
            onPrevious={goToPrevious}
            onNext={goToNext}
            canGoNext={canGoNext}
            className="dashboard-month-switcher -ml-3 md:-ml-3"
          />
          {startDay > 1 && (
            <p className="dashboard-cycle-range pl-1 text-xs font-semibold text-muted-foreground md:pl-0" data-testid="cycle-range">
              {formatCycleRange(startDate, endDate, i18n.language)}
            </p>
          )}
        </div>
        <HeaderProfileButton className="mt-1" />
      </header>

      {loadError && (
        <div role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {loadError}
        </div>
      )}
      {monthPartial && !loadError && <PartialDataNotice />}

      <div className={fitScreen ? "dashboard-summary dashboard-fit grid gap-4" : "dashboard-summary grid gap-4 lg:gap-5"}>
        {fitScreen ? (
          <>
            <div className="dashboard-col">
              {balanceCard}
              {/* Compact here: the overview fits the screen, and the movements below shrink to make room. */}
              {isCurrentMonth && <GettingStartedCard compact />}
              {recentCard}
            </div>
            <div className="dashboard-col">
              {spendingCard}
              {showPlan && (
                <PlanCard balance={balance} startDate={startDate} endDate={endDate} projection={projection} expenseTrend={stats.expenseTrend} />
              )}
            </div>
          </>
        ) : (
          <>
            {balanceCard}
            {isCurrentMonth && <GettingStartedCard />}
            {recentCard}
            {spendingCard}
            {showUpcoming && !isLoading && <UpcomingCard />}
          </>
        )}
      </div>

      <TransactionModal
        show={Boolean(editing)}
        transaction={editing}
        onClose={() => setEditing(null)}
        onDelete={() => setDeleteConfirm(true)}
        onMakeRecurring={(transaction) => {
          setEditing(null);
          setRecurringTarget(transaction);
        }}
      />
      <MakeRecurringSheet
        transaction={recurringTarget}
        onClose={() => setRecurringTarget(null)}
      />
      {editing && (
        <DeleteTransactionDialog
          open={deleteConfirm}
          transaction={editing}
          formatDate={(date) => formatGroupDate(date, i18n.language, t)}
          getCategoryLabel={(category) => t(`categories.${category}`, { defaultValue: category })}
          onCancel={() => setDeleteConfirm(false)}
          onConfirm={confirmDelete}
          busy={deleting}
        />
      )}
    </div>
    </PullToRefresh>
  );
};

export default Dashboard;
