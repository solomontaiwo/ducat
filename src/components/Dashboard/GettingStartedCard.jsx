import { useMemo, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiCheck, FiChevronRight, FiX } from "react-icons/fi";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { useAddTransaction } from "../../context/AddTransactionContext.jsx";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useNavigate } from "../../router/RouterProvider";
import { readLocalValue, writeLocalValue } from "../../utils/storage.js";
import { cn } from "../../lib/utils.js";

const GETTING_STARTED_DISMISSED_KEY = "ducat-getting-started-dismissed";
/** Past this many movements the account is no longer new: the card steps aside. */
const NEW_ACCOUNT_MOVEMENTS = 10;

/**
 * The first steps of a new account in one optional card: a first income, an
 * expense, a budget and, without an account, a way to keep the data safe.
 * It can be closed and leaves on its own once every step is done.
 *
 * `compact` (screens the overview has to fit, like the iPhone Duo inner
 * screen): one row with the progress and only the next step, so the movements
 * below keep their room.
 */
const GettingStartedCard = ({ compact = false }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { transactions = [], loading, isLocal, localProtected } = useUnifiedTransactions();
  const { budgets, preferences, ready } = usePlanning();
  const { openAddTransaction, canAdd } = useAddTransaction();
  const [dismissed, setDismissed] = useState(() => readLocalValue(GETTING_STARTED_DISMISSED_KEY) === "1");

  const steps = useMemo(() => {
    const real = transactions.filter((item) => !item.isSample);
    const list = [
      {
        id: "income",
        done: real.some((item) => item.type === "income"),
        action: () => openAddTransaction({ type: "income" }),
        disabled: !canAdd,
      },
      {
        id: "expense",
        done: real.some((item) => item.type === "expense"),
        action: () => openAddTransaction({ type: "expense" }),
        disabled: !canAdd,
      },
      {
        id: "budget",
        done: Object.keys(budgets || {}).length > 0,
        action: () => navigate("/budgets"),
      },
    ];
    if (isLocal) {
      list.push({
        id: "protect",
        done: Boolean(localProtected || preferences?.lastBackupAt),
        action: () => navigate("/profile"),
      });
    }
    return list;
  }, [transactions, budgets, isLocal, localProtected, preferences?.lastBackupAt, openAddTransaction, canAdd, navigate]);

  const doneCount = steps.filter((step) => step.done).length;
  const realCount = transactions.filter((item) => !item.isSample).length;
  if (dismissed || loading || !ready || doneCount === steps.length || realCount >= NEW_ACCOUNT_MOVEMENTS) return null;

  const dismiss = () => {
    writeLocalValue(GETTING_STARTED_DISMISSED_KEY, "1");
    setDismissed(true);
  };

  if (compact) {
    const next = steps.find((step) => !step.done);
    return (
      <section className="getting-started surface flex shrink-0 flex-col gap-2 px-4 py-3" aria-labelledby="getting-started-title" data-testid="getting-started">
        <div className="flex items-center gap-3">
          <h2 id="getting-started-title" className="min-w-0 flex-1 truncate text-[15px] font-bold">{t("gettingStarted.title")}</h2>
          <span className="shrink-0 text-xs font-medium text-muted-foreground">
            {t("gettingStarted.progress", { done: doneCount, total: steps.length })}
          </span>
          <button
            type="button"
            onClick={dismiss}
            aria-label={t("gettingStarted.dismiss")}
            title={t("gettingStarted.dismiss")}
            className="-my-1 -mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <FiX className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          onClick={next.action}
          disabled={next.disabled}
          className="-mx-1 flex items-center gap-2 rounded-lg px-1 py-0.5 text-left text-sm font-semibold text-primary transition-colors hover:bg-muted/60 disabled:opacity-50"
          data-testid={`getting-started-${next.id}`}
        >
          <span className="h-5 w-5 shrink-0 rounded-full border-2 border-border" aria-hidden="true" />
          <span className="min-w-0 flex-1">{t(`gettingStarted.steps.${next.id}.title`)}</span>
          <FiChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      </section>
    );
  }

  return (
    <section className="getting-started surface flex flex-col gap-3 p-4 sm:p-5" aria-labelledby="getting-started-title" data-testid="getting-started">
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 id="getting-started-title" className="text-lg font-bold short:text-base">{t("gettingStarted.title")}</h2>
          <p className="text-[13px] font-medium text-muted-foreground">
            {t("gettingStarted.progress", { done: doneCount, total: steps.length })}
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("gettingStarted.dismiss")}
          title={t("gettingStarted.dismiss")}
          className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          <FiX className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ol className="flex flex-col">
        {steps.map((step) => (
          <li key={step.id}>
            <button
              type="button"
              onClick={step.action}
              disabled={step.done || step.disabled}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left transition-colors",
                !step.done && "hover:bg-muted/60"
              )}
              data-testid={`getting-started-${step.id}`}
            >
              <span
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2",
                  step.done ? "border-income bg-income text-white" : "border-border"
                )}
                aria-hidden="true"
              >
                {step.done && <FiCheck className="h-3.5 w-3.5" strokeWidth={3} />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={cn("text-[15px] font-semibold leading-snug", step.done && "text-muted-foreground line-through decoration-1")}>
                  {t(`gettingStarted.steps.${step.id}.title`)}
                </span>
                {!step.done && (
                  <span className="text-[13px] text-muted-foreground">{t(`gettingStarted.steps.${step.id}.hint`)}</span>
                )}
              </span>
              <span className="sr-only">{step.done ? t("gettingStarted.done") : ""}</span>
              {!step.done && <FiChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
};

GettingStartedCard.propTypes = {
  compact: PropTypes.bool,
};

export default GettingStartedCard;
