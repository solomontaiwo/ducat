import { useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { format } from "date-fns";
import { useTranslation } from "react-i18next";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useAccountCurrency } from "../../hooks/useAccountCurrency.js";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { currencySymbol } from "../../utils/currency.js";
import { moneyLocale } from "../../utils/formatCurrency.jsx";
import { getTransactionAmountMinor, parseMoneyToMinor } from "../../utils/money.js";
import { coerceDateKey, dateKeyToDate, todayDateKey } from "../../utils/dateUtils.js";
import { dateLocale, datePattern } from "../../utils/dateLocale.js";
import { FREQUENCIES, firstIndexFrom, occurrenceDateKey } from "../../utils/recurrence.js";
import { handleRadioKeyDown } from "../../utils/radioGroup.js";
import { hapticSuccess } from "../../platform/haptics.js";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import Sheet from "../ui/sheet";
import { shortDate, toAmountInput } from "./planningFormat.js";

const MODES = ["auto", "confirm"];

/**
 * Creates a new recurring rule starting from an already-recorded transaction.
 * Anchors to the transaction's date and advances `nextIndex` to the first
 * occurrence on or after today so past cycles are never backfilled.
 */
const MakeRecurringSheet = ({ transaction, onClose }) => {
  const { t, i18n } = useTranslation();
  const currency = useAccountCurrency();
  const { addRecurring, ready } = usePlanning();
  const notification = useNotification();
  const [busy, setBusy] = useState(false);

  // Keep the last transaction while the sheet animates closed.
  const shownRef = useRef(transaction);
  if (transaction) shownRef.current = transaction;
  const active = transaction || shownRef.current;

  const activeKey = transaction?.id ?? null;
  const [formState, setFormState] = useState({ key: null, amount: "", frequency: "monthly", mode: "auto" });
  const form = formState.key === activeKey
    ? formState
    : {
      key: activeKey,
      amount: transaction ? toAmountInput(getTransactionAmountMinor(transaction), i18n.language) : "",
      frequency: "monthly",
      mode: "auto",
    };
  const updateForm = (patch) => setFormState({ ...form, ...patch, key: activeKey });

  const anchorDateKey = active ? (active.dateKey || coerceDateKey(active.date)) : null;
  const nextIndex = useMemo(() => {
    if (!anchorDateKey) return 1;
    return firstIndexFrom({ anchorDateKey, frequency: form.frequency, nextIndex: 1 }, todayDateKey());
  }, [anchorDateKey, form.frequency]);

  const nextRepeatLabel = useMemo(() => {
    if (!anchorDateKey) return "";
    try {
      const next = dateKeyToDate(occurrenceDateKey(anchorDateKey, form.frequency, nextIndex));
      return format(next, datePattern(i18n.language, "longDay"), { locale: dateLocale(i18n.language) });
    } catch {
      return "";
    }
  }, [anchorDateKey, form.frequency, nextIndex, i18n.language]);

  const handleSubmit = async (event) => {
    event?.preventDefault();
    if (!transaction || !anchorDateKey || busy) return;
    if (!ready) {
      notification.error(t("planning.loadError"));
      return;
    }
    let amountMinor;
    try {
      amountMinor = parseMoneyToMinor(form.amount.replace(",", "."));
    } catch (error) {
      notification.error(error.i18nKey ? t(error.i18nKey) : t("transaction.invalidAmount"));
      return;
    }
    setBusy(true);
    try {
      const ok = await addRecurring({
        type: transaction.type,
        amountMinor,
        currency: transaction.currency || currency,
        description: transaction.description,
        category: transaction.category,
        frequency: form.frequency,
        anchorDateKey,
        nextIndex,
        mode: form.mode,
        paused: false,
      });
      if (ok) {
        hapticSuccess();
        notification.success(t("recurring.makeRecurringCreated", { description: transaction.description }));
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={!!transaction}
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}
      title={t("recurring.makeRecurringTitle")}
      description={active && anchorDateKey ? `${active.description} · ${shortDate(anchorDateKey, i18n.language)}` : undefined}
      className="sm:max-w-sm"
      footer={(
        <Button size="lg" className="w-full" onClick={handleSubmit} disabled={busy || !ready || !form.amount.trim()}>
          {busy ? t("transactionModal.saving") : t("save")}
        </Button>
      )}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="make-recurring-amount">
            {t("transaction.amount", { symbol: currencySymbol(active?.currency || currency, moneyLocale(i18n.language)) })}
          </Label>
          <Input
            id="make-recurring-amount"
            inputMode="decimal"
            autoComplete="off"
            value={form.amount}
            onChange={(event) => updateForm({ amount: event.target.value.replace(/[^0-9.,]/g, "") })}
            disabled={busy}
          />
        </div>
        <div className="space-y-2">
          <Label>{t("recurring.frequencyLabel")}</Label>
          <div
            role="radiogroup"
            aria-label={t("recurring.frequencyLabel")}
            className="segmented grid-cols-3"
            onKeyDown={(event) => handleRadioKeyDown(event, FREQUENCIES, form.frequency, (frequency) => updateForm({ frequency }))}
          >
            {FREQUENCIES.map((frequency) => (
              <button
                key={frequency}
                type="button"
                role="radio"
                aria-checked={form.frequency === frequency}
                disabled={busy}
                onClick={() => updateForm({ frequency })}
              >
                {t(`recurring.frequency.${frequency}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Label>{t("recurring.modeLabel")}</Label>
          <div
            role="radiogroup"
            aria-label={t("recurring.modeLabel")}
            className="segmented grid-cols-2"
            onKeyDown={(event) => handleRadioKeyDown(event, MODES, form.mode, (mode) => updateForm({ mode }))}
          >
            {MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={form.mode === mode}
                disabled={busy}
                onClick={() => updateForm({ mode })}
              >
                {t(`recurring.mode.${mode}`)}
              </button>
            ))}
          </div>
        </div>
        {nextRepeatLabel && (
          <p className="text-[13px] text-muted-foreground">{t("recurring.nextOn", { date: nextRepeatLabel })}</p>
        )}
      </form>
    </Sheet>
  );
};

MakeRecurringSheet.propTypes = {
  transaction: PropTypes.shape({
    id: PropTypes.string,
    type: PropTypes.oneOf(["income", "expense"]),
    amountMinor: PropTypes.number,
    amount: PropTypes.number,
    currency: PropTypes.string,
    description: PropTypes.string,
    category: PropTypes.string,
    dateKey: PropTypes.string,
    date: PropTypes.any,
  }),
  onClose: PropTypes.func.isRequired,
};

export default MakeRecurringSheet;
