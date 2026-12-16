import { useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { evaluateAmountExpression, formatEvaluatedAmount, hasAmountExpression, sanitizeAmountInput } from "../../utils/amountExpression.js";
import { currencySymbol } from "../../utils/currency.js";
import { moneyLocale } from "../../utils/formatCurrency.jsx";
import { useAccountCurrency } from "../../hooks/useAccountCurrency.js";
import { useTransactionDraft } from "../../hooks/useTransactionDraft.js";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { hapticSuccess } from "../../platform/haptics.js";

/**
 * Quick entry for desktop: type, amount, description, category, date, Enter.
 * It shares its draft logic with the full form (`useTransactionDraft`).
 */
const QuickAddForm = ({ visible = false }) => {
  const { t, i18n } = useTranslation();
  const currency = useAccountCurrency();
  const { addTransaction, isLocal, ownerId } = useTransactionActions();
  const notification = useNotification();
  const { draft, setDraft, setField, chooseCategory, setCategoryTouched, categories, buildPayload, markSaved, duplicate } = useTransactionDraft();
  const { type, amount, description, category, date } = draft;
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  // The local data is still opening (or failed to): nothing to write to yet.
  const disabled = isLocal && !ownerId;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (disabled || submittingRef.current) return;
    let payload;
    try {
      payload = buildPayload();
    } catch (error) {
      notification.error(error.i18nKey ? t(error.i18nKey) : t("transaction.invalidAmount"));
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (await addTransaction(payload)) {
        markSaved(payload);
        // Type, category and date stay: the next entry is often alike.
        setDraft((previous) => ({ ...previous, amount: "", description: "" }));
        setCategoryTouched(false);
        hapticSuccess();
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} aria-label={t("dashboard.quickAdd")} className={`quick-add items-center gap-2 rounded-2xl bg-muted/70 p-2.5 ${visible ? "grid" : "hidden lg:grid"}`}>
      <label className="min-w-0">
        <span className="sr-only">{t("transactionModal.type")}</span>
        <Select value={type} onChange={(event) => setField("type", event.target.value)} disabled={disabled}>
          <option value="expense">{t("transactionModal.expense")}</option>
          <option value="income">{t("transactionModal.income")}</option>
        </Select>
      </label>
      <label className="min-w-0">
        <span className="sr-only">{t("transactionModal.amount")}</span>
        <Input
          value={amount}
          onChange={(event) => setField("amount", sanitizeAmountInput(event.target.value))}
          onBlur={(event) => {
            const value = event.target.value;
            if (hasAmountExpression(value)) {
              const computed = evaluateAmountExpression(value);
              if (computed !== null) setField("amount", formatEvaluatedAmount(computed));
            }
          }}
          inputMode="decimal"
          placeholder={`${t("transactionModal.amountPlaceholder")} ${currencySymbol(currency, moneyLocale(i18n?.language))}`}
          className="tabular-nums"
          disabled={disabled}
        />
      </label>
      <label className="min-w-0">
        <span className="sr-only">{t("transactionModal.description")}</span>
        <Input value={description} onChange={(event) => setField("description", event.target.value)} maxLength={200} placeholder={t("transactionModal.description")} disabled={disabled} />
      </label>
      <label className="min-w-0">
        <span className="sr-only">{t("transactionModal.category")}</span>
        <Select value={category} onChange={(event) => chooseCategory(event.target.value)} disabled={disabled}>
          {categories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </Select>
      </label>
      <label className="min-w-0">
        <span className="sr-only">{t("transactionModal.date")}</span>
        <Input type="date" value={date} onChange={(event) => event.target.value && setField("date", event.target.value)} className="block min-w-0 max-w-full appearance-none whitespace-nowrap" disabled={disabled} />
      </label>
      <Button type="submit" disabled={disabled || submitting || !amount}>{t("dashboard.quickAddSubmit")}</Button>
      {/* Not while saving: the movement being saved would match itself. */}
      {duplicate && !submitting && (
        <p role="status" data-testid="duplicate-hint" className="col-span-full px-1 text-xs font-medium text-warning-strong">
          {t("duplicates.hint", { description: duplicate.description })}
        </p>
      )}
    </form>
  );
};

QuickAddForm.propTypes = { visible: PropTypes.bool };

export default QuickAddForm;
