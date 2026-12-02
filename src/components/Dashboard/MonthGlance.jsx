import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import formatCurrency from "../../utils/formatCurrency.jsx";

/**
 * Three figures about the month so far. Fills the room a short list of
 * movements leaves at the bottom of its card on a screen the overview fits.
 */
const MonthGlance = ({ stats, className = "" }) => {
  const { t } = useTranslation();
  const largest = stats.largestExpense;
  const figures = [
    [t("glance.perDay"), formatCurrency(stats.dailyAverageExpense || 0), true],
    [t("glance.count"), String(stats.transactionCount || 0), false],
    [t("dashboard.largestExpense"), largest ? formatCurrency(largest.amount) : "—", Boolean(largest), largest?.description],
  ];
  return (
    <div className={`month-glance ${className}`} data-testid="month-glance">
      <p className="px-1 text-sm font-semibold text-muted-foreground">{t("glance.title")}</p>
      <dl className="grid grid-cols-3 gap-2">
        {figures.map(([label, value, isAmount, note]) => (
          <div key={label} className="flex min-w-0 flex-col justify-between gap-1 rounded-2xl bg-muted/60 px-3 py-2.5">
            <dt className="truncate text-xs font-semibold text-muted-foreground">{label}</dt>
            <dd className="min-w-0">
              <span className={isAmount ? "amount block truncate text-lg" : "block truncate font-display text-lg font-bold"}>{value}</span>
              {note && <span className="block truncate text-xs font-medium text-muted-foreground">{note}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
};

MonthGlance.propTypes = {
  stats: PropTypes.shape({
    dailyAverageExpense: PropTypes.number,
    transactionCount: PropTypes.number,
    largestExpense: PropTypes.shape({ amount: PropTypes.number, description: PropTypes.string }),
  }).isRequired,
  className: PropTypes.string,
};

export default MonthGlance;
