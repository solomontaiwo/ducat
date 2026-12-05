import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiChevronDown, FiTrash2 } from "react-icons/fi";
import { Button } from "../ui/button";

/** Actions on the movements selected in the list: recategorize and delete. */
const TransactionBulkBar = ({
  selectedItems, canSelectAll, allVisibleSelected, toggleSelectAll, bulkBusy,
  hasMixedBulkTypes, bulkCategories, handleBulkCategory, onDelete, onClose,
}) => {
  const { t } = useTranslation();
  return (
    <div
      data-testid="bulk-action-bar"
      className="surface flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
    >
      <div className="flex items-center gap-2">
        <span className="font-bold tabular-nums">
          {t("transactions.bulk.selected", { count: selectedItems.length })}
        </span>
        {canSelectAll && (
          <Button type="button" size="sm" variant="ghost" onClick={toggleSelectAll} disabled={bulkBusy}>
            {allVisibleSelected ? t("transactions.bulk.clearAll") : t("transactions.bulk.selectAll")}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative shrink-0">
          <select
            aria-label={t("transactions.bulk.recategorize")}
            defaultValue=""
            disabled={!selectedItems.length || bulkBusy || hasMixedBulkTypes}
            onChange={(event) => {
              const value = event.target.value;
              event.target.value = "";
              handleBulkCategory(value);
            }}
            className="chip h-9 appearance-none pr-8 text-xs"
          >
            <option value="" disabled>{hasMixedBulkTypes ? t("transactions.bulk.mixedTypes") : t("transactions.bulk.recategorize")}</option>
            {bulkCategories.map((cat) => (
              <option key={cat.value} value={cat.value}>{cat.label}</option>
            ))}
          </select>
          <FiChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        </label>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          disabled={!selectedItems.length || bulkBusy}
          onClick={onDelete}
        >
          <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
          {t("transactions.actions.delete")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={bulkBusy}>
          {t("common.close")}
        </Button>
      </div>
    </div>
  );
};

TransactionBulkBar.propTypes = {
  selectedItems: PropTypes.array.isRequired,
  canSelectAll: PropTypes.bool,
  allVisibleSelected: PropTypes.bool,
  toggleSelectAll: PropTypes.func.isRequired,
  bulkBusy: PropTypes.bool,
  hasMixedBulkTypes: PropTypes.bool,
  bulkCategories: PropTypes.arrayOf(PropTypes.shape({ value: PropTypes.string, label: PropTypes.string })).isRequired,
  handleBulkCategory: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default TransactionBulkBar;
