import { useMemo } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiArrowDownLeft, FiArrowUpRight, FiRotateCcw, FiStar } from "react-icons/fi";
import Sheet from "../ui/sheet";
import { Button } from "../ui/button";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useCategories } from "../../utils/categories.jsx";
import { favoriteToDraft, lastMovement } from "../../utils/favorites.js";
import formatCurrency, { formatSignedAmount } from "../../utils/formatCurrency.jsx";
import { getTransactionAmountMinor, minorToMajor } from "../../utils/money.js";
import { hapticTap } from "../../platform/haptics.js";

/**
 * What a long press on "+" offers: a new expense or income, the last
 * movement again and the saved favorites, each opening the form already
 * filled in, so a coffee or a fuel stop takes two taps.
 */
const QuickActionsSheet = ({ open, onClose, onAdd, onManageFavorites }) => {
  const { t } = useTranslation();
  const { transactions = [] } = useUnifiedTransactions();
  const { preferences } = usePlanning();
  const { expenseCategories = [], incomeCategories = [] } = useCategories();
  const favorites = preferences?.favorites || [];
  const last = useMemo(() => lastMovement(transactions), [transactions]);
  const labelOf = (value) => [...expenseCategories, ...incomeCategories].find((item) => item.value === value)?.label || value;

  const start = (draft) => {
    hapticTap();
    onClose();
    onAdd(draft);
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t("quickActions.title")} description={t("quickActions.hint")}>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="h-14 justify-start gap-2" onClick={() => start({ type: "expense" })} data-testid="quick-expense">
          <FiArrowUpRight className="h-5 w-5 text-warning-strong" aria-hidden="true" />
          {t("quickActions.expense")}
        </Button>
        <Button variant="outline" className="h-14 justify-start gap-2" onClick={() => start({ type: "income" })} data-testid="quick-income">
          <FiArrowDownLeft className="h-5 w-5 text-income" aria-hidden="true" />
          {t("quickActions.income")}
        </Button>
      </div>

      {last && (
        <button
          type="button"
          onClick={() => start({
            type: last.type,
            description: last.description,
            category: last.category,
            amount: String(minorToMajor(getTransactionAmountMinor(last))),
          })}
          className="flex w-full items-center gap-3 rounded-2xl border border-border px-3 py-3 text-left transition hover:bg-muted/60"
          data-testid="quick-repeat"
        >
          <FiRotateCcw className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[13px] font-semibold text-muted-foreground">{t("quickActions.repeat")}</span>
            <span className="truncate text-[15px] font-semibold">{last.description}</span>
          </span>
          <span data-amount="true" className="shrink-0 text-sm font-bold tabular-nums">
            {formatSignedAmount(minorToMajor(getTransactionAmountMinor(last)), last.type)}
          </span>
        </button>
      )}

      <section aria-labelledby="quick-favorites" className="space-y-2">
        <div className="flex items-baseline justify-between gap-3 px-1">
          <h3 id="quick-favorites" className="font-sans text-xs font-extrabold uppercase tracking-[0.06em] text-muted-foreground">{t("favorites.title")}</h3>
          {onManageFavorites && (
            <button type="button" onClick={() => { onClose(); onManageFavorites(); }} className="text-sm font-semibold text-primary hover:underline">
              {t("quickActions.manage")}
            </button>
          )}
        </div>
        {favorites.length > 0 ? (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border" data-testid="quick-favorites-list">
            {favorites.map((favorite) => (
              <li key={favorite.id}>
                <button
                  type="button"
                  onClick={() => start(favoriteToDraft(favorite))}
                  className="flex w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-muted/60"
                >
                  <FiStar className="h-4 w-4 shrink-0 fill-current text-warning-strong" aria-hidden="true" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[15px] font-semibold">{favorite.description}</span>
                    <span className="truncate text-xs text-muted-foreground">{labelOf(favorite.category)}</span>
                  </span>
                  <span data-amount="true" className="shrink-0 text-sm font-semibold tabular-nums text-muted-foreground">
                    {favorite.amountMinor ? formatCurrency(minorToMajor(favorite.amountMinor)) : t("favorites.anyAmount")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl bg-muted/60 p-3 text-sm text-muted-foreground">{t("quickActions.noFavorites")}</p>
        )}
      </section>
    </Sheet>
  );
};

QuickActionsSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onAdd: PropTypes.func.isRequired,
  onManageFavorites: PropTypes.func,
};

export default QuickActionsSheet;
