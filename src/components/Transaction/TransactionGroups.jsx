import { memo } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import SwipeableTransactionCard from "./SwipeableTransactionCard.jsx";
import { formatRowDate, groupNetAmount } from "../../utils/transactionGrouping.js";
import { formatSignedAmount } from "../../utils/formatCurrency.jsx";
import { cn } from "../../lib/utils.js";

/**
 * The movements of the list. One view everywhere: grouped cards (by day, or
 * by month while searching), or a single card when sorted by amount.
 */
const TransactionGroups = ({
  filteredTransactions, groupedTransactions, isAmountSorted, isSearching, resultsReady, loadError, hasFilters,
  getCategoryLabel, handleSelect, handleDeleteClick, isSelected,
}) => {
  const { t, i18n } = useTranslation();
  let remaining = filteredTransactions.length;
  return (
    filteredTransactions.length > 0 && isAmountSorted ? (
      <section aria-label={t("transactions.sort.label")} className="surface overflow-hidden px-2 [&>:first-child>.swipe-divider]:hidden">
        {filteredTransactions.map((transaction) => (
          <SwipeableTransactionCard
            key={transaction.id}
            transaction={transaction}
            meta={`${getCategoryLabel(transaction.category)} · ${formatRowDate(transaction.date, i18n.language, t)}`}
            onSelect={handleSelect}
            onDelete={handleDeleteClick}
            selected={isSelected(transaction)}
          />
        ))}
      </section>
    ) : groupedTransactions.length > 0 ? (
      groupedTransactions.map((group) => {
        if (remaining <= 0) return null;
        const rows = group.transactions.slice(0, remaining);
        remaining -= rows.length;
        const net = groupNetAmount(group.transactions);
        return (
          <section key={group.date.toISOString()} aria-label={group.displayDate} className="tx-group space-y-2">
            <div className="flex items-baseline justify-between px-1 text-sm font-bold text-muted-foreground">
              <h2 className="font-sans text-sm font-bold uppercase tracking-wide">{group.displayDate}</h2>
              <span data-amount="true" className={cn("tabular-nums", net > 0 && "text-income")}>{formatSignedAmount(net, net >= 0 ? "income" : "expense")}</span>
            </div>
            <div className="surface overflow-hidden px-2 [&>:first-child>.swipe-divider]:hidden">
              {rows.map((transaction) => (
                <SwipeableTransactionCard
                  key={transaction.id}
                  transaction={transaction}
                  meta={isSearching
                    ? `${getCategoryLabel(transaction.category)} · ${formatRowDate(transaction.date, i18n.language, t)}`
                    : getCategoryLabel(transaction.category)}
                  onSelect={handleSelect}
                  onDelete={handleDeleteClick}
                  selected={isSelected(transaction)}
                />
              ))}
            </div>
          </section>
        );
      })
    ) : !resultsReady ? (
      !loadError && <p role="status" className="py-6 text-center text-sm text-muted-foreground">{t("loading")}</p>
    ) : (
      <div className="surface px-6 py-12 text-center">
        <h2 className="text-lg font-bold">{t("transactions.empty.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {hasFilters ? t("transactions.empty.tryFilters") : t("transactions.empty.addFirst")}
        </p>
      </div>
    )
  );
};

TransactionGroups.propTypes = {
  filteredTransactions: PropTypes.array.isRequired,
  groupedTransactions: PropTypes.array.isRequired,
  isAmountSorted: PropTypes.bool,
  isSearching: PropTypes.bool,
  resultsReady: PropTypes.bool,
  loadError: PropTypes.string,
  hasFilters: PropTypes.bool,
  getCategoryLabel: PropTypes.func.isRequired,
  handleSelect: PropTypes.func.isRequired,
  handleDeleteClick: PropTypes.func.isRequired,
  isSelected: PropTypes.func.isRequired,
};

export default memo(TransactionGroups);
