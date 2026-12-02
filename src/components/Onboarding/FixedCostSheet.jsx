import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import Sheet from "../ui/sheet.jsx";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { suggestCategory } from "../../utils/categorySuggest.js";
import { currencyFractionDigits } from "../../utils/currency.js";
import { parseMoneyToMinor } from "../../utils/money.js";
import { contextShape } from "./onboardingModel.js";

const DAYS = Array.from({ length: 31 }, (_, index) => index + 1);
const EXPENSE_CATEGORIES = [
  "supermercato", "alimentazione", "trasporti", "casa", "abbonamenti", "shopping", "salute",
  "intrattenimento", "viaggi", "tasse",
];

/**
 * Edits one fixed cost of the onboarding: amount and day for a preset, also
 * the name for a cost the person adds. `item` is null when closed and
 * `{ new: true }` for a new one.
 */
const FixedCostSheet = ({ ctx, item, onClose, onSave, onRemove }) => {
  const { t, formatInput, currency } = ctx;
  const isNew = Boolean(item?.new);
  const isCustom = isNew || (item && !item.preset);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(1);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!item) return;
    setName(item.name || "");
    setAmount(item.amountMinor ? formatInput(item.amountMinor) : "");
    setDay(item.day || 1);
    setTouched(false);
  }, [item, formatInput]);

  const amountMinor = useMemo(() => {
    try {
      return parseMoneyToMinor(amount, { maxDecimals: currencyFractionDigits(currency) });
    } catch {
      return null;
    }
  }, [amount, currency]);
  const nameValid = !isCustom || name.trim().length > 0;
  const valid = Boolean(amountMinor) && nameValid;

  const submit = (event) => {
    event.preventDefault();
    setTouched(true);
    if (!valid) return;
    const description = name.trim();
    onSave({
      ...(isNew ? {} : item),
      key: isNew ? `custom-${crypto.randomUUID()}` : item.key,
      ...(isCustom ? {
        name: description,
        category: suggestCategory(description, { type: "expense", categories: EXPENSE_CATEGORIES })?.category || "altro",
      } : {}),
      amountMinor,
      day,
      new: undefined,
    });
  };

  return (
    <Sheet
      open={Boolean(item)}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={isNew ? t("fixed.newTitle") : (item?.name || (item?.preset ? t(`fixed.presets.${item.preset}`) : t("fixed.editTitle")))}
      footer={(
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="outline" className="flex-1" onClick={() => onRemove(item.key)}>{t("fixed.remove")}</Button>
          )}
          <Button type="submit" form="ob-fixed-form" className="flex-1">{t("fixed.done")}</Button>
        </div>
      )}
    >
      <form id="ob-fixed-form" className="space-y-4" onSubmit={submit} noValidate>
        {isCustom && (
          <div className="space-y-2">
            <Label htmlFor="ob-fixed-name">{t("fixed.name")}</Label>
            <Input
              id="ob-fixed-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("fixed.namePlaceholder")}
              maxLength={200}
              aria-invalid={touched && !nameValid}
              autoComplete="off"
            />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="ob-fixed-amount">{t("fixed.amount")}</Label>
          <Input
            id="ob-fixed-amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            inputMode="decimal"
            aria-invalid={touched && !amountMinor}
            autoComplete="off"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ob-fixed-day">{t("fixed.day")}</Label>
          <select
            id="ob-fixed-day"
            value={day}
            onChange={(event) => setDay(Number(event.target.value))}
            className="h-11 w-full rounded-xl border border-input bg-card px-3 text-base"
          >
            {DAYS.map((value) => <option key={value} value={value}>{t("fixed.dayShort", { day: value })}</option>)}
          </select>
        </div>
      </form>
    </Sheet>
  );
};

FixedCostSheet.propTypes = {
  ctx: contextShape.isRequired,
  item: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
};

export default FixedCostSheet;
