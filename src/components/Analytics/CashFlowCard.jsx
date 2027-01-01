import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiShare, FiX } from "react-icons/fi";
import CashFlowChart from "./CashFlowChart.jsx";
import { Button } from "../ui/button";
import { Link } from "../../router/RouterProvider";
import { formatShare } from "../../utils/cashFlow.js";

/** The cash flow of the period, with a line of detail about the chosen flow. */
const CashFlowCard = ({ flow, labelOf, formatAmount, hideAmounts, onShare, onOpenCategory, renderDelta, showBudgetInvite }) => {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);
  const node = flow && [...flow.sources, ...flow.destinations].find((item) => item.key === selected);
  const overspent = flow?.balanceMinor < 0;

  useEffect(() => {
    if (!selected) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) setSelected(null);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [selected]);

  return (
    <section className="analytics-flow surface space-y-4 p-4 sm:p-6" aria-labelledby="flow-title" data-testid="cash-flow">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="flow-title" className="text-lg font-bold">{t("analytics.flow.title")}</h2>
          {flow && (
            <p className="text-[13px] font-medium text-muted-foreground">
              {t(overspent ? "dashboard.expenses" : "dashboard.income")}{" "}
              <span data-amount="true" className="tabular-nums">{formatAmount(flow.totalMinor)}</span>
            </p>
          )}
        </div>
        {flow && (
          <Button variant="outline" size="icon" className="shrink-0" onClick={onShare} aria-label={t("analytics.flow.share")} title={t("analytics.flow.share")}>
            <FiShare aria-hidden="true" />
          </Button>
        )}
      </div>
      {flow ? (
        <>
          <CashFlowChart
            flow={flow}
            label={t("analytics.flow.title")}
            labelOf={labelOf}
            formatAmount={formatAmount}
            hideAmounts={hideAmounts}
            selected={selected}
            onSelect={setSelected}
            renderExtra={renderDelta}
          />
          <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-muted/60 px-3.5 py-2.5 text-sm" aria-live="polite" data-testid="cash-flow-detail">
            {node ? (
              <>
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <strong className="font-bold">{labelOf(node)}</strong>
                  <span data-amount="true" className="tabular-nums">{formatAmount(node.amountMinor)}</span>
                  <span className="text-muted-foreground">
                    {t(overspent ? "analytics.flow.ofExpenses" : "analytics.flow.ofIncome", { share: formatShare(node.amountMinor, flow.totalMinor) })}
                  </span>
                  {renderDelta(node)}
                </span>
                <span className="flex items-center gap-2">
                  {node.kind === "category" && (
                    <button type="button" className="-my-1 py-1 font-semibold text-primary hover:underline" onClick={() => onOpenCategory(node)}>
                      {t("analytics.flow.view")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="-my-1.5 -mr-1.5 flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setSelected(null)}
                    aria-label={t("analytics.flow.clear")}
                    title={t("analytics.flow.clear")}
                  >
                    <FiX aria-hidden="true" />
                  </button>
                </span>
              </>
            ) : (
              <span data-amount="true">
                {t(overspent ? "analytics.flow.overSummary" : "analytics.flow.leftSummary", {
                  amount: formatAmount(Math.abs(flow.balanceMinor)),
                  share: formatShare(Math.max(0, flow.balanceMinor), flow.totalMinor),
                })}
              </span>
            )}
          </div>
          {showBudgetInvite && flow.expenseMinor > 0 && (
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-accent px-3 py-2.5 text-[13px] text-accent-foreground">
              <span className="text-foreground/80">{t("budgets.invite")}</span>
              <Link to="/budgets" className="font-bold hover:underline">{t("budgets.inviteAction")}</Link>
            </p>
          )}
        </>
      ) : (
        <p className="py-4 text-sm text-muted-foreground">{t("analytics.noExpenseData")}</p>
      )}
    </section>
  );
};

CashFlowCard.propTypes = {
  flow: PropTypes.object,
  labelOf: PropTypes.func.isRequired,
  formatAmount: PropTypes.func.isRequired,
  hideAmounts: PropTypes.bool,
  onShare: PropTypes.func.isRequired,
  onOpenCategory: PropTypes.func.isRequired,
  renderDelta: PropTypes.func.isRequired,
  showBudgetInvite: PropTypes.bool,
};

export default CashFlowCard;
