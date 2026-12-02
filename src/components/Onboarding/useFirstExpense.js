import { useEffect, useMemo, useRef, useState } from "react";
import { suggestCategory } from "../../utils/categorySuggest.js";
import { currencyFractionDigits } from "../../utils/currency.js";
import { parseMoneyToMinor } from "../../utils/money.js";
import { hapticSuccess, hapticTap } from "../../platform/haptics.js";
import { suggestedAmountMinor } from "../../utils/onboardingSetup.js";
import { EXPENSE_CATEGORIES, categoryLabel } from "./onboardingModel.js";

/** Examples offered as chips: a merchant typed letter by letter, then its amount. */
export const EXAMPLES = [
  { key: "groceries", amount: 42.3 },
  { key: "dinner", amount: 12.5 },
  { key: "train", amount: 19.9 },
];

/**
 * State of the first-expense card, shared by the onboarding step and the
 * landing page: description, amount, the category guessed from the text (or
 * chosen by hand) and the typing animation of the examples. `onSave` receives
 * `{ id, description, amountMinor, category }`.
 */
const useFirstExpense = ({ t, currency, formatInput, reduceMotion, saved, onSave }) => {
  const [description, setDescriptionValue] = useState(saved?.description || "");
  const [amountText, setAmountTextValue] = useState(saved ? formatInput(saved.amountMinor) : "");
  const [manualCategory, setManualCategory] = useState(saved?.category || null);
  const [isSaved, setIsSaved] = useState(Boolean(saved));
  const [status, setStatus] = useState("");
  const typingRef = useRef(0);
  const timerRef = useRef(null);

  useEffect(() => () => {
    typingRef.current += 1;
    clearTimeout(timerRef.current);
  }, []);

  const suggestion = useMemo(() => {
    if (description.trim().length < 3) return null;
    return suggestCategory(description, { type: "expense", categories: EXPENSE_CATEGORIES })?.category || "altro";
  }, [description]);
  const category = manualCategory || suggestion;
  const amountMinor = useMemo(() => {
    try {
      return parseMoneyToMinor(amountText, { maxDecimals: currencyFractionDigits(currency) });
    } catch {
      return null;
    }
  }, [amountText, currency]);
  const canSave = !isSaved && Boolean(description.trim() && amountMinor && category);

  const edited = () => {
    setIsSaved(false);
    setStatus("");
  };

  const runExample = (example) => {
    hapticTap();
    const run = typingRef.current + 1;
    typingRef.current = run;
    clearTimeout(timerRef.current);
    setManualCategory(null);
    edited();
    const text = t(`expense.examples.${example.key}`);
    const amount = formatInput(suggestedAmountMinor(example.amount, currency));
    if (reduceMotion) {
      setDescriptionValue(text);
      setAmountTextValue(amount);
      return;
    }
    setDescriptionValue("");
    setAmountTextValue("");
    let index = 0;
    const tick = () => {
      if (typingRef.current !== run) return;
      index += 1;
      setDescriptionValue(text.slice(0, index));
      if (index < text.length) timerRef.current = setTimeout(tick, 45);
      else setAmountTextValue(amount);
    };
    timerRef.current = setTimeout(tick, 45);
  };

  const save = (event) => {
    event.preventDefault();
    if (!canSave) return;
    onSave({
      id: saved?.id || crypto.randomUUID(),
      description: description.trim(),
      amountMinor,
      category,
    });
    setIsSaved(true);
    setStatus(t("expense.savedStatus", { category: categoryLabel(t, category) }));
    hapticSuccess();
  };

  return {
    description,
    setDescription: (value) => { setDescriptionValue(value); edited(); },
    amountText,
    setAmountText: (value) => { setAmountTextValue(value); edited(); },
    category,
    suggested: Boolean(category && !manualCategory),
    chooseCategory: (value) => { setManualCategory(value || null); edited(); },
    isSaved,
    status,
    canSave,
    runExample,
    save,
  };
};

export default useFirstExpense;
