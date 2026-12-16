import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { format, subDays } from "date-fns";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { evaluateAmountExpression, formatEvaluatedAmount, hasAmountExpression, sanitizeAmountInput } from "../../utils/amountExpression.js";
import { dateKeyToDate, DATE_KEY_FORMAT, isDateKey, todayDateKey } from "../../utils/dateUtils";
import formatCurrency, { formatCompactCurrency, moneyLocale } from "../../utils/formatCurrency.jsx";
import { currencySymbol } from "../../utils/currency.js";
import { useAccountCurrency } from "../../hooks/useAccountCurrency.js";
import { useTransactionDraft } from "../../hooks/useTransactionDraft.js";
import { cn } from "../../lib/utils.js";
import { handleRadioKeyDown } from "../../utils/radioGroup.js";
import { compareTransactions } from "../../utils/transactionOrder.js";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { FREQUENCIES, occurrenceDateKey, occurrenceRequestId } from "../../utils/recurrence.js";
import { dateLocale, datePattern } from "../../utils/dateLocale.js";
import { useMediaQuery } from "../../hooks/useMediaQuery.js";
import { FiAlertCircle, FiCamera, FiChevronDown, FiFileText, FiImage, FiLoader, FiMic, FiStar } from "react-icons/fi";
import { usePreferenceList } from "../../hooks/usePreferenceList.js";
import { addFavorite, removeFavorite, sameFavorite } from "../../utils/favorites.js";
import { useCategories } from "../../utils/categories.jsx";
import { suggestCategory } from "../../utils/categorySuggest.js";
import { LANGUAGES, normalizeLanguage } from "../../utils/language.js";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import Switch from "../ui/switch";
import { DialogEntryContext, setDialogAction, useNativeDialogControls } from "../ui/dialogStack.js";
import { hapticSuccess, hapticTap } from "../../platform/haptics.js";
import { dismissKeyboardOnEnter } from "../../platform/native.js";
import { isMobile } from "../../platform/index.js";
import { getCachedReceiptSources, loadReceiptSources } from "../../platform/receiptSources.js";
import { getCachedVoiceSupport, loadVoiceSupport } from "../../platform/voiceAvailability.js";
import TransactionCategoryPicker from "./TransactionCategoryPicker.jsx";

// A new recurring rule defaults to automatic, and can be switched to "ask me first" right away.
const DEFAULT_REPEAT = Object.freeze({ enabled: false, frequency: "monthly", mode: "auto" });

const yesterdayDateKey = () => format(subDays(new Date(), 1), DATE_KEY_FORMAT);

/**
 * The transaction editor shared by the mobile sheet, the desktop modal and the
 * side panel of the transaction list. `onSubmit` receives the validated payload
 * and resolves to `true` when the write succeeded.
 */
const TransactionForm = ({ transaction, initialDraft, onSubmit, onCancel, idPrefix = "transaction", autoFocusAmount = false, quickEntry = false, allowReceiptScan = false, allowVoiceInput, className }) => {
  const isEdit = !!transaction;
  const voiceEnabled = allowVoiceInput ?? !isEdit;
  const { preferences, ready: planningReady, savePreferences } = usePlanning();
  const notification = useNotification();
  const compactAmount = useMediaQuery({ maxWidth: 767, maxHeight: 740 });
  const { t, i18n } = useTranslation();
  const currency = useAccountCurrency();
  const { visibleExpenseCategories = [], visibleIncomeCategories = [] } = useCategories();
  const [submitting, setSubmitting] = useState(false);
  const [receiptSources, setReceiptSources] = useState(() => (allowReceiptScan ? getCachedReceiptSources() : null));
  const [receiptSourcesOpen, setReceiptSourcesOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const dialogEntry = useContext(DialogEntryContext);
  const nativeDialogControls = useNativeDialogControls();
  const scanReceiptRef = useRef(null);
  const [voiceSupport, setVoiceSupport] = useState(() => (voiceEnabled ? getCachedVoiceSupport() : null));
  const [voicePhase, setVoicePhase] = useState(null);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceLanguageOverride, setVoiceLanguageOverride] = useState(null);
  const voiceSessionRef = useRef(null);
  const voiceRunIdRef = useRef(0);
  const voiceLanguage = voiceLanguageOverride || preferences?.voiceLanguage || normalizeLanguage(i18n.language);
  const amountInputRef = useRef(null);
  const fieldsRef = useRef(null);
  const {
    draft: formData, setDraft: setFormData, setField, chooseCategory, setCategoryTouched, categories, history,
    isExpression, evaluatedAmount, parsedAmount, duplicate, buildPayload, markSaved, reset,
  } = useTransactionDraft({ transaction, initialDraft });
  // Saving puts the movement in the history while the form is still on screen,
  // where it would be reported as a duplicate of itself.
  const duplicateKey = JSON.stringify([formData.type, parsedAmount, formData.date, formData.description, formData.category]);
  const [submittedKey, setSubmittedKey] = useState(null);
  const showDuplicate = duplicate && !submitting && duplicateKey !== submittedKey;
  const { list: favorites, save: saveFavorites } = usePreferenceList("favorites");
  const favoriteCandidate = useMemo(() => {
    const description = formData.description.trim() || categories.find((item) => item.value === formData.category)?.label || "";
    if (!description || !formData.category) return null;
    return {
      type: formData.type,
      description,
      category: formData.category,
      amountMinor: parsedAmount ? Math.round(parsedAmount * 100) : null,
    };
  }, [formData.type, formData.description, formData.category, parsedAmount, categories]);
  const savedFavorite = favoriteCandidate ? favorites.find((item) => sameFavorite(item, favoriteCandidate)) : null;
  const toggleFavorite = async () => {
    if (!favoriteCandidate) return;
    const next = savedFavorite ? removeFavorite(favorites, savedFavorite.id) : addFavorite(favorites, favoriteCandidate);
    if (await saveFavorites(next)) {
      notification.success(t(savedFavorite ? "favorites.removed" : "favorites.saved"));
    }
  };
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [repeat, setRepeat] = useState(DEFAULT_REPEAT);

  useEffect(() => {
    if (!allowReceiptScan) {
      setReceiptSources(null);
      return undefined;
    }
    const cached = getCachedReceiptSources();
    if (cached) {
      setReceiptSources(cached);
      return undefined;
    }
    let active = true;
    loadReceiptSources()
      .then((sources) => { if (active && sources) setReceiptSources(sources); });
    return () => { active = false; };
  }, [allowReceiptScan]);

  useEffect(() => {
    if (!voiceEnabled) {
      setVoiceSupport(null);
      return undefined;
    }
    const cached = getCachedVoiceSupport();
    if (cached) {
      setVoiceSupport(cached);
      return undefined;
    }
    let active = true;
    loadVoiceSupport()
      .then((support) => { if (active && support) setVoiceSupport(support); });
    return () => { active = false; };
  }, [voiceEnabled]);

  useEffect(() => () => {
    voiceRunIdRef.current += 1;
    voiceSessionRef.current?.cancel();
    voiceSessionRef.current = null;
  }, []);

  useEffect(() => {
    const fields = fieldsRef.current;
    if (!fields) return undefined;
    let frame;
    const isEditableField = (node) => Boolean(node && fields.contains(node) && node.matches("input, textarea, [contenteditable='true']"));
    const revealFocusedField = () => {
      if (!isEditableField(document.activeElement)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (!isEditableField(field)) return;
        const bounds = fields.getBoundingClientRect();
        const fieldBounds = field.getBoundingClientRect();
        const top = bounds.top + fields.clientTop;
        const bottom = top + fields.clientHeight;
        if (fieldBounds.bottom > bottom) fields.scrollTop += fieldBounds.bottom - bottom + 8;
        else if (fieldBounds.top < top) fields.scrollTop += fieldBounds.top - top - 8;
      });
    };
    // The native keyboard can resize this area after the field receives focus.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(revealFocusedField);
    observer?.observe(fields);
    fields.addEventListener("focusin", revealFocusedField);
    return () => {
      observer?.disconnect();
      fields.removeEventListener("focusin", revealFocusedField);
      cancelAnimationFrame(frame);
    };
  }, []);

  // Reset whenever another transaction is opened in the same form instance.
  const transactionKey = transaction?.id || (initialDraft ? `draft:${JSON.stringify(initialDraft)}` : "new");
  const firstKeyRef = useRef(transactionKey);
  useEffect(() => {
    if (firstKeyRef.current === transactionKey) return;
    firstKeyRef.current = transactionKey;
    voiceRunIdRef.current += 1;
    voiceSessionRef.current?.cancel();
    voiceSessionRef.current = null;
    setVoicePhase(null);
    setVoiceTranscript("");
    reset();
    setSubmittedKey(null);
    setShowDatePicker(false);
    setRepeat(DEFAULT_REPEAT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactionKey]);

  const recentCategories = useMemo(() => {
    if (!quickEntry) return [];
    const byValue = new Map(categories.map((category) => [category.value, category]));
    const latestByCategory = new Map();
    for (const item of history) {
      if (item.type !== formData.type || !byValue.has(item.category)) continue;
      const current = latestByCategory.get(item.category);
      if (!current || compareTransactions(item, current) < 0) {
        latestByCategory.set(item.category, item);
      }
    }
    if (!latestByCategory.size) return categories.slice(0, 3);
    return [...latestByCategory.entries()]
      .sort(([, a], [, b]) => compareTransactions(a, b))
      .slice(0, 3)
      .map(([value]) => byValue.get(value));
  }, [quickEntry, categories, history, formData.type]);

  const today = todayDateKey();
  const yesterday = yesterdayDateKey();
  const dateChoice = showDatePicker || (formData.date !== today && formData.date !== yesterday) ? "other" : formData.date === today ? "today" : "yesterday";


  const handleSubmit = useCallback(async (event) => {
    event?.preventDefault();
    let payload;
    try {
      payload = buildPayload();
    } catch (error) {
      notification.error(error.i18nKey ? t(error.i18nKey) : t("transaction.invalidAmount"));
      return;
    }
    if (submitting || scanning || voicePhase) return;
    if (repeat.enabled && !planningReady) {
      notification.error(t("planning.loadError"));
      return;
    }
    setSubmitting(true);
    setSubmittedKey(duplicateKey);
    if (repeat.enabled && !isEdit) {
      const ruleId = payload.clientRequestId;
      payload.recurring = { id: ruleId, frequency: repeat.frequency, mode: repeat.mode };
      payload.clientRequestId = occurrenceRequestId(ruleId, payload.dateKey);
    }

    let success = false;
    try {
      success = await onSubmit(payload);
    } finally {
      setSubmitting(false);
      if (!success) setSubmittedKey(null);
    }
    if (!success) return;
    markSaved(payload);
    hapticSuccess();
  }, [buildPayload, duplicateKey, isEdit, markSaved, notification, onSubmit, planningReady, repeat, scanning, submitting, t, voicePhase]);

  const nextRepeatLabel = useMemo(() => {
    if (!repeat.enabled) return "";
    try {
      const next = dateKeyToDate(occurrenceDateKey(formData.date, repeat.frequency, 1));
      return format(next, datePattern(i18n.language, "longDay"), { locale: dateLocale(i18n.language) });
    } catch {
      return "";
    }
  }, [repeat.enabled, repeat.frequency, formData.date, i18n.language]);

  const handleScanReceipt = async (source) => {
    if (scanning || voicePhase) return;
    setReceiptSourcesOpen(false);
    setScanning(true);
    try {
      const { scanReceipt } = await import("../../platform/receiptScanner.js");
      const result = await scanReceipt(source, { currency });
      if (!result) return;
      setFormData((previous) => previous.type === "expense" ? {
        ...previous,
        amount: result.amount ?? previous.amount,
        description: result.description ?? previous.description,
        date: result.date ?? previous.date,
      } : previous);
      if (!result.amount || !result.description || !result.date) notification.info(t("ios:transactionModal.receiptIncomplete"));
      else notification.success(t("ios:transactionModal.receiptReview"));
    } catch (error) {
      notification.error(t(error?.code === "cameraPermission" ? "ios:transactionModal.receiptPermission" : "ios:transactionModal.receiptError"));
    } finally {
      setScanning(false);
    }
  };

  scanReceiptRef.current = handleScanReceipt;
  const offersReceipt = Boolean(nativeDialogControls && dialogEntry && allowReceiptScan && formData.type === "expense");
  const hasCamera = Boolean(receiptSources?.camera);
  const hasPhotos = Boolean(receiptSources?.photos);
  const receiptBlocked = submitting || Boolean(voicePhase);
  useEffect(() => {
    if (!offersReceipt || (!hasCamera && !hasPhotos)) return undefined;
    setDialogAction(dialogEntry, {
      camera: hasCamera,
      photos: hasPhotos,
      busy: scanning,
      enabled: !scanning && !receiptBlocked,
      onSelect: (source) => scanReceiptRef.current?.(source),
    });
    return () => setDialogAction(dialogEntry, null);
  }, [offersReceipt, dialogEntry, hasCamera, hasPhotos, scanning, receiptBlocked]);

  const handleVoiceCancel = () => {
    voiceRunIdRef.current += 1;
    voiceSessionRef.current?.cancel();
    voiceSessionRef.current = null;
    setVoicePhase(null);
    setVoiceTranscript("");
  };

  const beginVoiceSession = async (languageCode) => {
    const runId = voiceRunIdRef.current + 1;
    voiceRunIdRef.current = runId;
    setReceiptSourcesOpen(false);
    setVoiceTranscript("");
    setVoicePhase("listening");
    let session = null;
    try {
      const { startVoiceSession } = await import("../../platform/voiceInput.js");
      if (voiceRunIdRef.current !== runId) return;
      session = startVoiceSession({
        language: languageCode,
        today,
        expenseCategories: visibleExpenseCategories,
        incomeCategories: visibleIncomeCategories,
        preferNative: Boolean(voiceSupport?.native),
        onPartial: (text) => {
          if (voiceRunIdRef.current === runId) setVoiceTranscript(text);
        },
        onState: (status) => {
          if (voiceRunIdRef.current === runId) setVoicePhase(status === "processing" ? "processing" : "listening");
        },
      });
      voiceSessionRef.current = session;
      const response = await session.result;
      if (!response || voiceRunIdRef.current !== runId) return;
      const patch = response.draft || {};
      const hasFields = Boolean(patch.amount || patch.description || patch.category || patch.date || patch.type);
      if (!response.transcript || !hasFields) {
        notification.info(t("transactionModal.voiceIncomplete"));
        return;
      }

      const nextType = patch.type || formData.type;
      const targetCategories = nextType === "income" ? visibleIncomeCategories : visibleExpenseCategories;
      const allowedValues = targetCategories.map((item) => item.value);
      const nextDescription = patch.description ?? formData.description;
      const personalMatch = nextDescription
        ? suggestCategory(nextDescription, {
            type: nextType,
            history,
            categories: allowedValues,
            rules: preferences?.categoryRules,
          })
        : null;
      const hasPersonalRuleOrHistory = Boolean(personalMatch && (personalMatch.source === "rule" || personalMatch.source === "history"));

      let nextCategory;
      let lockCategory = false;
      if (patch.explicitCategory && patch.category && allowedValues.includes(patch.category)) {
        nextCategory = patch.category;
        lockCategory = true;
      } else if (hasPersonalRuleOrHistory) {
        nextCategory = personalMatch.category;
      } else if (patch.category && allowedValues.includes(patch.category)) {
        nextCategory = patch.category;
        lockCategory = true;
      } else if (personalMatch) {
        nextCategory = personalMatch.category;
      }

      if (patch.date && (patch.date === today || patch.date === yesterday)) {
        setShowDatePicker(false);
      }
      setCategoryTouched(lockCategory);
      setFormData((previous) => ({
        ...previous,
        type: patch.type ?? previous.type,
        amount: patch.amount ?? previous.amount,
        description: patch.description ?? previous.description,
        date: patch.date ?? previous.date,
        ...(nextCategory ? { category: nextCategory } : {}),
      }));
      hapticSuccess();
      if (!patch.amount && !formData.amount) notification.info(t("transactionModal.voiceIncomplete"));
      else notification.success(t("transactionModal.voiceReview"));
    } catch (error) {
      if (voiceRunIdRef.current !== runId) return;
      const isPermission = error?.code === "microphonePermission" || error?.code === "speechPermission";
      notification.error(t(isPermission ? "transactionModal.voicePermission" : "transactionModal.voiceError"));
    } finally {
      if (voiceRunIdRef.current === runId) {
        voiceSessionRef.current = null;
        setVoicePhase(null);
        setVoiceTranscript("");
      }
    }
  };

  const handleVoiceToggle = () => {
    if (voicePhase === "listening") {
      voiceSessionRef.current?.stop();
      return;
    }
    if (voicePhase || scanning || submitting) return;
    hapticTap();
    beginVoiceSession(voiceLanguage);
  };

  const handleVoiceLanguageChange = async (event) => {
    const nextLanguage = normalizeLanguage(event.target.value);
    if (nextLanguage === voiceLanguage) return;
    setVoiceLanguageOverride(nextLanguage);
    savePreferences?.({ voiceLanguage: nextLanguage }, { silent: true })?.catch?.(() => {});
    if (voicePhase === "listening") {
      const previous = voiceSessionRef.current;
      voiceSessionRef.current = null;
      voiceRunIdRef.current += 1;
      await previous?.cancel?.();
      beginVoiceSession(nextLanguage);
    }
  };

  // Finishing the amount resizes its field and removes the "= total" chip. A
  // tap elsewhere blurs the field on pointer down, so finishing it there moves
  // the layout under the finger and the tap lands on something else (without
  // the closing animation, nothing hides the jump). Wait until the tap is over.
  const pointerDown = useRef(false);
  useEffect(() => {
    const down = () => { pointerDown.current = true; };
    const up = () => { pointerDown.current = false; };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, []);

  const finishAmount = (value) => {
    if (hasAmountExpression(value)) {
      const computed = evaluateAmountExpression(value);
      if (computed !== null) setField("amount", formatEvaluatedAmount(computed));
    } else if (value && value.includes(",")) {
      setField("amount", value.replace(",", "."));
    }
  };

  const handleAmountBlur = (event) => {
    const { value } = event.target;
    if (!pointerDown.current) {
      finishAmount(value);
      return;
    }
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener("click", finish);
      finishAmount(value);
    };
    const afterTap = () => {
      window.removeEventListener("pointerup", afterTap, true);
      window.removeEventListener("pointercancel", afterTap, true);
      // Right after the tap's click has reached its target (window, bubbling);
      // a timer covers the taps that end without a click.
      window.addEventListener("click", finish);
      setTimeout(finish, 0);
    };
    window.addEventListener("pointerup", afterTap, true);
    window.addEventListener("pointercancel", afterTap, true);
  };

  const applyEvaluatedAmount = () => {
    if (evaluatedAmount === null) return;
    setField("amount", formatEvaluatedAmount(evaluatedAmount));
    amountInputRef.current?.focus();
  };

  const chooseDate = (choice) => {
    if (choice === "other") {
      setShowDatePicker(true);
      return;
    }
    setShowDatePicker(false);
    setField("date", choice === "today" ? today : yesterday);
  };

  const submitLabel = isEdit
    ? t("transactionModal.saveChanges")
    : parsedAmount
      ? t(`transactionModal.${formData.type === "income" ? "saveIncomeWithAmount" : "saveExpenseWithAmount"}`, { amount: formatCurrency(parsedAmount) })
      : t(formData.type === "income" ? "transactionModal.addIncome" : "transactionModal.addExpense");

  const handleKeyDown = (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !submitting && !voicePhase && formData.amount && formData.category) {
      event.preventDefault();
      handleSubmit(event);
    }
  };

  const handleFieldsMouseDown = (event) => {
    if (!isMobile() || document.documentElement.dataset.host === "macos" || event.button !== 0) return;
    const focused = document.activeElement;
    if (!(focused instanceof HTMLInputElement) || focused.type !== "text" || !event.currentTarget.contains(focused)) return;
    const target = event.target;
    if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
    if (target instanceof HTMLInputElement && target.type === "text" && target !== focused) {
      // The form already reveals focused fields after resizing. Avoid a second,
      // page-level scroll when WebKit switches keyboard layouts.
      target.focus({ preventScroll: true });
      return;
    }
    const control = target.closest("button[role='radio'], button[role='switch'], button[aria-pressed], button[data-keep-keyboard], summary");
    // Keep editing across inline actions. Controls in portalled dialogs manage their own focus.
    if (control) event.preventDefault();
  };

  const quickDateLabel = !isDateKey(formData.date) || formData.date === today
    ? t("transactions.today")
    : format(dateKeyToDate(formData.date), "PP", { locale: dateLocale(i18n.language) });

  const amountShortcuts = (
    <div className="flex max-w-full gap-2 overflow-x-auto scrollbar-none split:flex-wrap split:justify-center split:overflow-visible" data-swipe-ignore="true">
      {(preferences?.quickAmounts || [5, 10, 20, 50, 100]).map((value) => (
        <button key={value} type="button" data-keep-keyboard className="chip h-9 px-3.5 text-[13px]" onClick={() => setField("amount", String(value))}>
          {formatCompactCurrency(value, i18n.language)}
        </button>
      ))}
    </div>
  );
  const descriptionField = (
    <div className="space-y-2">
      <div className="flex items-baseline gap-1.5">
        <label htmlFor={`${idPrefix}-description`} className="text-sm font-bold">{t("transactionModal.description")}</label>
        <span id={`${idPrefix}-description-hint`} className="text-sm text-muted-foreground">{t("transactionModal.optional")}</span>
      </div>
      <Input
        id={`${idPrefix}-description`}
        type="text"
        placeholder={t("transactionModal.descriptionPlaceholder")}
        value={formData.description}
        onChange={(event) => setField("description", event.target.value)}
        maxLength={200}
        enterKeyHint="done"
        onKeyDown={dismissKeyboardOnEnter}
        aria-label={t("transactionModal.description")}
        aria-describedby={`${idPrefix}-description-hint`}
      />
    </div>
  );
  const otherFields = (
    <div className={cn("space-y-6 short:space-y-4 split:col-start-1 split:row-start-2", quickEntry && "space-y-4 pb-3")}>
      {quickEntry && amountShortcuts}
      <fieldset className="space-y-3">
        <legend className="mb-3 text-sm font-bold short:mb-2">{t("transactionModal.date")}</legend>
        <div
          role="radiogroup"
          aria-label={t("transactionModal.date")}
          className="flex flex-wrap gap-2"
          onKeyDown={(event) => handleRadioKeyDown(event, ["today", "yesterday", "other"], dateChoice, chooseDate)}
        >
          <button type="button" role="radio" aria-checked={dateChoice === "today"} className="chip" onClick={() => chooseDate("today")}>
            {t("transactions.today")}
          </button>
          <button type="button" role="radio" aria-checked={dateChoice === "yesterday"} className="chip" onClick={() => chooseDate("yesterday")}>
            {t("transactions.yesterday")}
          </button>
          <button type="button" role="radio" aria-checked={dateChoice === "other"} className="chip" onClick={() => chooseDate("other")}>
            {t("transactionModal.otherDate")}
          </button>
        </div>
        {dateChoice === "other" && (
          <Input
            id={`${idPrefix}-date`}
            type="date"
            value={formData.date}
            onChange={(event) => event.target.value && setField("date", event.target.value)}
            required
            aria-label={t("transactionModal.date")}
            className="block w-full appearance-none"
          />
        )}
      </fieldset>

      {!isEdit && (
        <section className="space-y-3 rounded-2xl border border-border p-4" aria-labelledby={`${idPrefix}-repeat-label`}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p id={`${idPrefix}-repeat-label`} className="text-sm font-bold">{t("recurring.repeats")}</p>
              <p className="text-[13px] text-muted-foreground">{t("recurring.repeatsHint")}</p>
            </div>
            <Switch
              checked={repeat.enabled}
              disabled={!planningReady}
              aria-labelledby={`${idPrefix}-repeat-label`}
              onCheckedChange={(enabled) => setRepeat((current) => ({ ...current, enabled }))}
            />
          </div>
          {repeat.enabled && (
            <>
              <div
                role="radiogroup"
                aria-label={t("recurring.frequencyLabel")}
                className="segmented grid-cols-3"
                onKeyDown={(event) => handleRadioKeyDown(event, FREQUENCIES, repeat.frequency, (frequency) => setRepeat((current) => ({ ...current, frequency })))}
              >
                {FREQUENCIES.map((frequency) => (
                  <button
                    key={frequency}
                    type="button"
                    role="radio"
                    aria-checked={repeat.frequency === frequency}
                    onClick={() => setRepeat((current) => ({ ...current, frequency }))}
                  >
                    {t(`recurring.frequency.${frequency}`)}
                  </button>
                ))}
              </div>
              <div
                role="radiogroup"
                aria-label={t("recurring.modeLabel")}
                className="segmented grid-cols-2"
                onKeyDown={(event) => handleRadioKeyDown(event, ["auto", "confirm"], repeat.mode, (mode) => setRepeat((current) => ({ ...current, mode })))}
              >
                {["auto", "confirm"].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={repeat.mode === mode}
                    onClick={() => setRepeat((current) => ({ ...current, mode }))}
                  >
                    {t(`recurring.mode.${mode}`)}
                  </button>
                ))}
              </div>
              {nextRepeatLabel && (
                <p className="text-[13px] text-muted-foreground">{t("recurring.nextOn", { date: nextRepeatLabel })}</p>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );

  const showVoiceInput = voiceEnabled && Boolean(voiceSupport);
  const voiceActive = Boolean(voicePhase);
  const voicePanelId = `${idPrefix}-voice-panel`;
  const voiceAction = showVoiceInput && (
    <Button type="button" variant={voiceActive ? "default" : "outline"} className="min-h-11 shrink-0 gap-1.5 px-3"
      disabled={scanning || submitting || voicePhase === "processing"}
      aria-controls={voiceActive ? voicePanelId : undefined} aria-expanded={voiceActive} aria-pressed={voiceActive}
      aria-busy={voicePhase === "processing"} onClick={handleVoiceToggle}>
      {voicePhase === "processing"
        ? <FiLoader className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
        : <FiMic className={cn("shrink-0", voicePhase === "listening" && "motion-safe:animate-pulse")} aria-hidden="true" />}
      {t("transactionModal.voice")}
    </Button>
  );

  const showReceiptSources = allowReceiptScan && (receiptSources?.camera || receiptSources?.photos) && formData.type === "expense";
  const receiptSourcesId = `${idPrefix}-receipt-sources`;
  // With the iPhone Duo vertical bar the receipt button sits there, next to the
  // close button, instead of taking a row of the form.
  const receiptInVerticalBar = Boolean(showReceiptSources && nativeDialogControls && dialogEntry);
  const receiptAction = showReceiptSources && !receiptInVerticalBar && (
    <Button type="button" variant="outline" className="min-h-11 shrink-0 gap-1.5 px-3" disabled={scanning || submitting || voiceActive}
      aria-controls={receiptSourcesOpen ? receiptSourcesId : undefined} aria-expanded={receiptSourcesOpen} aria-busy={scanning}
      aria-label={t(scanning ? "ios:transactionModal.receiptScanning" : "ios:transactionModal.receipt")}
      onClick={() => setReceiptSourcesOpen((open) => !open)}>
      {scanning
        ? <FiLoader className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
        : <FiFileText className="shrink-0" aria-hidden="true" />}
      {t("ios:transactionModal.receipt")}
      <FiChevronDown className={cn("shrink-0", receiptSourcesOpen && "rotate-180")} aria-hidden="true" />
    </Button>
  );

  return (
    <form onSubmit={handleSubmit} onKeyDown={handleKeyDown} className={cn("flex min-h-0 flex-1 flex-col", className)} noValidate>
      {/* One column; two in the dialog on wide screens (and wide but short
          ones), so nothing needs scrolling there: how much and when on the
          left (type, amount, date, repeat), what on the right (description,
          category). */}
      <div ref={fieldsRef} onMouseDown={handleFieldsMouseDown} className={cn("flex-1 overflow-y-auto px-5 pb-6 pt-1 short:pb-4 split:grid split:grid-cols-2 split:grid-rows-[auto_1fr] split:items-start split:gap-x-8 split:gap-y-4 split:space-y-0", quickEntry ? "space-y-3" : "space-y-6 short:space-y-4")}>
        <div className={cn("split:col-start-1 split:row-start-1", quickEntry ? "space-y-3" : "space-y-6 short:space-y-4")}>
        {!quickEntry && (voiceAction || receiptAction) && <div className="flex flex-wrap justify-end gap-2">{voiceAction}{receiptAction}</div>}
        <div className={quickEntry ? "flex flex-wrap items-center gap-2" : undefined}>
        <div
          role="radiogroup"
          aria-label={t("transactionModal.type")}
          className={cn("segmented grid-cols-2", quickEntry && "min-w-0 flex-[1_1_10rem]")}
          onKeyDown={(event) => !scanning && !voiceActive && handleRadioKeyDown(event, ["expense", "income"], formData.type, (next) => setField("type", next))}
        >
          {["expense", "income"].map((type) => (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={formData.type === type}
              disabled={scanning || voiceActive}
              onClick={() => setField("type", type)}
            >
              {type === "expense" ? t("transactionModal.expense") : t("transactionModal.income")}
            </button>
          ))}
        </div>
        {quickEntry && voiceAction}
        {quickEntry && receiptAction}
        </div>
        {voiceActive && (
          <div id={voicePanelId} role="region" aria-label={t("transactionModal.voice")}
            className="space-y-2.5 rounded-2xl border border-primary/30 bg-muted/60 p-3">
            <div role="status" aria-live="polite" className="flex items-start gap-2.5 text-sm">
              {voicePhase === "processing"
                ? <FiLoader className="mt-0.5 h-4 w-4 shrink-0 text-primary motion-safe:animate-spin" aria-hidden="true" />
                : <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary motion-safe:animate-pulse" aria-hidden="true" />}
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-semibold text-foreground">
                  {t(voicePhase === "processing" ? "transactionModal.voiceProcessing" : "transactionModal.voiceListening")}
                </p>
                <p className="break-words text-[13px] text-muted-foreground" data-testid="voice-transcript">
                  {voiceTranscript || t("transactionModal.voicePrompt")}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                aria-label={t("profile.voiceLanguage")}
                data-testid="voice-language-select"
                value={voiceLanguage}
                disabled={voicePhase === "processing"}
                onChange={handleVoiceLanguageChange}
                className="min-h-9 max-w-[10.5rem] rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {LANGUAGES.map(({ code, name }) => (
                  <option key={code} value={code} lang={code}>{name}</option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={handleVoiceCancel}>
                  {t("transactionModal.cancel")}
                </Button>
                {voicePhase === "listening" && (
                  <Button type="button" size="sm" onClick={() => voiceSessionRef.current?.stop()}>
                    {t("transactionModal.voiceDone")}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
        {showReceiptSources && !receiptInVerticalBar && receiptSourcesOpen && (
          <div id={receiptSourcesId} role="group" aria-label={t("ios:transactionModal.receipt")}
            className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-2 rounded-2xl bg-muted/60 p-2">
            {receiptSources.camera && (
              <Button type="button" variant="outline" className="h-auto min-h-11 px-2 py-2 leading-tight"
                onClick={() => handleScanReceipt("camera")}>
                <FiCamera className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 whitespace-normal">{t("ios:transactionModal.scanReceipt")}</span>
              </Button>
            )}
            {receiptSources.photos && (
              <Button type="button" variant="outline" className="h-auto min-h-11 px-2 py-2 leading-tight"
                onClick={() => handleScanReceipt("photos")}>
                <FiImage className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 whitespace-normal">{t("ios:transactionModal.chooseReceiptPhoto")}</span>
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-col items-center gap-3 short:gap-2">
          <label htmlFor={`${idPrefix}-amount`} className="text-sm font-semibold text-muted-foreground short:sr-only">
            {t("transactionModal.amount")}
          </label>
          <div className="flex items-baseline justify-center gap-2 border-b-2 border-primary px-2 pb-1">
            <input
              ref={amountInputRef}
              id={`${idPrefix}-amount`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              autoFocus={autoFocusAmount}
              placeholder={t("transactionModal.amountPlaceholder")}
              value={formData.amount}
              onChange={(event) => setField("amount", sanitizeAmountInput(event.target.value))}
              onBlur={handleAmountBlur}
              required
              aria-label={t("transactionModal.amount")}
              className={cn(
                // No `amount` class: privacy mode never masks what the person is typing.
                "min-w-0 bg-transparent text-right font-display font-extrabold tabular-nums tracking-tight text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:outline-none",
                isExpression ? "w-[11ch] text-3xl" : "w-[7.5ch] text-5xl"
              )}
              style={{ fontSize: isExpression ? "2rem" : compactAmount ? "2.25rem" : "3rem" }}
            />
            <span className="font-display text-3xl font-bold text-muted-foreground" aria-hidden="true">{currencySymbol(currency, moneyLocale(i18n.language))}</span>
          </div>
          {isExpression && evaluatedAmount !== null && (
            <button
              type="button"
              data-keep-keyboard
              data-testid="amount-calc-result"
              onClick={applyEvaluatedAmount}
              className="rounded-full bg-primary/10 px-3 py-1 text-sm font-bold text-primary transition hover:bg-primary/20"
            >
              = {formatCurrency(evaluatedAmount)}
            </button>
          )}
          {!quickEntry && amountShortcuts}
        </div>
        </div>

        <div className={cn("split:col-start-2 split:row-span-2 split:row-start-1", quickEntry ? "space-y-3" : "space-y-6 short:space-y-4")}>
        {!quickEntry && descriptionField}

        <fieldset className="space-y-3">
          <legend className={cn("text-sm font-bold", quickEntry ? "mb-1" : "mb-3 short:mb-2")}>{t("transactionModal.category")}</legend>
          {quickEntry && recentCategories.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("ios:transactionModal.recentCategories")}>
              {recentCategories.map(({ value, label }) => (
                <button key={value} type="button" className="chip h-auto min-h-11 max-w-full flex-[1_0_auto] break-normal px-3.5 py-2 text-center leading-tight"
                  aria-pressed={value === formData.category}
                  onClick={() => chooseCategory(value)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <TransactionCategoryPicker
            categories={categories}
            type={formData.type}
            value={formData.category}
            onChange={chooseCategory}
            sheetOnly={quickEntry}
          />
        </fieldset>
        {quickEntry && descriptionField}
        </div>

        {quickEntry ? (
          <details className="rounded-2xl border border-border px-3 split:col-start-1 split:row-start-2">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
              {t("ios:transactionModal.moreDetails")} · {quickDateLabel}
            </summary>
            {otherFields}
          </details>
        ) : otherFields}
      </div>

      {showDuplicate && (
        <p role="status" data-testid="duplicate-hint" className="mx-5 mb-2 flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2 text-[13px] font-medium text-warning-strong">
          <FiAlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t("duplicates.hint", { description: duplicate.description })}</span>
        </p>
      )}
      <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 short:flex-row short:pb-[calc(0.75rem+env(safe-area-inset-bottom))] short:pt-3 sm:flex-row sm:justify-end sm:pb-4">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} className="short:w-auto sm:w-auto">
            {t("transactionModal.cancel")}
          </Button>
        )}
        {favoriteCandidate && (
          <Button
            type="button"
            variant="ghost"
            onClick={toggleFavorite}
            aria-pressed={Boolean(savedFavorite)}
            title={t(savedFavorite ? "favorites.remove" : "favorites.save")}
            className="short:w-auto sm:w-auto sm:mr-auto"
            data-testid="toggle-favorite"
          >
            <FiStar className={cn("h-4 w-4", savedFavorite && "fill-current text-warning-strong")} aria-hidden="true" />
            <span className="short:sr-only">{t(savedFavorite ? "favorites.remove" : "favorites.save")}</span>
          </Button>
        )}
        <Button
          type="submit"
          size="lg"
          className="w-full short:w-auto short:min-w-0 short:flex-1 sm:w-auto sm:min-w-[14rem] sm:flex-none"
          disabled={submitting || scanning || voiceActive || !formData.amount || !formData.category}
        >
          {submitting ? (isEdit ? t("transactionModal.saving") : t("transactionModal.adding")) : submitLabel}
        </Button>
      </div>
    </form>
  );
};

TransactionForm.propTypes = {
  transaction: PropTypes.object,
  initialDraft: PropTypes.object,
  onSubmit: PropTypes.func.isRequired,
  onCancel: PropTypes.func,
  idPrefix: PropTypes.string,
  autoFocusAmount: PropTypes.bool,
  quickEntry: PropTypes.bool,
  allowReceiptScan: PropTypes.bool,
  allowVoiceInput: PropTypes.bool,
  className: PropTypes.string,
};

export default TransactionForm;
