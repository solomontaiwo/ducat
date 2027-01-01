import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery.js";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { useAuth } from "../../context/AuthProvider.jsx";
import TransactionModal from "./TransactionModal.jsx";
import TransactionFilters from "./TransactionFilters.jsx";
import TransactionBulkBar from "./TransactionBulkBar.jsx";
import TransactionGroups from "./TransactionGroups.jsx";
import TransactionInspector from "./TransactionInspector.jsx";
import TransactionTotalsCard from "./TransactionTotalsCard.jsx";
import BulkDeleteDialog from "./BulkDeleteDialog.jsx";
import TransactionActionsDialog from "./TransactionActionsDialog.jsx";
import DeleteTransactionDialog from "./DeleteTransactionDialog.jsx";
import PartialDataNotice from "../Layout/PartialDataNotice.jsx";
import { formatGroupDate as formatGroupDateLabel, groupTransactionsByDate } from "../../utils/transactionGrouping.js";
import { groupTransactionsByMonth } from "../../utils/transactionSearch.js";
import { useTransactionHistory } from "../../hooks/useTransactionHistory.js";
import MakeRecurringSheet from "../Planning/MakeRecurringSheet.jsx";
import { useCategories } from "../../utils/categories.jsx";
import { useTranslation } from "react-i18next";
import Skeleton from "../ui/skeleton.jsx";
import { Button } from "../ui/button";
import { useMonthRange } from "../../hooks/useMonthRange.js";
import { useTransactionFilter } from "../../hooks/useTransactionFilter.jsx";
import { dateKeyToDate, isDateKey } from "../../utils/dateUtils.js";
import { moneyLocale } from "../../utils/formatCurrency.jsx";
import { currencySymbol } from "../../utils/currency.js";
import { useAccountCurrency } from "../../hooks/useAccountCurrency.js";
import { useNotification } from "../../utils/notificationUtils";
import HeaderProfileButton from "../Layout/HeaderProfileButton.jsx";
import HeaderPrivacyButton from "../Layout/HeaderPrivacyButton.jsx";
import PullToRefresh from "../ui/PullToRefresh.jsx";
import { useOptionalLocation } from "../../router/RouterProvider";
import { useAddTransaction } from "../../context/AddTransactionContext.jsx";
import QuickAddForm from "../Dashboard/QuickAddForm.jsx";
import FitRoom from "../ui/FitRoom.jsx";
import { useFitScreen } from "../../hooks/useFitRows.js";
import { cn } from "../../lib/utils.js";

const EMPTY_ROWS = [];

const parseMonthParam = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}$/.test(value)) return null;
  const [year, monthIndex] = value.split("-").map(Number);
  if (monthIndex < 1 || monthIndex > 12) return null;
  return new Date(year, monthIndex - 1, 1);
};

const parseInitialFilters = (search) => {
  const params = new URLSearchParams(search || "");
  const rawType = params.get("type");
  const type = rawType === "expense" || rawType === "income" ? rawType : "all";
  const category = params.get("category")?.trim() || "all";
  const month = parseMonthParam(params.get("month"));
  const allTime = params.get("allTime") === "1";
  const dateParam = (name) => (isDateKey(params.get(name)) ? params.get(name) : "");
  return { type, category, month, allTime, from: dateParam("from"), to: dateParam("to") };
};

const TransactionList = () => {
  const { t, i18n } = useTranslation();
  const { canAdd } = useAddTransaction();
  // Rows format amounts in the account currency: render again when it changes.
  const currency = useAccountCurrency();
  const currencyLabel = currencySymbol(currency, moneyLocale(i18n.language));
  const notification = useNotification();
  const { currentUser, loading } = useAuth();
  const {
    transactions, // This is the limited recent stream
    deleteTransaction,
    addTransaction,
    updateTransaction,
    ownerId,
    fetchAllTransactions,
    recentRevision,
    syncOfflineQueue,
  } = useUnifiedTransactions();

  const { expenseCategories, incomeCategories } = useCategories();
  const isDesktop = useMediaQuery({ minWidth: 1024 });
  const desktopPointer = useMediaQuery({ query: "(hover: hover) and (pointer: fine)" });
  const fitScreen = useFitScreen();
  const landscape = useMediaQuery({ query: "(orientation: landscape)" });

  const [editTransaction, setEditTransaction] = useState(null);
  const [selectedTransaction, setSelectedTransaction] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [actionTransaction, setActionTransaction] = useState(null);
  const [recurringTransaction, setRecurringTransaction] = useState(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [visibleCount, setVisibleCount] = useState(40);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const routerLocation = useOptionalLocation();
  const routeSearch = routerLocation ? routerLocation.search : (typeof window !== "undefined" ? window.location.search : "");
  const initialFilters = useMemo(() => parseInitialFilters(routeSearch), [routeSearch]);
  const monthRange = useMonthRange(initialFilters.month);
  const [allTime, setAllTime] = useState(initialFilters.allTime);
  const [customFrom, setCustomFrom] = useState(initialFilters.from);
  const [customTo, setCustomTo] = useState(initialFilters.to);
  const hasCustomDates = isDateKey(customFrom) || isDateKey(customTo);
  const { startDate, endDate } = useMemo(() => {
    if (hasCustomDates) {
      let fromKey = isDateKey(customFrom) ? customFrom : null;
      let toKey = isDateKey(customTo) ? customTo : null;
      if (fromKey && toKey && fromKey > toKey) [fromKey, toKey] = [toKey, fromKey];
      const start = fromKey ? new Date(dateKeyToDate(fromKey).setHours(0, 0, 0, 0)) : null;
      const end = toKey ? new Date(dateKeyToDate(toKey).setHours(23, 59, 59, 999)) : null;
      return { startDate: start, endDate: end };
    }
    if (allTime) return { startDate: null, endDate: null };
    return { startDate: monthRange.startDate, endDate: monthRange.endDate };
  }, [hasCustomDates, customFrom, customTo, allTime, monthRange.startDate, monthRange.endDate]);

  const categoryLabels = useMemo(() => {
    const map = new Map();
    for (const c of expenseCategories) map.set(c.value, c.label);
    for (const c of incomeCategories) map.set(c.value, c.label);
    return map;
  }, [expenseCategories, incomeCategories]);

  const getCategoryLabel = useCallback((category) => (
    categoryLabels.get(category) ?? t(`categories.${category}`, { defaultValue: category })
  ), [categoryLabels, t]);

  const userId = ownerId;
  const [removedIds, setRemovedIds] = useState(() => new Set());
  const [searchTerm, setSearchTerm] = useState("");
  const { visibleTransactions, resultsReady, partial, pending, setHistoryIndex } = useTransactionHistory({
    searchTerm, userId, recentRevision, removedIds, startDate, endDate, reloadKey, fetchAllTransactions, setLoadError, t,
  });

  const {
    filteredTransactions: matchingTransactions,
    isSearching,
    selectedCategory,
    setSelectedCategory,
    selectedType,
    setSelectedType,
    sortBy,
    setSortBy,
    minAmount,
    setMinAmount,
    maxAmount,
    setMaxAmount,
  } = useTransactionFilter(
    visibleTransactions,
    { startDate, endDate },
    {
      searchTerm,
      setSearchTerm,
      getCategoryLabel,
      initialCategory: initialFilters.category,
      initialType: initialFilters.type,
    }
  );

  const filteredTransactions = resultsReady ? matchingTransactions : EMPTY_ROWS;
  const hasMore = filteredTransactions.length > visibleCount;
  const renderedRows = useMemo(() => filteredTransactions.slice(0, visibleCount), [filteredTransactions, visibleCount]);

  useEffect(() => {
    setVisibleCount(40);
    setSelectedIds(new Set());
    setBulkDeleteConfirm(false);
  }, [userId, startDate, endDate, selectedType, selectedCategory, searchTerm, minAmount, maxAmount, sortBy]);

  // Apply drill-down query parameters if the user navigates here again with new filters.
  const appliedSearchRef = useRef(routeSearch);
  const setMonth = monthRange.setMonth;
  useEffect(() => {
    if (appliedSearchRef.current === routeSearch) return;
    appliedSearchRef.current = routeSearch;
    const next = parseInitialFilters(routeSearch);
    setSelectedType(next.type);
    setSelectedCategory(next.category);
    setAllTime(next.allTime);
    setCustomFrom(next.from);
    setCustomTo(next.to);
    setMonth(next.month);
  }, [routeSearch, setSelectedType, setSelectedCategory, setMonth]);

  const sentinelRef = useRef(null);
  useEffect(() => {
    const target = sentinelRef.current;
    if (!target || !hasMore) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisibleCount((count) => count + 40);
    }, { rootMargin: "100px" });
    observer.observe(target);
    return () => observer.unobserve(target);
  }, [hasMore, visibleCount, loading]);

  useEffect(() => {
    if (!selectedTransaction || !resultsReady) return;
    const fresh = visibleTransactions.find((item) => item.id === selectedTransaction.id);
    if (!fresh) setSelectedTransaction(null);
    else if (fresh !== selectedTransaction) setSelectedTransaction(fresh);
  }, [visibleTransactions, selectedTransaction, resultsReady]);

  const formatGroupDate = useCallback((date) => formatGroupDateLabel(date, i18n.language, t), [i18n.language, t]);

  const handleDeleteClick = useCallback((transactionId) => {
    setDeleteConfirm(transactionId);
  }, []);

  const duplicate = useCallback(async (transaction) => {
    if (!transaction) return false;
    return addTransaction({
      type: transaction.type,
      amount: transaction.amount,
      description: transaction.description,
      date: transaction.date,
      category: transaction.category,
    });
  }, [addTransaction]);

  const handleDuplicate = useCallback(async () => {
    if (await duplicate(actionTransaction)) setActionTransaction(null);
  }, [actionTransaction, duplicate]);

  /**
   * Deletes are optimistic: the rows disappear at once and the server delete
   * runs when the undo toast closes (or when the app is closed meanwhile).
   */
  const deleteWithUndo = useCallback((ids, message) => {
    const restore = (restored) => setRemovedIds((previous) => {
      const next = new Set(previous);
      restored.forEach((id) => next.delete(id));
      return next;
    });
    setRemovedIds((previous) => {
      const next = new Set(previous);
      ids.forEach((id) => next.add(id));
      return next;
    });
    let undone = false;

    // Closing the app during the undo window must not leave the rows undeleted.
    const flushOnExit = (event) => {
      if (event.persisted || undone) return;
      window.removeEventListener("pagehide", flushOnExit);
      ids.forEach((id) => deleteTransaction(id, { silent: true }));
    };
    window.addEventListener("pagehide", flushOnExit);
    const stopListening = () => window.removeEventListener("pagehide", flushOnExit);

    const commit = async () => {
      for (const id of ids) {
        const ok = await deleteTransaction(id, { silent: true });
        // A failed delete brings the row back (the provider shows the error).
        if (!ok) restore([id]);
      }
    };

    notification.success(message, {
      duration: 6000,
      action: {
        label: t("notifications.undo"),
        onClick: () => {
          undone = true;
          stopListening();
          restore(ids);
        },
      },
      onClose: () => {
        stopListening();
        if (!undone) commit();
      },
    });
  }, [deleteTransaction, notification, t]);

  const confirmDelete = useCallback(() => {
    const id = deleteConfirm;
    if (!id) return;
    setDeleteConfirm(null);
    setSelectedTransaction((current) => (current?.id === id ? null : current));
    deleteWithUndo([id], t("notifications.deleteSuccess"));
  }, [deleteConfirm, deleteWithUndo, t]);

  const transactionToDelete = deleteConfirm
    ? visibleTransactions.find((item) => item.id === deleteConfirm) || transactions.find((item) => item.id === deleteConfirm)
    : null;

  const categories = useMemo(() => {
    const source = visibleTransactions.length > 0 ? visibleTransactions : transactions;
    const values = new Set([...expenseCategories, ...incomeCategories].map((item) => item.value));
    source.forEach((item) => values.add(item.category));
    if (selectedCategory && selectedCategory !== "all") values.add(selectedCategory);
    return [...values].sort((first, second) =>
      getCategoryLabel(first).localeCompare(getCategoryLabel(second)));
  }, [visibleTransactions, transactions, selectedCategory, getCategoryLabel, expenseCategories, incomeCategories]);

  const saveEdit = useCallback(async (target, payload) => {
    const success = await updateTransaction(target.id, payload);
    if (success) {
      setHistoryIndex((prev) => prev && prev.map((item) => (item.id === target.id ? { ...item, ...payload } : item)));
    }
    return success;
  }, [updateTransaction, setHistoryIndex]);

  const handleModalSubmit = useCallback(async (payload) => {
    if (editTransaction) return saveEdit(editTransaction, payload);
    return addTransaction(payload);
  }, [addTransaction, editTransaction, saveEdit]);

  const handleSelect = useCallback((transaction) => {
    if (selectionMode) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(transaction.id)) next.delete(transaction.id);
        else next.add(transaction.id);
        return next;
      });
      return;
    }
    if (isDesktop) setSelectedTransaction(transaction);
    else setActionTransaction(transaction);
  }, [isDesktop, selectionMode]);

  const exitSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  const selectedItems = useMemo(
    () => filteredTransactions.filter((item) => selectedIds.has(item.id)),
    [filteredTransactions, selectedIds]
  );

  const selectedTypes = useMemo(() => new Set(selectedItems.map((item) => item.type)), [selectedItems]);
  const hasMixedBulkTypes = selectedTypes.size > 1;
  const bulkCategories = useMemo(() => {
    if (selectedTypes.size === 1 && selectedTypes.has("income")) return incomeCategories;
    return expenseCategories;
  }, [selectedTypes, expenseCategories, incomeCategories]);

  const allVisibleSelected = filteredTransactions.length > 0 && filteredTransactions.every((item) => selectedIds.has(item.id));
  const toggleSelectAll = useCallback(() => {
    if (allVisibleSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(filteredTransactions.map((item) => item.id)));
  }, [allVisibleSelected, filteredTransactions]);

  const handleBulkCategory = useCallback(async (nextCategory) => {
    if (!nextCategory || !selectedItems.length || bulkBusy || hasMixedBulkTypes) return;
    setBulkBusy(true);
    let failed = 0;
    try {
      for (const item of selectedItems) {
        const ok = await updateTransaction(item.id, { category: nextCategory }, { silent: true });
        if (ok) {
          setHistoryIndex((prev) => prev && prev.map((row) => (row.id === item.id ? { ...row, category: nextCategory } : row)));
        } else {
          failed += 1;
        }
      }
      if (failed > 0) notification.error(t("notifications.updateError"));
      exitSelection();
    } finally {
      setBulkBusy(false);
    }
  }, [selectedItems, bulkBusy, hasMixedBulkTypes, updateTransaction, exitSelection, setHistoryIndex, notification, t]);

  const confirmBulkDelete = useCallback(() => {
    const ids = selectedItems.map((item) => item.id);
    setBulkDeleteConfirm(false);
    if (!ids.length) return;
    exitSelection();
    setSelectedTransaction((current) => (current && ids.includes(current.id) ? null : current));
    deleteWithUndo(ids, t("transactions.bulk.deleted", { count: ids.length }));
  }, [selectedItems, exitSelection, deleteWithUndo, t]);

  const loadedTotals = useMemo(() => filteredTransactions.reduce(
    (sum, item) => {
      const minor = Math.round(item.amount * 100);
      if (item.type === "income") sum.income += minor;
      else sum.expense += minor;
      return sum;
    },
    { income: 0, expense: 0 }
  ), [filteredTransactions]);
  const hasAmountFilter = Boolean(minAmount.trim() || maxAmount.trim());
  const totals = resultsReady && !partial && !loadError ? {
    count: filteredTransactions.length, income: loadedTotals.income / 100, expense: loadedTotals.expense / 100,
  } : null;

  const handleRefresh = useCallback(async () => {
    if (!userId) return;
    if (currentUser && (typeof navigator === "undefined" || navigator.onLine !== false)) {
      await syncOfflineQueue?.();
      const { TransactionService } = await import("../../services/transactionService.jsx");
      TransactionService.invalidateCache();
    }
    setReloadKey((value) => value + 1);
  }, [userId, currentUser, syncOfflineQueue]);

  const groupedTransactions = useMemo(() => (
    isSearching
      ? groupTransactionsByMonth(filteredTransactions, i18n.language)
      : groupTransactionsByDate(filteredTransactions, formatGroupDate)
  ), [isSearching, filteredTransactions, i18n.language, formatGroupDate]);

  const showPanel = isDesktop && selectedTransaction && !selectionMode;
  const activeSelectedId = showPanel ? selectedTransaction.id : null;
  const isTransactionSelected = useCallback(
    (transaction) => (selectionMode ? selectedIds.has(transaction.id) : activeSelectedId === transaction.id),
    [selectionMode, selectedIds, activeSelectedId]
  );

  if (loading) {
    return (
      <div className="page-shell">
        <Skeleton height={44} width={220} borderRadius={12} />
        <Skeleton height={48} borderRadius={16} />
        {[...Array(3)].map((_, idx) => (
          <div key={idx} className="space-y-2">
            <Skeleton width={140} height={16} />
            <Skeleton height={140} borderRadius={18} />
          </div>
        ))}
      </div>
    );
  }

  if (!userId) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="space-y-3 text-center">
          <h2 className="text-2xl font-bold">{t("transactions.accessRequired")}</h2>
          <p className="text-muted-foreground">{t("transactions.loginRequired")}</p>
        </div>
      </div>
    );
  }

  const isAmountSorted = sortBy !== "date-desc";
  const hasAdvancedActive = hasCustomDates || hasAmountFilter;
  const hasFilters = searchTerm || selectedCategory !== "all" || selectedType !== "all" || isAmountSorted || hasAdvancedActive;
  const advancedCount = Number(Boolean(hasCustomDates)) + Number(Boolean(hasAmountFilter));
  const activeFilterCount = [searchTerm.trim(), selectedCategory !== "all", selectedType !== "all", isAmountSorted]
    .filter(Boolean).length + advancedCount;
  const resetFilters = () => {
    setSearchTerm("");
    setSelectedCategory("all");
    setSelectedType("all");
    setSortBy("date-desc");
    setCustomFrom("");
    setCustomTo("");
    setMinAmount("");
    setMaxAmount("");
  };

  const desktopWorkspace = isDesktop && desktopPointer && (document.documentElement.dataset.mode !== "mobile" || document.documentElement.dataset.host === "macos");
  const showWorkspaceSummary = (desktopWorkspace || (fitScreen && landscape)) && !showPanel;
  const summary = (
    <TransactionTotalsCard
      monthRange={monthRange}
      disabled={allTime || isSearching || hasCustomDates}
      totals={totals}
    />
  );

  return (
    <PullToRefresh onRefresh={handleRefresh} disabled={loading} className={cn("transactions-workspace workspace-width", fitScreen && "transactions-fit")}>
    <div className="transactions-layout flex w-full gap-6">
      <div className="transactions-main min-w-0 flex-1 space-y-4">
        {loadError && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            <span>{loadError}</span>
            <Button variant="outline" size="sm" onClick={() => setReloadKey((value) => value + 1)}>{t("common.retry")}</Button>
          </div>
        )}

        <header className="mobile-glass-header flex items-center justify-between gap-2">
          <h1 className="min-w-0 truncate pl-1 text-[1.75rem] font-extrabold leading-tight md:pl-0 md:text-3xl">{t("transactions.title")}</h1>
          <div className="flex shrink-0 items-center gap-1.5">
            <HeaderPrivacyButton />
            <HeaderProfileButton />
          </div>
        </header>

        <div className="space-y-3">
          <TransactionFilters
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            isSearching={isSearching}
            isLoadingHistory={Boolean(searchTerm.trim()) && pending}
            showAdvancedFilters={showAdvancedFilters}
            setShowAdvancedFilters={setShowAdvancedFilters}
            hasAdvancedActive={hasAdvancedActive}
            advancedCount={advancedCount}
            activeFilterCount={activeFilterCount}
            selectedType={selectedType}
            setSelectedType={setSelectedType}
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory}
            categories={categories}
            getCategoryLabel={getCategoryLabel}
            sortBy={sortBy}
            setSortBy={setSortBy}
            isAmountSorted={isAmountSorted}
            allTime={allTime}
            setAllTime={setAllTime}
            selectionMode={selectionMode}
            onToggleSelection={() => (selectionMode ? exitSelection() : setSelectionMode(true))}
            hasFilters={Boolean(hasFilters)}
            onReset={resetFilters}
            customFrom={customFrom}
            setCustomFrom={setCustomFrom}
            customTo={customTo}
            setCustomTo={setCustomTo}
            minAmount={minAmount}
            setMinAmount={setMinAmount}
            maxAmount={maxAmount}
            setMaxAmount={setMaxAmount}
            currencyLabel={currencyLabel}
          />
          {selectionMode && (
            <TransactionBulkBar
              selectedItems={selectedItems}
              canSelectAll={!pending && !partial && !loadError && filteredTransactions.length > 0}
              allVisibleSelected={allVisibleSelected}
              toggleSelectAll={toggleSelectAll}
              bulkBusy={bulkBusy}
              hasMixedBulkTypes={hasMixedBulkTypes}
              bulkCategories={bulkCategories}
              handleBulkCategory={handleBulkCategory}
              onDelete={() => setBulkDeleteConfirm(true)}
              onClose={exitSelection}
            />
          )}
        </div>

        {!showWorkspaceSummary && summary}
        {partial && <PartialDataNotice />}

        <div className="transactions-scroll-pane space-y-5 pb-6">
          <TransactionGroups
            filteredTransactions={renderedRows}
            groupedTransactions={groupedTransactions}
            isAmountSorted={isAmountSorted}
            isSearching={isSearching}
            resultsReady={resultsReady}
            loadError={loadError}
            hasFilters={Boolean(hasFilters)}
            getCategoryLabel={getCategoryLabel}
            handleSelect={handleSelect}
            handleDeleteClick={handleDeleteClick}
            isSelected={isTransactionSelected}
          />

          {canAdd && resultsReady && !hasMore && (
            <FitRoom>
              <section className="surface p-2" aria-label={t("dashboard.quickAdd")}>
                <QuickAddForm visible />
              </section>
            </FitRoom>
          )}

          {hasMore && <div ref={sentinelRef} className="h-1" aria-hidden="true" />}
        </div>
      </div>

      {showWorkspaceSummary && (
        <aside className="transactions-sidebar">
          {summary}
        </aside>
      )}

      {showPanel && (
        <TransactionInspector
          selectedTransaction={selectedTransaction}
          onClose={() => setSelectedTransaction(null)}
          onDuplicate={duplicate}
          onMakeRecurring={setRecurringTransaction}
          onDelete={setDeleteConfirm}
          onSave={saveEdit}
        />
      )}

      <TransactionModal
        show={!!editTransaction}
        onClose={() => setEditTransaction(null)}
        onSubmit={handleModalSubmit}
        onMakeRecurring={(transaction) => {
          setEditTransaction(null);
          setRecurringTransaction(transaction);
        }}
        transaction={editTransaction}
      />

      <TransactionActionsDialog
        transaction={actionTransaction}
        onClose={() => setActionTransaction(null)}
        onEdit={(transaction) => {
          setEditTransaction(transaction);
          setActionTransaction(null);
        }}
        onDuplicate={handleDuplicate}
        onMakeRecurring={(transaction) => {
          setRecurringTransaction(transaction);
          setActionTransaction(null);
        }}
        onDelete={(transactionId) => {
          setDeleteConfirm(transactionId);
          setActionTransaction(null);
        }}
      />

      <MakeRecurringSheet
        transaction={recurringTransaction}
        onClose={() => setRecurringTransaction(null)}
      />

      <DeleteTransactionDialog
        open={!!deleteConfirm}
        transaction={transactionToDelete}
        formatDate={formatGroupDate}
        getCategoryLabel={getCategoryLabel}
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={confirmDelete}
      />

      <BulkDeleteDialog
        open={bulkDeleteConfirm}
        count={selectedItems.length}
        onCancel={() => setBulkDeleteConfirm(false)}
        onConfirm={confirmBulkDelete}
      />
    </div>
    </PullToRefresh>
  );
};

export default TransactionList;
