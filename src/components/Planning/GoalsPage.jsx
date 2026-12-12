import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { FiEdit2, FiFlag, FiMinus, FiPlus } from "react-icons/fi";
import { usePreferenceList } from "../../hooks/usePreferenceList.js";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import Sheet from "../ui/sheet";
import BackButton from "./BackButton.jsx";
import formatCurrency from "../../utils/formatCurrency.jsx";
import { minorToMajor } from "../../utils/money.js";
import { parseDraftAmount } from "../../hooks/useTransactionDraft.js";
import { sanitizeAmountInput } from "../../utils/amountExpression.js";
import { contributeToGoal, createGoal, deleteGoal, goalProgress, updateGoal } from "../../utils/goals.js";
import { MAX_GOALS } from "../../utils/planningDefaults.js";
import { dateKeyToDate } from "../../utils/dateUtils.js";
import { dateLocale } from "../../utils/dateLocale.js";
import { hapticSuccess } from "../../platform/haptics.js";
import { cn } from "../../lib/utils.js";

const amountText = (minor) => (minor ? String(minorToMajor(minor)) : "");

/** Parses an optional amount field: null when empty, undefined when not valid. */
const readAmount = (value) => {
  if (!value.trim()) return null;
  try {
    return parseDraftAmount(value);
  } catch {
    return undefined;
  }
};

const GoalSheet = ({ open, goal, onClose, onSave, onDelete }) => {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [target, setTarget] = useState("");
  const [saved, setSaved] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(goal?.name || "");
    setEmoji(goal?.emoji || "");
    setTarget(amountText(goal?.targetMinor));
    setSaved(amountText(goal?.savedMinor));
    setDate(goal?.targetDateKey || "");
    setError("");
  }, [open, goal]);

  const submit = (event) => {
    event.preventDefault();
    const targetMinor = readAmount(target);
    const savedMinor = readAmount(saved);
    if (!name.trim()) return setError(t("goals.form.nameRequired"));
    if (!targetMinor) return setError(t("goals.form.targetRequired"));
    if (savedMinor === undefined) return setError(t("transaction.invalidAmount"));
    setError("");
    return onSave({ name: name.trim(), emoji: emoji.trim() || null, targetMinor, savedMinor: savedMinor || 0, targetDateKey: date || null });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={goal ? t("goals.form.editTitle") : t("goals.form.newTitle")}
      description={t("goals.form.hint")}
    >
      <form onSubmit={submit} className="space-y-3" aria-label={goal ? t("goals.form.editTitle") : t("goals.form.newTitle")}>
        <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {t("goals.form.emoji")}
            <Input value={emoji} onChange={(event) => setEmoji(event.target.value)} maxLength={8} placeholder="✈️" className="text-center text-lg" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {t("goals.form.name")}
            <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder={t("goals.form.namePlaceholder")} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {t("goals.form.target")}
            <Input value={target} onChange={(event) => setTarget(sanitizeAmountInput(event.target.value))} inputMode="decimal" placeholder="3000" className="tabular-nums" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {t("goals.form.saved")}
            <Input value={saved} onChange={(event) => setSaved(sanitizeAmountInput(event.target.value))} inputMode="decimal" placeholder="0" className="tabular-nums" />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
          {t("goals.form.date")}
          <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="block min-w-0 max-w-full appearance-none" />
        </label>
        {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
          {goal && (
            <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={onDelete}>
              {t("goals.form.delete")}
            </Button>
          )}
          <Button type="submit" size="lg" className="sm:ml-auto">{t("save")}</Button>
        </div>
      </form>
    </Sheet>
  );
};

GoalSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  goal: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
  onDelete: PropTypes.func,
};

const ContributionSheet = ({ target, onClose, onSave }) => {
  const { t } = useTranslation();
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    setAmount("");
    setError("");
  }, [target]);
  const withdraw = target?.mode === "withdraw";
  const submit = (event) => {
    event.preventDefault();
    const minor = readAmount(amount);
    if (!minor) return setError(t("transaction.invalidAmount"));
    return onSave(withdraw ? -minor : minor);
  };
  return (
    <Sheet
      open={Boolean(target)}
      onOpenChange={(next) => !next && onClose()}
      title={t(withdraw ? "goals.withdrawTitle" : "goals.addTitle", { name: target?.goal.name || "" })}
      description={t("goals.contributionHint")}
    >
      <form onSubmit={submit} className="space-y-3">
        <Input
          value={amount}
          onChange={(event) => setAmount(sanitizeAmountInput(event.target.value))}
          inputMode="decimal"
          autoFocus
          aria-label={t("transactionModal.amount")}
          placeholder={t("transactionModal.amountPlaceholder")}
          className="h-14 text-center text-2xl font-bold tabular-nums"
        />
        {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full">{t(withdraw ? "goals.withdraw" : "goals.add")}</Button>
      </form>
    </Sheet>
  );
};

ContributionSheet.propTypes = {
  target: PropTypes.shape({ goal: PropTypes.object, mode: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

const GoalCard = ({ goal, onEdit, onContribute }) => {
  const { t, i18n } = useTranslation();
  const progress = goalProgress(goal);
  const dateLabel = goal.targetDateKey
    ? format(dateKeyToDate(goal.targetDateKey), "LLLL yyyy", { locale: dateLocale(i18n.language) })
    : null;
  return (
    <li className="goal-card surface flex flex-col gap-3 p-4 sm:p-5" data-testid="goal-card">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-xl" aria-hidden="true">
          {goal.emoji || <FiFlag className="h-5 w-5 text-accent-foreground" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold">{goal.name}</h2>
          <p data-amount="true" className="text-sm font-semibold tabular-nums text-muted-foreground">
            {t("goals.ofTarget", { saved: formatCurrency(minorToMajor(goal.savedMinor)), target: formatCurrency(minorToMajor(goal.targetMinor)) })}
          </p>
        </div>
        <button
          type="button"
          onClick={onEdit}
          aria-label={t("goals.editNamed", { name: goal.name })}
          className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          <FiEdit2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex items-center gap-3">
        <progress
          className={cn("goal-progress h-2.5 flex-1", progress.reached && "reached")}
          max={1}
          value={progress.ratio}
          aria-label={t("goals.progressLabel", { name: goal.name, percent: Math.round(progress.ratio * 100) })}
        />
        <span className="w-11 text-right text-sm font-bold tabular-nums">{Math.round(progress.ratio * 100)}%</span>
      </div>
      <p data-amount="true" className="text-[13px] font-medium text-muted-foreground">
        {progress.reached
          ? t("goals.reached")
          : [
            t("goals.missing", { amount: formatCurrency(minorToMajor(progress.remainingMinor)) }),
            dateLabel && t(progress.overdue ? "goals.overdue" : "goals.by", { date: dateLabel }),
          ].filter(Boolean).join(" · ")}
      </p>
      {progress.monthlyMinor && !progress.overdue && (
        <p data-amount="true" className="rounded-xl bg-muted/60 px-3 py-2 text-[13px] font-semibold" data-testid="goal-monthly">
          {t("goals.monthly", { amount: formatCurrency(minorToMajor(progress.monthlyMinor)) })}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" onClick={() => onContribute("add")}>
          <FiPlus aria-hidden="true" />
          {t("goals.add")}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onContribute("withdraw")} disabled={!goal.savedMinor}>
          <FiMinus aria-hidden="true" />
          {t("goals.withdraw")}
        </Button>
      </div>
    </li>
  );
};

GoalCard.propTypes = {
  goal: PropTypes.object.isRequired,
  onEdit: PropTypes.func.isRequired,
  onContribute: PropTypes.func.isRequired,
};

/**
 * Savings goals: a target, what has been put aside and, with a date, the
 * monthly amount that gets there in time. Money set aside is recorded here
 * only, so it never counts twice as an expense. The goals live in the synced
 * preferences: encrypted with the archive and included in every backup.
 */
const GoalsPage = ({ embedded = false }) => {
  const { t } = useTranslation();
  const { list: goals, save, ready } = usePreferenceList("goals");
  const [editing, setEditing] = useState(null);
  const [contribution, setContribution] = useState(null);

  const totals = useMemo(() => goals.reduce((sum, goal) => ({
    saved: sum.saved + goal.savedMinor,
    target: sum.target + goal.targetMinor,
  }), { saved: 0, target: 0 }), [goals]);

  const saveGoal = async (data) => {
    const next = editing?.goal ? updateGoal(goals, editing.goal.id, data) : createGoal(goals, data);
    if (await save(next)) {
      hapticSuccess();
      setEditing(null);
    }
  };

  return (
    <div className={cn("goals-workspace w-full space-y-5 md:space-y-6", !embedded && "mx-auto max-w-3xl")}>
      {!embedded && (
        <header className="mobile-glass-header flex items-center gap-2">
          <div className="subpage-back-slot md:hidden"><BackButton /></div>
          <h1 className="min-w-0 truncate text-[1.75rem] font-extrabold leading-tight md:text-3xl">{t("goals.title")}</h1>
        </header>
      )}

      <section className="surface flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-muted-foreground">{t("goals.totalSaved")}</p>
          <p className="amount text-2xl">{formatCurrency(minorToMajor(totals.saved))}</p>
          {totals.target > 0 && (
            <p data-amount="true" className="text-[13px] text-muted-foreground">
              {t("goals.totalOf", { target: formatCurrency(minorToMajor(totals.target)) })}
            </p>
          )}
        </div>
        <Button onClick={() => setEditing({ goal: null })} disabled={!ready || goals.length >= MAX_GOALS}>
          <FiPlus aria-hidden="true" />
          {t("goals.new")}
        </Button>
      </section>

      {goals.length > 0 ? (
        <ul className="grid gap-4 sm:grid-cols-2">
          {goals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              onEdit={() => setEditing({ goal })}
              onContribute={(mode) => setContribution({ goal, mode })}
            />
          ))}
        </ul>
      ) : (
        <section className="surface flex flex-col items-center gap-3 px-5 py-10 text-center" data-testid="goals-empty">
          <span className="flex h-14 w-14 items-center justify-center rounded-3xl bg-accent text-accent-foreground" aria-hidden="true">
            <FiFlag className="h-6 w-6" />
          </span>
          <h2 className="text-lg font-bold">{t("goals.emptyTitle")}</h2>
          <p className="max-w-sm text-sm text-muted-foreground">{t("goals.emptyBody")}</p>
        </section>
      )}

      <GoalSheet
        open={Boolean(editing)}
        goal={editing?.goal || null}
        onClose={() => setEditing(null)}
        onSave={saveGoal}
        onDelete={async () => {
          if (editing?.goal && await save(deleteGoal(goals, editing.goal.id))) setEditing(null);
        }}
      />
      <ContributionSheet
        target={contribution}
        onClose={() => setContribution(null)}
        onSave={async (delta) => {
          if (contribution && await save(contributeToGoal(goals, contribution.goal.id, delta))) {
            hapticSuccess();
            setContribution(null);
          }
        }}
      />
    </div>
  );
};

GoalsPage.propTypes = { embedded: PropTypes.bool, active: PropTypes.bool };

export default GoalsPage;
