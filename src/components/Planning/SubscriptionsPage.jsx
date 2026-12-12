import { useMemo, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiRepeat } from "react-icons/fi";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { Link } from "../../router/RouterProvider";
import BackButton from "./BackButton.jsx";
import { CategoryBadge } from "../Transaction/TransactionRow.jsx";
import formatCurrency from "../../utils/formatCurrency.jsx";
import { minorToMajor } from "../../utils/money.js";
import { buildSubscriptions, SUBSCRIPTION_CATEGORY } from "../../utils/subscriptions.js";
import { formatGroupDate } from "../../utils/transactionGrouping.js";
import { dateKeyToDate } from "../../utils/dateUtils.js";
import { cn } from "../../lib/utils.js";

/**
 * Subscriptions and fixed costs in one list, built from the recurring
 * expenses: the monthly and yearly cost of each whatever its frequency, the
 * next charge and the totals. Paused rules stay listed but out of the totals.
 */
const SubscriptionsPage = ({ embedded = false }) => {
  const { t, i18n } = useTranslation();
  const { recurring } = usePlanning();
  const hasSubscriptions = recurring.some((rule) => rule.type === "expense" && rule.category === SUBSCRIPTION_CATEGORY);
  const [scope, setScope] = useState(null);
  const onlySubscriptions = (scope ?? (hasSubscriptions ? "subscriptions" : "all")) === "subscriptions";
  const { items, monthlyMinor, yearlyMinor } = useMemo(
    () => buildSubscriptions(recurring, { onlySubscriptions }),
    [recurring, onlySubscriptions]
  );

  return (
    <div className={cn("subscriptions-workspace w-full space-y-5 md:space-y-6", !embedded && "mx-auto max-w-3xl")}>
      {!embedded && (
        <header className="mobile-glass-header flex items-center gap-2">
          <div className="subpage-back-slot md:hidden"><BackButton /></div>
          <h1 className="min-w-0 truncate text-[1.75rem] font-extrabold leading-tight md:text-3xl">{t("subscriptions.short")}</h1>
        </header>
      )}

      <section className="surface grid grid-cols-2 gap-3 p-4 sm:p-5" aria-label={t("subscriptions.totals")}>
        <div>
          <p className="text-xs font-semibold text-muted-foreground">{t("subscriptions.perMonth")}</p>
          <p className="amount text-2xl" data-testid="subscriptions-monthly">{formatCurrency(minorToMajor(monthlyMinor))}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-muted-foreground">{t("subscriptions.perYear")}</p>
          <p className="amount text-2xl" data-testid="subscriptions-yearly">{formatCurrency(minorToMajor(yearlyMinor))}</p>
        </div>
        <p className="col-span-2 text-[13px] text-muted-foreground">{t("subscriptions.hint")}</p>
      </section>

      <div role="radiogroup" aria-label={t("subscriptions.title")} className="flex gap-2">
        {["subscriptions", "all"].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={(value === "subscriptions") === onlySubscriptions}
            className="chip"
            onClick={() => setScope(value)}
          >
            {t(`subscriptions.scope.${value}`)}
          </button>
        ))}
      </div>

      {items.length > 0 ? (
        <ul className="surface divide-y divide-border px-4" data-testid="subscriptions-list">
          {items.map(({ rule, monthlyMinor: monthly, yearlyMinor: yearly, nextDateKey }) => (
            <li key={rule.id} className={cn("flex items-center gap-3 py-3", rule.paused && "opacity-60")}>
              <CategoryBadge category={rule.category} type="expense" size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{rule.description}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {rule.paused
                    ? t("subscriptions.paused")
                    : t("subscriptions.next", { date: formatGroupDate(dateKeyToDate(nextDateKey), i18n.language, t) })}
                  {" · "}
                  {t(`recurring.every.${rule.frequency}`, { defaultValue: rule.frequency })}
                </p>
              </div>
              <div className="shrink-0 text-right" data-amount="true">
                <p className="text-sm font-bold tabular-nums">{t("subscriptions.monthlyShort", { amount: formatCurrency(minorToMajor(monthly)) })}</p>
                <p className="text-xs tabular-nums text-muted-foreground">{t("subscriptions.yearlyShort", { amount: formatCurrency(minorToMajor(yearly)) })}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <section className="surface flex flex-col items-center gap-3 px-5 py-10 text-center" data-testid="subscriptions-empty">
          <span className="flex h-14 w-14 items-center justify-center rounded-3xl bg-accent text-accent-foreground" aria-hidden="true">
            <FiRepeat className="h-6 w-6" />
          </span>
          <h2 className="text-lg font-bold">{t("subscriptions.emptyTitle")}</h2>
          <p className="max-w-sm text-sm text-muted-foreground">{t("subscriptions.emptyBody")}</p>
          <Link to="/recurring" className="text-sm font-semibold text-primary hover:underline">{t("recurring.manage")}</Link>
        </section>
      )}
    </div>
  );
};

SubscriptionsPage.propTypes = { embedded: PropTypes.bool, active: PropTypes.bool };

export default SubscriptionsPage;
