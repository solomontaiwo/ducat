import { useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { CategoryBadge } from "../Transaction/TransactionRow.jsx";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import Sheet from "../ui/sheet";
import { formatSignedAmount, moneyLocale } from "../../utils/formatCurrency.jsx";
import { currencySymbol } from "../../utils/currency.js";
import { useAccountCurrency } from "../../hooks/useAccountCurrency.js";
import { minorToMajor, parseMoneyToMinor } from "../../utils/money.js";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { hapticSuccess } from "../../platform/haptics.js";
import { describeWhen, shortDate, toAmountInput } from "./planningFormat.js";

/** Recurring movements due soon; the ones that ask first get a "Record" button. */
const UpcomingList = ({ items }) => {
  const { t, i18n } = useTranslation();
  const currency = useAccountCurrency();
  const { registerOccurrence } = usePlanning();
  const notification = useNotification();
  const [confirming, setConfirming] = useState(null);
  const [amountInput, setAmountInput] = useState("");
  const [busy, setBusy] = useState(false);

  const openConfirm = (item) => {
    setConfirming(item);
    setAmountInput(toAmountInput(item.rule.amountMinor, i18n.language));
  };

  const handleConfirmRegister = async (event) => {
    event?.preventDefault();
    if (!confirming || busy) return;
    let amountMinor;
    try {
      amountMinor = parseMoneyToMinor(amountInput.replace(",", "."));
    } catch (error) {
      notification.error(error.i18nKey ? t(error.i18nKey) : t("transaction.invalidAmount"));
      return;
    }
    setBusy(true);
    try {
      const { rule } = confirming;
      const ok = amountMinor === rule.amountMinor
        ? await registerOccurrence(rule)
        : await registerOccurrence(rule, { amountMinor });
      if (ok) {
        hapticSuccess();
        setConfirming(null);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ul className="divide-y divide-border">
        {items.map((item) => {
          const { rule } = item;
          const canRegister = rule.mode === "confirm" && item.daysAway <= 0;
          const amount = formatSignedAmount(minorToMajor(rule.amountMinor), rule.type);
          const when = describeWhen(item, i18n.language, t);
          return (
            <li key={rule.id} className="flex min-w-0 items-center gap-3 py-3">
              <CategoryBadge category={rule.category} type={rule.type} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[15px] font-semibold leading-snug">{rule.description}</span>
                <span className="truncate text-[13px] font-medium text-muted-foreground">
                  {canRegister ? `${amount} · ${when}` : `${when.charAt(0).toUpperCase()}${when.slice(1)} · ${t(`recurring.modeShort.${rule.mode}`)}`}
                </span>
              </span>
              {canRegister ? (
                <Button size="sm" onClick={() => openConfirm(item)} disabled={busy && confirming?.rule.id === rule.id} className="shrink-0">
                  {t("recurring.register")}
                </Button>
              ) : (
                <span className={rule.type === "income" ? "amount shrink-0 text-base text-income" : "amount shrink-0 text-base"}>{amount}</span>
              )}
            </li>
          );
        })}
      </ul>

      <Sheet
        open={!!confirming}
        onOpenChange={(open) => { if (!open && !busy) setConfirming(null); }}
        title={confirming?.rule.description ?? ""}
        description={confirming ? shortDate(confirming.dateKey, i18n.language) : undefined}
        className="sm:max-w-sm"
        footer={(
          <Button size="lg" className="w-full" onClick={handleConfirmRegister} disabled={busy || !amountInput.trim()}>
            {busy ? t("transactionModal.saving") : t("recurring.register")}
          </Button>
        )}
      >
        <form onSubmit={handleConfirmRegister} className="space-y-2">
          <Label htmlFor="confirm-recurring-amount">
            {t("transaction.amount", { symbol: currencySymbol(currency, moneyLocale(i18n.language)) })}
          </Label>
          <Input
            id="confirm-recurring-amount"
            inputMode="decimal"
            autoComplete="off"
            value={amountInput}
            onChange={(event) => setAmountInput(event.target.value.replace(/[^0-9.,]/g, ""))}
            disabled={busy}
          />
          <p className="text-xs text-muted-foreground">{t("recurring.registerAmountHint")}</p>
        </form>
      </Sheet>
    </>
  );
};

UpcomingList.propTypes = {
  items: PropTypes.arrayOf(PropTypes.shape({
    rule: PropTypes.object.isRequired,
    dateKey: PropTypes.string.isRequired,
    daysAway: PropTypes.number.isRequired,
  })).isRequired,
};

export default UpcomingList;
