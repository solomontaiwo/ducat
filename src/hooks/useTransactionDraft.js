import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCategories } from "../utils/categories.jsx";
import { usePlanning } from "../context/PlanningProvider.jsx";
import { useUnifiedTransactions } from "../context/UnifiedTransactionProvider.jsx";
import { minorToMajor, parseMoneyToMinor } from "../utils/money";
import { evaluateAmountExpression, formatEvaluatedAmount, hasAmountExpression } from "../utils/amountExpression.js";
import { coerceDateKey, dateKeyToDate, isDateKey, todayDateKey } from "../utils/dateUtils";
import { readLocalValue, writeLocalValue } from "../utils/storage.js";
import { suggestCategory } from "../utils/categorySuggest.js";
import { findLikelyDuplicate } from "../utils/duplicates.js";

/** Type and category of the last movement added, used when preferences say "last used". */
export const LAST_USED_KEY = "ducat-quick-add-preferences";

const EMPTY = Object.freeze([]);

const readLastUsed = () => {
  try {
    const parsed = JSON.parse(readLocalValue(LAST_USED_KEY) || "null");
    return parsed ? { type: parsed.type === "income" ? "income" : "expense", category: parsed.category || null } : null;
  } catch {
    return null;
  }
};

/**
 * Where a draft starts: the movement being edited, otherwise the preferences
 * (or the last type and category used), with an optional draft on top.
 */
export const initialDraftState = (transaction, expenseCategories, incomeCategories, preferences, initialDraft) => {
  if (transaction) {
    return {
      type: transaction.type,
      amount: transaction.amount?.toString() || "",
      description: transaction.description || "",
      date: transaction.dateKey || coerceDateKey(transaction.date),
      category: transaction.category || "",
    };
  }
  const listFor = (type) => (type === "income" ? incomeCategories : expenseCategories);
  const validCategory = (type, category) => (listFor(type).some((item) => item.value === category) ? category : listFor(type)[0]?.value || "");

  let base;
  if (preferences && preferences.defaultType && preferences.defaultType !== "last") {
    const type = preferences.defaultType === "income" ? "income" : "expense";
    base = { type, category: validCategory(type, preferences.defaultCategory) };
  } else {
    const last = readLastUsed();
    const type = last?.type || "expense";
    // A category that disappeared since keeps the stored value: the form drops
    // it once the list loads, as it does for any category that is not valid.
    base = { type, category: last?.category || listFor(type)[0]?.value || "" };
  }
  const state = { ...base, amount: "", description: "", date: todayDateKey() };
  if (!initialDraft) return state;

  const type = initialDraft.type === "income" || initialDraft.type === "expense" ? initialDraft.type : state.type;
  const category = initialDraft.category && listFor(type).some((item) => item.value === initialDraft.category)
    ? initialDraft.category
    : validCategory(type, state.category);
  return {
    ...state,
    type,
    category,
    amount: initialDraft.amount ?? state.amount,
    description: initialDraft.description ?? state.description,
    date: isDateKey(initialDraft.date) ? initialDraft.date : state.date,
  };
};

/** The amount in minor units, evaluating "12,50 + 4" first; throws a MoneyError otherwise. */
export const parseDraftAmount = (raw) => {
  if (hasAmountExpression(raw)) {
    const computed = evaluateAmountExpression(raw);
    if (computed === null) throw new Error("Invalid expression");
    return parseMoneyToMinor(formatEvaluatedAmount(computed));
  }
  return parseMoneyToMinor(raw);
};

/**
 * The state behind every "new movement" form (the sheet, the desktop modal,
 * the side panel and the dashboard quick-entry row), so they all start, guess
 * the category and build the saved movement the same way.
 */
export const useTransactionDraft = ({ transaction = null, initialDraft = null } = {}) => {
  const {
    visibleExpenseCategories = EMPTY,
    visibleIncomeCategories = EMPTY,
    expenseCategories: allExpense = EMPTY,
    incomeCategories: allIncome = EMPTY,
  } = useCategories();
  const { preferences } = usePlanning();
  const { transactions: history = EMPTY } = useUnifiedTransactions();
  const isEdit = Boolean(transaction);

  const startState = () => initialDraftState(transaction, visibleExpenseCategories, visibleIncomeCategories, preferences, initialDraft);
  const [draft, setDraft] = useState(startState);
  // Once the user picks a category by hand, suggestions stop overriding it.
  const [categoryTouched, setCategoryTouched] = useState(() => Boolean(initialDraft?.category));
  const requestIdRef = useRef(crypto.randomUUID());

  // Hidden categories stay out of the list, except the one a movement already uses.
  const categories = useMemo(() => {
    const visible = draft.type === "expense" ? visibleExpenseCategories : visibleIncomeCategories;
    if (!transaction?.category || visible.some((item) => item.value === transaction.category)) return visible;
    const all = draft.type === "expense" ? allExpense : allIncome;
    const current = all.find((item) => item.value === transaction.category);
    return current ? [current, ...visible] : visible;
  }, [draft.type, visibleExpenseCategories, visibleIncomeCategories, allExpense, allIncome, transaction?.category]);

  // Preferences and hidden categories can load after the form: keep the category valid.
  useEffect(() => {
    if (!categories.some((item) => item.value === draft.category)) {
      setDraft((previous) => ({ ...previous, category: categories[0]?.value || "" }));
    }
  }, [categories, draft.category]);

  const suggestion = useMemo(() => {
    if (isEdit) return null;
    return suggestCategory(draft.description, {
      type: draft.type,
      history,
      categories: categories.map((item) => item.value),
      rules: preferences?.categoryRules,
    });
  }, [isEdit, draft.description, draft.type, history, categories, preferences?.categoryRules]);

  useEffect(() => {
    if (suggestion && !categoryTouched && draft.category !== suggestion.category) {
      setDraft((previous) => ({ ...previous, category: suggestion.category }));
    }
  }, [suggestion, categoryTouched, draft.category]);

  // A new movement left open past midnight keeps "today" meaning today.
  const todayRef = useRef(todayDateKey());
  useEffect(() => {
    if (isEdit) return undefined;
    const sync = () => {
      const now = todayDateKey();
      if (now === todayRef.current) return;
      const previous = todayRef.current;
      todayRef.current = now;
      setDraft((current) => (current.date === previous ? { ...current, date: now } : current));
    };
    const interval = window.setInterval(sync, 60_000);
    window.addEventListener("focus", sync);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", sync);
    };
  }, [isEdit]);

  const isExpression = hasAmountExpression(draft.amount);
  const evaluatedAmount = useMemo(() => (isExpression ? evaluateAmountExpression(draft.amount) : null), [draft.amount, isExpression]);
  const parsedAmount = useMemo(() => {
    if (isExpression) return evaluatedAmount;
    try {
      return minorToMajor(parseMoneyToMinor(draft.amount));
    } catch {
      return null;
    }
  }, [draft.amount, isExpression, evaluatedAmount]);

  // A movement like this one already recorded that day: a hint, never a block.
  const duplicate = useMemo(() => {
    if (isEdit || parsedAmount === null) return null;
    return findLikelyDuplicate({
      type: draft.type,
      amountMinor: Math.round(parsedAmount * 100),
      dateKey: draft.date,
      description: draft.description,
      category: draft.category,
    }, history);
  }, [isEdit, parsedAmount, draft.type, draft.date, draft.description, draft.category, history]);

  const setField = useCallback((field, value) => setDraft((previous) => ({ ...previous, [field]: value })), []);
  const chooseCategory = useCallback((value) => {
    setCategoryTouched(true);
    setDraft((previous) => ({ ...previous, category: value }));
  }, []);

  /** Starts over from the beginning (another movement opened in the same form). */
  const reset = () => {
    setDraft(startState());
    setCategoryTouched(Boolean(initialDraft?.category));
    requestIdRef.current = crypto.randomUUID();
  };

  /** After a save: a fresh request ID, and the type and category remembered for next time. */
  const markSaved = useCallback((saved) => {
    if (!isEdit) writeLocalValue(LAST_USED_KEY, JSON.stringify({ type: saved.type, category: saved.category }));
    requestIdRef.current = crypto.randomUUID();
  }, [isEdit]);

  /** The movement to save; throws a MoneyError (or an Error) when the amount is not valid. */
  const buildPayload = useCallback(() => {
    const amountMinor = parseDraftAmount(draft.amount);
    const categoryLabel = categories.find((item) => item.value === draft.category)?.label || draft.category;
    return {
      type: draft.type,
      amountMinor,
      amount: minorToMajor(amountMinor),
      description: draft.description.trim() || categoryLabel,
      dateKey: draft.date,
      date: dateKeyToDate(draft.date),
      category: draft.category,
      clientRequestId: requestIdRef.current,
    };
  }, [draft, categories]);

  return {
    draft,
    setDraft,
    setField,
    chooseCategory,
    setCategoryTouched,
    categories,
    history,
    isExpression,
    evaluatedAmount,
    parsedAmount,
    duplicate,
    buildPayload,
    markSaved,
    reset,
    requestId: requestIdRef,
  };
};
