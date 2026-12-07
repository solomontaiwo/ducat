import { useMemo, useState } from "react";
import PropTypes from "prop-types";
import { addDays, eachDayOfInterval, endOfMonth, format, startOfMonth } from "date-fns";
import { useTranslation } from "react-i18next";
import { FiEdit2, FiPause, FiPlay, FiSkipForward, FiTrash2, FiZap } from "react-icons/fi";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import { useAddTransaction } from "../../context/AddTransactionContext.jsx";
import { useCategories } from "../../utils/categories.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { CategoryBadge } from "../Transaction/TransactionRow.jsx";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import Sheet from "../ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import formatCurrency, { formatSignedAmount, moneyLocale } from "../../utils/formatCurrency.jsx";
import { currencySymbol } from "../../utils/currency.js";
import { useAccountCurrency } from "../../hooks/useAccountCurrency.js";
import { minorToMajor, parseMoneyToMinor } from "../../utils/money.js";
import { DATE_KEY_FORMAT, dateKeyToDate, todayDateKey } from "../../utils/dateUtils.js";
import { FREQUENCIES, firstIndexFrom, monthlyEquivalentMinor, nextOccurrence, occurrenceDateKey, reanchorForFrequency, upcomingOccurrences } from "../../utils/recurrence.js";
import { handleRadioKeyDown } from "../../utils/radioGroup.js";
import { hapticSuccess } from "../../platform/haptics.js";
import { isMobile } from "../../platform/index.js";
import { readReminderOccurrence } from "../../platform/reminders.js";
import { useOptionalLocation, useOptionalNavigate, useRouteActive } from "../../router/RouterProvider";
import { cn } from "../../lib/utils.js";
import UpcomingList from "./UpcomingList.jsx";
import { useFitRows, useFitScreen } from "../../hooks/useFitRows.js";
import BackButton from "./BackButton.jsx";
import { shortDate, toAmountInput } from "./planningFormat.js";

// What the empty page shows can repeat, as examples rather than data.
const EXAMPLES = [
  { category: "casa", type: "expense" },
  { category: "stipendio", type: "income" },
  { category: "abbonamenti", type: "expense" },
];

const RecurringPage = ({ embedded = false, active = true }) => {
  const { t, i18n } = useTranslation();
  const currency = useAccountCurrency();
  const { recurring, ready, updateRecurring, deleteRecurring, registerOccurrence, skipOccurrence } = usePlanning();
  const location = useOptionalLocation();
  const navigate = useOptionalNavigate();
  // Keeps `today` and layout measurements current when returning to a kept-alive view.
  useRouteActive();
  const { locked } = usePrivacy();
  const { openAddTransaction, canAdd } = useAddTransaction();
  const { expenseCategories, incomeCategories } = useCategories();
  const notification = useNotification();
  // The id, not a copy: the sheet always shows the rule as it is now.
  const [selectedId, setSelectedId] = useState(null);
  const selected = useMemo(() => (selectedId ? recurring.find((rule) => rule.id === selectedId) ?? null : null), [recurring, selectedId]);
  const [editing, setEditing] = useState(null);
  const [editForm, setEditForm] = useState({ description: "", amount: "", category: "", frequency: "monthly", mode: "auto" });
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  const fitScreen = useFitScreen();
  const isEmpty = ready && recurring.length === 0;
  const emptyFit = useFitRows({ enabled: fitScreen && active && isEmpty, rowHeight: 1, minRows: 0 });
  const columnsFit = useFitRows({ enabled: fitScreen && active && !isEmpty, rowHeight: 1, minRows: 0 });
  const fitColumnsHeight = fitScreen && !isEmpty && columnsFit.available >= 280 ? columnsFit.available : undefined;

  const editCategories = useMemo(() => {
    if (!editing) return [];
    const list = editing.type === "income" ? incomeCategories : expenseCategories;
    if (list.some((item) => item.value === editing.category)) return list;
    return [{ value: editing.category, label: t(`categories.${editing.category}`, { defaultValue: editing.category }) }, ...list];
  }, [editing, expenseCategories, incomeCategories, t]);

  const startEdit = (rule) => {
    setSelectedId(null);
    setEditing(rule);
    setEditForm({
      description: rule.description,
      amount: toAmountInput(rule.amountMinor, i18n.language),
      category: rule.category,
      frequency: rule.frequency,
      mode: rule.mode,
    });
  };

  const handleSaveEdit = async (event) => {
    event?.preventDefault();
    if (!editing || busy) return;
    const description = editForm.description.trim();
    if (!description) {
      notification.error(t("recurring.editDescriptionRequired"));
      return;
    }
    let amountMinor;
    try {
      amountMinor = parseMoneyToMinor(editForm.amount.replace(",", "."));
    } catch (error) {
      notification.error(error.i18nKey ? t(error.i18nKey) : t("transaction.invalidAmount"));
      return;
    }
    const patch = {
      description,
      amountMinor,
      category: editForm.category,
      mode: editForm.mode,
    };
    if (editForm.frequency !== editing.frequency) {
      const anchorDateKey = reanchorForFrequency(editing, editForm.frequency);
      if (!anchorDateKey) {
        notification.error(t("recurring.frequencyChangeUnavailable"));
        return;
      }
      patch.frequency = editForm.frequency;
      patch.anchorDateKey = anchorDateKey;
    }
    setBusy(true);
    try {
      if (await updateRecurring(editing.id, patch)) {
        hapticSuccess();
        setEditing(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const today = todayDateKey();
  const reminder = isMobile() && location?.pathname === "/recurring" ? readReminderOccurrence(location.search) : null;
  const reminderRule = reminder && recurring.find((rule) => rule.id === reminder.ruleId && rule.mode === "confirm" && !rule.paused);
  const reminderNext = reminderRule && nextOccurrence(reminderRule);
  const currentReminder = reminderNext && reminderNext.index === reminder.index && reminderNext.dateKey === reminder.dateKey;
  const reminderKey = currentReminder ? `${reminderRule.id}:${reminder.index}` : null;
  const [reminderAmountState, setReminderAmountState] = useState({ key: null, value: "" });
  const reminderAmount = reminderAmountState.key === reminderKey
    ? reminderAmountState.value
    : (currentReminder ? toAmountInput(reminderRule.amountMinor, i18n.language) : "");
  const setReminderAmount = (value) => setReminderAmountState({ key: reminderKey, value });
  const closeReminder = () => navigate?.("/recurring", { replace: true });

  const actOnReminder = async (register) => {
    if (!ready || busy || !currentReminder || (register && reminder.dateKey > todayDateKey())) return;
    let amountMinor;
    if (register) {
      try {
        amountMinor = parseMoneyToMinor(reminderAmount.replace(",", "."));
      } catch (error) {
        notification.error(error.i18nKey ? t(error.i18nKey) : t("transaction.invalidAmount"));
        return;
      }
    }
    setBusy(true);
    try {
      const completed = await (register
        ? (amountMinor === reminderRule.amountMinor
          ? registerOccurrence(reminderRule)
          : registerOccurrence(reminderRule, { amountMinor }))
        : skipOccurrence(reminderRule));
      if (completed) {
        hapticSuccess();
        closeReminder();
      }
    } finally {
      setBusy(false);
    }
  };

  const upcoming = useMemo(() => upcomingOccurrences(recurring, today), [recurring, today]);
  const calendar = useMemo(() => {
    const current = dateKeyToDate(today);
    const start = startOfMonth(current);
    const end = endOfMonth(current);
    const last = format(end, DATE_KEY_FORMAT);
    const due = new Map();
    for (const rule of recurring) {
      if (rule.paused) continue;
      for (let index = firstIndexFrom(rule, today); ; index += 1) {
        const key = occurrenceDateKey(rule.anchorDateKey, rule.frequency, index);
        if (key > last) break;
        if (key < today) break;
        const scheduled = due.get(key) || [];
        scheduled.push(rule.description);
        due.set(key, scheduled);
      }
    }
    return { start, days: eachDayOfInterval({ start, end }), due };
  }, [recurring, today]);
  const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: "short" });
  const calendarMonth = new Intl.DateTimeFormat(i18n.language, { month: "long", year: "numeric" }).format(calendar.start);
  const sorted = useMemo(() => [...recurring].sort((first, second) => (
    Number(first.paused) - Number(second.paused)
    || nextOccurrence(first).dateKey.localeCompare(nextOccurrence(second).dateKey)
  )), [recurring]);
  const totals = useMemo(() => recurring.filter((rule) => !rule.paused).reduce((sum, rule) => {
    sum[rule.type] += monthlyEquivalentMinor(rule);
    return sum;
  }, { income: 0, expense: 0 }), [recurring]);

  const run = async (action) => {
    if (busy) return;
    setBusy(true);
    try {
      const ok = await action();
      if (ok) setSelectedId(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmRuleDelete = async () => {
    if (!confirmDelete || busy) return;
    setBusy(true);
    try {
      if (await deleteRecurring(confirmDelete.id)) {
        setConfirmDelete(null);
        setSelectedId(null);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn(
      embedded ? "recurring-workspace space-y-5 md:space-y-6 short:space-y-4" : "page-shell recurring-workspace",
      fitScreen && "recurring-fit"
    )}>
      {!embedded && (
        <header className="mobile-glass-header flex items-center gap-2">
          <div className="subpage-back-slot md:hidden"><BackButton /></div>
          <h1 className="min-w-0 truncate text-[1.75rem] font-extrabold leading-tight md:text-3xl">{t("recurring.title")}</h1>
        </header>
      )}

      {recurring.length > 0 && (
        <section className="recurring-summary surface grid grid-cols-2 divide-x divide-border py-4 text-center" aria-label={t("recurring.title")}>
          <div className="flex flex-col justify-between gap-0.5 px-3">
            <p className="text-xs font-semibold text-muted-foreground">{t("recurring.fixedExpenses")}</p>
            <p className="amount text-lg sm:text-xl">{formatSignedAmount(minorToMajor(totals.expense), "expense")}</p>
          </div>
          <div className="flex flex-col justify-between gap-0.5 px-3">
            <p className="text-xs font-semibold text-muted-foreground">{t("recurring.fixedIncome")}</p>
            <p className="amount text-lg text-income sm:text-xl">{formatSignedAmount(minorToMajor(totals.income), "income")}</p>
          </div>
        </section>
      )}

      <div
        ref={columnsFit.ref}
        className="recurring-columns space-y-5 md:space-y-6"
        style={fitColumnsHeight ? { height: fitColumnsHeight } : undefined}
      >
      {upcoming.length > 0 && (
        <section className="space-y-2" aria-labelledby="recurring-upcoming">
          <h2 id="recurring-upcoming" className="px-1 font-sans text-[13px] font-bold uppercase tracking-wide text-muted-foreground">
            {t("recurring.upcoming")} · {t("recurring.upcomingHint")}
          </h2>
          <div className="surface px-4">
            <UpcomingList items={upcoming} />
          </div>
        </section>
      )}

      {isEmpty ? (
        <div ref={emptyFit.ref} className="flex flex-col" style={emptyFit.available ? { minHeight: emptyFit.available } : undefined}>
          <section className="surface flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center short:gap-2 short:py-6">
            {fitScreen && (
              <ul className="recurring-examples mb-3 w-full max-w-sm divide-y divide-border rounded-2xl bg-muted/50 px-3 text-left" aria-hidden="true">
                {EXAMPLES.map(({ category, type }) => (
                  <li key={category} className="flex items-center gap-3 py-2.5">
                    <CategoryBadge category={category} type={type} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[15px] font-semibold">{t(`categories.${category}`)}</span>
                      <span className="truncate text-[13px] font-medium text-muted-foreground">{t("recurring.every.monthly")}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <h2 className="text-lg font-bold">{t("recurring.empty")}</h2>
            <p className="max-w-sm text-sm text-muted-foreground">{t("recurring.emptyHint")}</p>
            {canAdd && <Button onClick={openAddTransaction}>{t("recurring.addFirst")}</Button>}
          </section>
        </div>
      ) : (
        <section className="space-y-2" aria-labelledby="recurring-all">
          <h2 id="recurring-all" className="px-1 font-sans text-[13px] font-bold uppercase tracking-wide text-muted-foreground">{t("recurring.all")}</h2>
          <ul className="surface divide-y divide-border px-2">
            {sorted.map((rule) => {
              const next = nextOccurrence(rule);
              const meta = rule.paused
                ? `${t(`recurring.every.${rule.frequency}`)} · ${t("recurring.paused")}`
                : `${t(`recurring.every.${rule.frequency}`)} · ${t("recurring.next", { date: shortDate(next.dateKey, i18n.language) })}`;
              return (
                <li key={rule.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(rule.id)}
                    disabled={!ready}
                    className={cn("flex w-full min-w-0 items-center gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-muted/60", rule.paused && "opacity-60")}
                  >
                    <CategoryBadge category={rule.category} type={rule.type} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[15px] font-semibold leading-snug">{rule.description}</span>
                      <span className="truncate text-[13px] font-medium text-muted-foreground">{meta}</span>
                    </span>
                    <span className={cn("amount shrink-0 text-base", rule.type === "income" && "text-income")}>
                      {formatSignedAmount(minorToMajor(rule.amountMinor), rule.type)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {calendar.due.size > 0 && (
        <section className="recurring-calendar surface p-5" aria-labelledby="recurring-calendar-title">
          <h2 id="recurring-calendar-title" className="mb-3 text-lg font-bold capitalize">{calendarMonth}</h2>
          <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {Array.from({ length: 7 }, (_, index) => (
              <span key={index} className="truncate py-1 text-muted-foreground" aria-hidden="true">
                {weekday.format(addDays(new Date(2024, 0, 1), index))}
              </span>
            ))}
            {calendar.days.map((day, index) => {
              const key = format(day, DATE_KEY_FORMAT);
              const events = calendar.due.get(key);
              return (
                <time
                  key={key}
                  dateTime={key}
                  title={events?.join(", ")}
                  aria-label={events ? `${shortDate(key, i18n.language)} · ${events.join(", ")}` : undefined}
                  aria-current={key === today ? "date" : undefined}
                  className={cn("grid min-h-8 place-items-center rounded-lg font-semibold", events ? "bg-primary/15 text-primary" : "bg-muted/50", key === today && "ring-1 ring-primary")}
                  style={index === 0 ? { gridColumnStart: (day.getDay() + 6) % 7 + 1 } : undefined}
                >
                  {day.getDate()}
                </time>
              );
            })}
          </div>
        </section>
      )}
      </div>

      {reminder && ready && !locked && (
        <Sheet open onOpenChange={(open) => { if (!open && !busy) closeReminder(); }}
          title={currentReminder ? reminderRule.description : t("ios:reminders.occurrenceTitle")}
          description={currentReminder ? shortDate(reminder.dateKey, i18n.language) : t("ios:reminders.occurrenceUnavailable")}>
          {currentReminder && (
            <form onSubmit={(event) => { event.preventDefault(); actOnReminder(true); }} className="space-y-3">
              {reminder.dateKey > today ? (
                <>
                  <p className="amount font-display text-3xl font-extrabold">{formatCurrency(minorToMajor(reminderRule.amountMinor), moneyLocale(i18n.language), currency)}</p>
                  <p className="text-sm text-muted-foreground">{t("ios:reminders.occurrenceFuture")}</p>
                </>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="reminder-recurring-amount">
                    {t("transaction.amount", { symbol: currencySymbol(currency, moneyLocale(i18n.language)) })}
                  </Label>
                  <Input
                    id="reminder-recurring-amount"
                    inputMode="decimal"
                    autoComplete="off"
                    value={reminderAmount}
                    onChange={(event) => setReminderAmount(event.target.value.replace(/[^0-9.,]/g, ""))}
                    disabled={busy}
                  />
                  <p className="text-xs text-muted-foreground">{t("recurring.registerAmountHint")}</p>
                </div>
              )}
              <Button type="submit" className="w-full" disabled={busy || reminder.dateKey > today || !reminderAmount.trim()}>
                {t("recurring.register")}
              </Button>
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => actOnReminder(false)}>
                {t("ios:reminders.occurrenceSkip")}
              </Button>
            </form>
          )}
        </Sheet>
      )}

      <Sheet
        open={!!selected}
        onOpenChange={(open) => !open && setSelectedId(null)}
        title={selected?.description ?? ""}
        description={selected ? `${formatCurrency(minorToMajor(selected.amountMinor))} · ${t(`recurring.every.${selected.frequency}`)}` : undefined}
        className="sm:max-w-sm"
      >
        {selected && (
          <div className="grid gap-2">
            <Button variant="outline" className="h-12 justify-start" disabled={!ready || busy} onClick={() => startEdit(selected)}>
              <FiEdit2 aria-hidden="true" />
              {t("recurring.edit")}
            </Button>
            {!selected.paused && (
              <Button variant="outline" className="h-12 justify-start" disabled={!ready || busy} onClick={() => run(() => skipOccurrence(selected))}>
                <FiSkipForward aria-hidden="true" />
                {t("recurring.skip")} ({shortDate(nextOccurrence(selected).dateKey, i18n.language)})
              </Button>
            )}
            <Button
              variant="outline"
              className="h-12 justify-start" disabled={!ready || busy}
              onClick={() => run(() => updateRecurring(selected.id, { mode: selected.mode === "auto" ? "confirm" : "auto" }))}
            >
              <FiZap aria-hidden="true" />
              {selected.mode === "auto" ? t("recurring.switchToConfirm") : t("recurring.switchToAuto")}
            </Button>
            <Button variant="outline" className="h-12 justify-start" disabled={!ready || busy} onClick={() => run(() => updateRecurring(selected.id, selected.paused
              ? { paused: false, nextIndex: firstIndexFrom(selected, todayDateKey()) }
              : { paused: true }))}>
              {selected.paused ? <FiPlay aria-hidden="true" /> : <FiPause aria-hidden="true" />}
              {selected.paused ? t("recurring.resume") : t("recurring.pause")}
            </Button>
            <Button
              variant="outline"
              className="h-12 justify-start text-destructive hover:text-destructive"
              disabled={!ready || busy}
              onClick={() => {
                const target = selected;
                setSelectedId(null);
                setConfirmDelete(target);
              }}
            >
              <FiTrash2 aria-hidden="true" />
              {t("recurring.delete")}
            </Button>
            <p className="px-1 text-xs text-muted-foreground">{t("recurring.deleteHint")}</p>
          </div>
        )}
      </Sheet>

      <Sheet
        open={!!editing}
        onOpenChange={(open) => !open && !busy && setEditing(null)}
        title={t("recurring.editTitle")}
        description={t("recurring.editHint")}
        footer={(
          <Button size="lg" className="w-full" onClick={handleSaveEdit} disabled={busy || !editForm.amount || !editForm.description.trim()}>
            {busy ? t("transactionModal.saving") : t("save")}
          </Button>
        )}
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-recurring-description">{t("transactionModal.description")}</Label>
            <Input
              id="edit-recurring-description"
              value={editForm.description}
              onChange={(event) => setEditForm((current) => ({ ...current, description: event.target.value }))}
              maxLength={200}
              disabled={busy}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-recurring-amount">{t("transaction.amount", { symbol: currencySymbol(currency, moneyLocale(i18n.language)) })}</Label>
            <Input
              id="edit-recurring-amount"
              inputMode="decimal"
              autoComplete="off"
              value={editForm.amount}
              onChange={(event) => setEditForm((current) => ({ ...current, amount: event.target.value.replace(/[^0-9.,]/g, "") }))}
              disabled={busy}
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold">{t("transactionModal.category")}</legend>
            <div
              role="radiogroup"
              aria-label={t("transactionModal.category")}
              className="flex flex-wrap gap-2"
              onKeyDown={(event) => handleRadioKeyDown(
                event,
                editCategories.map((item) => item.value),
                editForm.category,
                (category) => setEditForm((current) => ({ ...current, category }))
              )}
            >
              {editCategories.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="radio"
                  aria-checked={editForm.category === item.value}
                  className="chip"
                  disabled={busy}
                  onClick={() => setEditForm((current) => ({ ...current, category: item.value }))}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold">{t("recurring.frequencyLabel")}</legend>
            <div
              role="radiogroup"
              aria-label={t("recurring.frequencyLabel")}
              className="segmented grid-cols-3"
              onKeyDown={(event) => handleRadioKeyDown(
                event,
                FREQUENCIES,
                editForm.frequency,
                (frequency) => setEditForm((current) => ({ ...current, frequency }))
              )}
            >
              {FREQUENCIES.map((frequency) => (
                <button
                  key={frequency}
                  type="button"
                  role="radio"
                  aria-checked={editForm.frequency === frequency}
                  disabled={busy}
                  onClick={() => setEditForm((current) => ({ ...current, frequency }))}
                >
                  {t(`recurring.frequency.${frequency}`)}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-bold">{t("recurring.modeLabel")}</legend>
            <div
              role="radiogroup"
              aria-label={t("recurring.modeLabel")}
              className="segmented grid-cols-2"
              onKeyDown={(event) => handleRadioKeyDown(
                event,
                ["auto", "confirm"],
                editForm.mode,
                (mode) => setEditForm((current) => ({ ...current, mode }))
              )}
            >
              {["auto", "confirm"].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={editForm.mode === mode}
                  disabled={busy}
                  onClick={() => setEditForm((current) => ({ ...current, mode }))}
                >
                  {t(`recurring.mode.${mode}`)}
                </button>
              ))}
            </div>
          </fieldset>
        </form>
      </Sheet>

      <Dialog open={!!confirmDelete} onOpenChange={(open) => !open && !busy && setConfirmDelete(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("recurring.deleteConfirmTitle")}</DialogTitle>
            <DialogDescription>{t("recurring.deleteConfirmDescription")}</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 pt-2 sm:justify-end">
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setConfirmDelete(null)} disabled={busy}>{t("cancel")}</Button>
            <Button variant="destructive" className="flex-1 sm:flex-none" onClick={confirmRuleDelete} disabled={busy}>{t("recurring.delete")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

RecurringPage.propTypes = {
  embedded: PropTypes.bool,
  active: PropTypes.bool,
};

export default RecurringPage;
