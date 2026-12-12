import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiCheckSquare, FiChevronDown, FiSearch, FiSliders, FiX } from "react-icons/fi";
import { Input } from "../ui/input";
import { cn } from "../../lib/utils.js";
import { dismissKeyboardOnEnter } from "../../platform/native.js";

const TYPE_FILTERS = ["all", "expense", "income"];

/** Search, type/category/order chips and the advanced filters of the movement list. */
const TransactionFilters = ({
  searchTerm, setSearchTerm, isSearching, isLoadingHistory,
  showAdvancedFilters, setShowAdvancedFilters, hasAdvancedActive, advancedCount = 0, activeFilterCount = 0,
  selectedType, setSelectedType, selectedCategory, setSelectedCategory, categories, getCategoryLabel,
  sortBy, setSortBy, isAmountSorted, allTime, setAllTime, selectionMode, onToggleSelection,
  hasFilters, onReset, customFrom, setCustomFrom, customTo, setCustomTo,
  minAmount, setMinAmount, maxAmount, setMaxAmount, currencyLabel,
}) => {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex items-center gap-2">
      <label className="relative block min-w-0 flex-1">
        <span className="sr-only">{t("searchTransactions")}</span>
        <FiSearch className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          type="search"
          enterKeyHint="search"
          onKeyDown={dismissKeyboardOnEnter}
          className="h-12 w-full rounded-2xl border border-input bg-card pl-11 pr-4 text-base outline-none transition placeholder:text-muted-foreground/80 focus-visible:ring-2 focus-visible:ring-ring"
          placeholder={t("searchPlaceholder")}
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          aria-describedby={isSearching ? "search-scope-help" : undefined}
        />
      </label>
      <button
        type="button"
        className="chip filters-toggle-btn relative shrink-0"
        aria-pressed={showAdvancedFilters || hasAdvancedActive}
        aria-label={advancedCount ? t("transactions.filters.advancedActive", { count: advancedCount }) : undefined}
        onClick={() => setShowAdvancedFilters((open) => !open)}
        data-testid="toggle-advanced-filters"
      >
        <FiSliders className="h-4 w-4" aria-hidden="true" />
        <span className="filters-toggle-label">{t("transactions.filters.advanced")}</span>
        {hasAdvancedActive && (
          <span
            className="filters-toggle-dot flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold leading-none text-primary-foreground"
            aria-hidden="true"
            data-testid="advanced-filters-count"
          >
            {advancedCount || ""}
          </span>
        )}
      </button>
      </div>
      {isSearching && (
        <p id="search-scope-help" className="px-1 text-xs font-medium text-muted-foreground" aria-live="polite">
          {isLoadingHistory ? t("transactions.searchLoading") : t("transactions.searchScope")}
        </p>
      )}

      <div className="scroll-row-bleed scroll-row-fade flex items-center gap-2 overflow-x-auto overflow-y-hidden pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0" data-swipe-ignore="true">
        {hasFilters && (
          <button
            type="button"
            className="chip shrink-0 text-muted-foreground"
            onClick={onReset}
            data-testid="reset-filters"
          >
            <FiX className="h-3.5 w-3.5" aria-hidden="true" />
            {activeFilterCount > 0 ? t("transactions.filters.resetCount", { count: activeFilterCount }) : t("transactions.filters.reset")}
          </button>
        )}
        {TYPE_FILTERS.map((type) => (
          <button
            key={type}
            type="button"
            className="chip"
            aria-pressed={selectedType === type}
            onClick={() => setSelectedType(type)}
          >
            {t(`transactions.filters.type.${type}`)}
          </button>
        ))}
        <label className="relative inline-flex shrink-0 items-center">
          <span className="sr-only">{t("transactions.filters.category")}</span>
          <select
            value={selectedCategory}
            onChange={(event) => setSelectedCategory(event.target.value)}
            data-active={selectedCategory !== "all"}
            className="chip appearance-none pr-9 text-sm"
          >
            <option value="all">{t("transactions.filters.allCategories")}</option>
            {categories.map((category) => (
              <option key={category} value={category}>{getCategoryLabel(category)}</option>
            ))}
          </select>
          <FiChevronDown className={cn("pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2", selectedCategory !== "all" ? "text-background" : "text-muted-foreground")} aria-hidden="true" />
        </label>
        <label className="relative inline-flex shrink-0 items-center">
          <span className="sr-only">{t("transactions.sort.label")}</span>
          <select
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value)}
            data-active={isAmountSorted}
            className="chip appearance-none pr-9 text-sm"
            aria-label={t("transactions.sort.label")}
          >
            <option value="date-desc">{t("transactions.sort.dateDesc")}</option>
            <option value="amount-desc">{t("transactions.sort.amountDesc")}</option>
            <option value="amount-asc">{t("transactions.sort.amountAsc")}</option>
          </select>
          <FiChevronDown className={cn("pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2", isAmountSorted ? "text-background" : "text-muted-foreground")} aria-hidden="true" />
        </label>
        <button type="button" className="chip" aria-pressed={allTime || isSearching} disabled={isSearching} onClick={() => setAllTime((value) => !value)}>
          {t("transactions.filters.allTime")}
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={selectionMode}
          onClick={onToggleSelection}
          data-testid="toggle-bulk-select"
        >
          <FiCheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
          {t("transactions.bulk.select")}
        </button>
      </div>
      {showAdvancedFilters && (
        <div data-testid="advanced-filters-panel" className="surface grid grid-cols-2 gap-3 p-3.5 sm:grid-cols-4">
          <label className="col-span-2 flex min-w-0 flex-col gap-1 overflow-hidden text-xs font-semibold text-muted-foreground sm:col-span-1">
            {t("analytics.from")}
            <Input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className="block h-10 min-w-0 max-w-full appearance-none text-sm" />
          </label>
          <label className="col-span-2 flex min-w-0 flex-col gap-1 overflow-hidden text-xs font-semibold text-muted-foreground sm:col-span-1">
            {t("analytics.to")}
            <Input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} className="block h-10 min-w-0 max-w-full appearance-none text-sm" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {t("transactions.filters.minAmount", { symbol: currencyLabel })}
            <Input
              inputMode="decimal"
              placeholder="0"
              value={minAmount}
              onChange={(event) => setMinAmount(event.target.value.replace(/[^0-9.,]/g, ""))}
              className="h-10 text-sm tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {t("transactions.filters.maxAmount", { symbol: currencyLabel })}
            <Input
              inputMode="decimal"
              placeholder="—"
              value={maxAmount}
              onChange={(event) => setMaxAmount(event.target.value.replace(/[^0-9.,]/g, ""))}
              className="h-10 text-sm tabular-nums"
            />
          </label>
        </div>
      )}
    </>
  );
};

TransactionFilters.propTypes = {
  searchTerm: PropTypes.string.isRequired,
  setSearchTerm: PropTypes.func.isRequired,
  isSearching: PropTypes.bool,
  isLoadingHistory: PropTypes.bool,
  showAdvancedFilters: PropTypes.bool,
  setShowAdvancedFilters: PropTypes.func.isRequired,
  hasAdvancedActive: PropTypes.bool,
  advancedCount: PropTypes.number,
  activeFilterCount: PropTypes.number,
  selectedType: PropTypes.string.isRequired,
  setSelectedType: PropTypes.func.isRequired,
  selectedCategory: PropTypes.string.isRequired,
  setSelectedCategory: PropTypes.func.isRequired,
  categories: PropTypes.arrayOf(PropTypes.string).isRequired,
  getCategoryLabel: PropTypes.func.isRequired,
  sortBy: PropTypes.string.isRequired,
  setSortBy: PropTypes.func.isRequired,
  isAmountSorted: PropTypes.bool,
  allTime: PropTypes.bool,
  setAllTime: PropTypes.func.isRequired,
  selectionMode: PropTypes.bool,
  onToggleSelection: PropTypes.func.isRequired,
  hasFilters: PropTypes.bool,
  onReset: PropTypes.func.isRequired,
  customFrom: PropTypes.string.isRequired,
  setCustomFrom: PropTypes.func.isRequired,
  customTo: PropTypes.string.isRequired,
  setCustomTo: PropTypes.func.isRequired,
  minAmount: PropTypes.string.isRequired,
  setMinAmount: PropTypes.func.isRequired,
  maxAmount: PropTypes.string.isRequired,
  setMaxAmount: PropTypes.func.isRequired,
  currencyLabel: PropTypes.string,
};

export default TransactionFilters;
