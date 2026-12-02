import PropTypes from "prop-types";
import { FiCheck, FiZap } from "react-icons/fi";
import { Button } from "../ui/button";
import { getCategoryIcon } from "../../utils/categoryIcons.jsx";
import { currencySymbol } from "../../utils/currency.js";
import { moneyLocale } from "../../utils/formatCurrency.jsx";
import { EXAMPLES } from "./useFirstExpense.js";
import { EXPENSE_CATEGORIES, categoryLabel } from "./onboardingModel.js";

const entryShape = PropTypes.shape({
  description: PropTypes.string.isRequired,
  setDescription: PropTypes.func.isRequired,
  amountText: PropTypes.string.isRequired,
  setAmountText: PropTypes.func.isRequired,
  category: PropTypes.string,
  suggested: PropTypes.bool.isRequired,
  chooseCategory: PropTypes.func.isRequired,
  isSaved: PropTypes.bool.isRequired,
  status: PropTypes.string.isRequired,
  canSave: PropTypes.bool.isRequired,
  runExample: PropTypes.func.isRequired,
  save: PropTypes.func.isRequired,
});

const transactionShape = PropTypes.shape({
  description: PropTypes.string.isRequired,
  amountMinor: PropTypes.number.isRequired,
  category: PropTypes.string.isRequired,
});

/** Amount, description and the category Ducat guesses, with the save button. */
export const ExpenseForm = ({ entry, t, currency, formatInput }) => {
  const CategoryIcon = entry.category ? getCategoryIcon(entry.category, "expense") : FiZap;
  return (
    <form className="ob-card p-4" onSubmit={entry.save}>
      <label className="ob-amount">
        <span aria-hidden="true">−</span>
        <input
          value={entry.amountText}
          onChange={(event) => entry.setAmountText(event.target.value)}
          inputMode="decimal"
          placeholder={formatInput(0)}
          aria-label={t("expense.amount")}
          autoComplete="off"
        />
        <span aria-hidden="true">{currencySymbol(currency, moneyLocale())}</span>
      </label>
      <input
        className="ob-field"
        value={entry.description}
        onChange={(event) => entry.setDescription(event.target.value)}
        placeholder={t("expense.description")}
        aria-label={t("expense.description")}
        autoComplete="off"
        enterKeyHint="done"
        maxLength={200}
      />
      <div className="ob-category" data-state={entry.category ? "on" : "empty"}>
        <span key={entry.category || "none"} className="ob-badge"><CategoryIcon className="h-4 w-4" aria-hidden="true" /></span>
        <span>{entry.category ? categoryLabel(t, entry.category) : t("expense.categoryPending")}</span>
        {entry.suggested && (
          <em><FiZap className="h-3 w-3" aria-hidden="true" />{t("expense.suggested")}</em>
        )}
        <select
          value={entry.category || ""}
          onChange={(event) => entry.chooseCategory(event.target.value)}
          aria-label={t("expense.category")}
        >
          {!entry.category && <option value="">{t("expense.categoryPending")}</option>}
          {EXPENSE_CATEGORIES.map((value) => <option key={value} value={value}>{categoryLabel(t, value)}</option>)}
        </select>
      </div>
      <Button type="submit" className="ob-save gap-2" disabled={!entry.canSave} data-saved={entry.isSaved}>
        {entry.isSaved ? <><FiCheck className="h-4 w-4" aria-hidden="true" />{t("expense.saved")}</> : t("expense.save")}
      </Button>
      <p role="status" className="sr-only">{entry.status}</p>
    </form>
  );
};

ExpenseForm.propTypes = {
  entry: entryShape.isRequired,
  t: PropTypes.func.isRequired,
  currency: PropTypes.string.isRequired,
  formatInput: PropTypes.func.isRequired,
};

/** Today's list: the saved movement drops in, or a placeholder before it. */
export const TodayCard = ({ saved, t, money, signed }) => {
  const SavedIcon = saved ? getCategoryIcon(saved.category, "expense") : null;
  return (
    <div className="ob-card ob-today px-3.5 py-3" data-empty={!saved}>
      <div className="mb-1.5 flex justify-between text-sm text-muted-foreground">
        <b className="text-foreground">{t("expense.today")}</b>
        <span className="tabular-nums">{saved ? signed(-saved.amountMinor) : money(0)}</span>
      </div>
      {saved ? (
        <div key={`${saved.description}-${saved.amountMinor}-${saved.category}`} className="ob-row ob-row-new">
          <span className="ob-badge"><SavedIcon className="h-4 w-4" aria-hidden="true" /></span>
          <span className="ob-row-text">
            <b>{saved.description}</b>
            <small>{categoryLabel(t, saved.category)} · {t("expense.now")}</small>
          </span>
          <span className="ob-row-amount">{signed(-saved.amountMinor)}</span>
        </div>
      ) : (
        <div className="ob-ghost">{t("expense.empty")}</div>
      )}
    </div>
  );
};

TodayCard.propTypes = {
  saved: transactionShape,
  t: PropTypes.func.isRequired,
  money: PropTypes.func.isRequired,
  signed: PropTypes.func.isRequired,
};

/** The example merchants, each typed into the form when tapped. */
export const ExampleChips = ({ entry, t }) => (
  <div className="flex flex-wrap gap-2">
    {EXAMPLES.map((example) => (
      <button key={example.key} type="button" className="ob-chip" onClick={() => entry.runExample(example)}>
        {t(`expense.examples.${example.key}`)}
      </button>
    ))}
  </div>
);

ExampleChips.propTypes = { entry: entryShape.isRequired, t: PropTypes.func.isRequired };
