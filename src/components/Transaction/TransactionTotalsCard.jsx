import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import MonthSwitcher from "../ui/MonthSwitcher.jsx";
import { formatSignedAmount } from "../../utils/formatCurrency.jsx";

/** Count, income and expenses of the filtered period, with its month switcher. */
const TransactionTotalsCard = ({ monthRange, disabled, totals }) => {
  const { t } = useTranslation();
  return (
    <div className="transaction-totals-card surface overflow-hidden">
      <div className="transaction-period-bar flex items-center justify-center border-b border-border/70 px-2 py-1">
        <MonthSwitcher
          size="sm"
          month={monthRange.month}
          onPrevious={monthRange.goToPrevious}
          onNext={monthRange.goToNext}
          canGoNext={monthRange.canGoNext}
          disabled={disabled}
          className="transactions-month-switcher"
        />
      </div>
      <div className="transaction-totals grid grid-cols-3 divide-x divide-border py-3 text-center">
        <div className="flex flex-col justify-between gap-0.5 px-2">
          <p className="text-xs font-semibold text-muted-foreground">{t("transactions.summary.label")}</p>
          <p className="font-display text-base font-bold tabular-nums tracking-[-0.01em] sm:text-lg">{totals?.count ?? "—"}</p>
        </div>
        <div className="flex flex-col justify-between gap-0.5 px-2">
          <p className="text-xs font-semibold text-muted-foreground">{t("dashboard.income")}</p>
          <p className="amount truncate text-base text-income sm:text-lg">{totals ? formatSignedAmount(totals.income, "income") : "—"}</p>
        </div>
        <div className="flex flex-col justify-between gap-0.5 px-2">
          <p className="text-xs font-semibold text-muted-foreground">{t("dashboard.expenses")}</p>
          <p className="amount truncate text-base sm:text-lg">{totals ? formatSignedAmount(totals.expense, "expense") : "—"}</p>
        </div>
      </div>
    </div>
  );
};

TransactionTotalsCard.propTypes = {
  monthRange: PropTypes.shape({
    month: PropTypes.instanceOf(Date),
    goToPrevious: PropTypes.func.isRequired,
    goToNext: PropTypes.func.isRequired,
    canGoNext: PropTypes.bool,
  }).isRequired,
  disabled: PropTypes.bool,
  totals: PropTypes.shape({ count: PropTypes.number, income: PropTypes.number, expense: PropTypes.number }),
};

export default TransactionTotalsCard;
