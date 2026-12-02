import "../../utils/onboardingTranslations.js";
import "./onboarding.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiChevronLeft } from "react-icons/fi";
import { useNavigate } from "../../router/RouterProvider";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { Button } from "../ui/button";
import formatCurrency, { moneyLocale } from "../../utils/formatCurrency.jsx";
import { currencyFractionDigits, isSupportedCurrency } from "../../utils/currency.js";
import { deviceCurrency } from "../../utils/currencyRegions.js";
import { minorToMajor } from "../../utils/money.js";
import { MOBILE, DESKTOP, runtime } from "../../platform/index.js";
import { hapticTap } from "../../platform/haptics.js";
import {
  DEFAULT_PAYDAY, applyPlanToDemo, buildPlan, clearOnboardingDraft, clearPendingSetup, incomeRange,
  readOnboardingDraft, saveOnboardingDraft, savePendingSetup,
} from "../../utils/onboardingSetup.js";
import { ExpenseStep, FixedStep, MonthStep, PrivacyStep, ReadyStep, WelcomeStep } from "./OnboardingSteps.jsx";
import { fixedName } from "./onboardingModel.js";

const STEPS = [WelcomeStep, ExpenseStep, MonthStep, FixedStep, PrivacyStep, ReadyStep];
const LAST = STEPS.length - 1;

const isInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const isAmount = (value) => Number.isSafeInteger(value) && value > 0;
const isText = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 200;

/** A stored draft, if it is still usable with this device's currency. */
const restoreDraft = (currency) => {
  const draft = readOnboardingDraft();
  if (!draft || draft.currency !== currency) return null;
  const fixed = Array.isArray(draft.fixed) ? draft.fixed.filter((item) => item && typeof item.key === "string"
    && isAmount(item.amountMinor) && isInt(item.day, 1, 31) && isText(item.category)
    && (item.preset ? typeof item.preset === "string" : isText(item.name))) : [];
  const transaction = draft.transaction && isText(draft.transaction.description) && isAmount(draft.transaction.amountMinor)
    && isText(draft.transaction.category) && typeof draft.transaction.id === "string" ? draft.transaction : null;
  return {
    step: isInt(draft.step, 0, LAST) ? draft.step : 0,
    payday: isInt(draft.payday, 1, 31) ? draft.payday : DEFAULT_PAYDAY,
    incomeMinor: Number.isSafeInteger(draft.incomeMinor) && draft.incomeMinor >= 0 ? draft.incomeMinor : incomeRange(currency).initial,
    fixed,
    transaction,
  };
};

const prefersReducedMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
const isEditable = (element) => Boolean(element && (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName)));

/** Name of the biometric unlock the illustration mentions, when there is one. */
const useUnlockMethod = () => {
  const [method, setMethod] = useState(() => (
    runtime() === DESKTOP && /Mac/i.test(typeof navigator === "undefined" ? "" : navigator.userAgent) ? "Touch ID" : null
  ));
  useEffect(() => {
    if (runtime() !== MOBILE) return undefined;
    let active = true;
    import("../../platform/biometrics.js")
      .then(({ checkBiometricAvailability }) => checkBiometricAvailability())
      .then(({ biometryType }) => {
        const names = { faceID: "Face ID", touchID: "Touch ID", opticID: "Optic ID" };
        if (active) setMethod(names[biometryType] || null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  return method;
};

/**
 * First-run experience: six short steps where the visitor uses Ducat with
 * their own numbers instead of reading about it. The choices become the
 * demo's data or, after sign-up, the new account's.
 */
const Onboarding = () => {
  const { t } = useTranslation("onboarding");
  const navigate = useNavigate();
  const { startDemo } = useUnifiedTransactions();
  const currency = useMemo(() => {
    const code = deviceCurrency();
    return isSupportedCurrency(code) ? code : "EUR";
  }, []);
  const today = useMemo(() => new Date(), []);
  const [state, setState] = useState(() => restoreDraft(currency) || {
    step: 0,
    payday: DEFAULT_PAYDAY,
    incomeMinor: incomeRange(currency).initial,
    fixed: [],
    transaction: null,
  });
  const [direction, setDirection] = useState("next");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const headingRef = useRef(null);
  const rootRef = useRef(null);
  const swipeRef = useRef(null);
  const arrivedRef = useRef(false);
  const unlockMethod = useUnlockMethod();
  const reduceMotion = useMemo(prefersReducedMotion, []);

  const update = useCallback((patch) => setState((previous) => ({ ...previous, ...patch })), []);

  useEffect(() => {
    saveOnboardingDraft({ ...state, currency });
  }, [state, currency]);

  const goTo = useCallback((index) => {
    const next = Math.max(0, Math.min(LAST, index));
    if (next === state.step) return;
    setDirection(next > state.step ? "next" : "prev");
    update({ step: next });
    setError("");
    hapticTap();
  }, [state.step, update]);

  // A new step starts at the top, with its title announced.
  useEffect(() => {
    if (!arrivedRef.current) {
      arrivedRef.current = true;
      return;
    }
    window.scrollTo?.(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [state.step]);

  // Arrow keys move between steps, unless the person is typing or in a sheet.
  useEffect(() => {
    const onKey = (event) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
      if (isEditable(event.target) || document.querySelector('[role="dialog"]')) return;
      if (event.key === "ArrowRight") goTo(state.step + 1);
      if (event.key === "ArrowLeft") goTo(state.step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, state.step]);

  // No rubber-band bounce on iOS while the screen fits; scrolling stays when it doesn't.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const preventBounce = (event) => {
      if (event.touches.length === 1 && root.scrollHeight <= window.innerHeight + 1) event.preventDefault();
    };
    root.addEventListener("touchmove", preventBounce, { passive: false });
    return () => root.removeEventListener("touchmove", preventBounce);
  }, []);

  const onSwipeStart = (event) => {
    const touch = event.touches.length === 1 ? event.touches[0] : null;
    const interactive = event.target.closest?.("input, select, textarea, button, a, [role='radiogroup']");
    swipeRef.current = touch && !interactive ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const onSwipeEnd = (event) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start || event.changedTouches.length !== 1) return;
    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy)) return;
    goTo(state.step + (dx < 0 ? 1 : -1));
  };

  const money = useCallback((minor) => formatCurrency(minorToMajor(minor), undefined, currency), [currency]);
  const signed = useCallback((minor) => `${minor < 0 ? "−" : "+"}${money(Math.abs(minor))}`, [money]);
  const shortDate = useCallback((date) => new Intl.DateTimeFormat(moneyLocale(), { day: "numeric", month: "short" }).format(date), []);
  const formatInput = useCallback((minor) => {
    const digits = currencyFractionDigits(currency);
    return new Intl.NumberFormat(moneyLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })
      .format(minorToMajor(minor));
  }, [currency]);

  const finalSetup = () => ({
    currency,
    payday: state.payday,
    incomeMinor: state.incomeMinor,
    salaryLabel: t("categories.stipendio", { ns: "translation" }),
    fixed: state.fixed.map((item) => ({
      key: item.key,
      description: fixedName(item, t),
      category: item.category,
      amountMinor: item.amountMinor,
      day: item.day,
    })),
    transaction: state.transaction,
  });

  const createAccount = () => {
    hapticTap("medium");
    savePendingSetup(finalSetup());
    navigate("/register");
  };

  const continueWithoutAccount = () => {
    if (busy) return;
    hapticTap("medium");
    setBusy(true);
    try {
      const hasData = applyPlanToDemo(buildPlan(finalSetup(), new Date()));
      clearPendingSetup();
      clearOnboardingDraft();
      startDemo({ seed: !hasData });
      navigate("/dashboard");
    } catch (failure) {
      console.error("Unable to prepare the demo from the onboarding", failure);
      setError(t("ready.error"));
      setBusy(false);
    }
  };

  const ctx = {
    t,
    state,
    update,
    money,
    signed,
    shortDate,
    formatInput,
    currency,
    today,
    reduceMotion,
    headingRef,
    enterClass: direction === "next" ? "ob-enter-next" : "ob-enter-prev",
  };
  const StepComponent = STEPS[state.step];

  const footer = {
    0: { primary: t("welcome.start"), onPrimary: () => goTo(1), secondary: t("welcome.login"), onSecondary: () => { hapticTap(); navigate("/login"); } },
    [LAST]: { primary: t("ready.create"), onPrimary: createAccount, secondary: t("ready.demo"), onSecondary: continueWithoutAccount },
  }[state.step] || { primary: t("continue"), onPrimary: () => goTo(state.step + 1) };

  return (
    <section ref={rootRef} className="ob" aria-label={t("label")}>
      <div className="ob-aurora" aria-hidden="true"><i /><i /><i /></div>
      <div className="ob-top">
        <button
          type="button"
          className="ob-icon-button"
          onClick={() => goTo(state.step - 1)}
          aria-label={t("back")}
          data-hidden={state.step === 0}
          tabIndex={state.step === 0 ? -1 : undefined}
          aria-hidden={state.step === 0 ? true : undefined}
        >
          <FiChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <div
          className="ob-progress"
          role="progressbar"
          aria-label={t("label")}
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={state.step + 1}
          aria-valuetext={t("progress", { current: state.step + 1, total: STEPS.length })}
        >
          {STEPS.map((_, index) => <span key={index} data-done={index <= state.step} />)}
        </div>
        <button
          type="button"
          className="ob-skip"
          onClick={() => goTo(LAST)}
          data-hidden={state.step === LAST}
          tabIndex={state.step === LAST ? -1 : undefined}
          aria-hidden={state.step === LAST ? true : undefined}
        >
          {t("skip")}
        </button>
      </div>

      <div className="ob-stage" key={state.step} onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd} onTouchCancel={() => { swipeRef.current = null; }}>
        <StepComponent ctx={ctx} unlockMethod={unlockMethod} />
      </div>

      <div className="ob-foot">
        {error && <p role="alert" className="pb-1 text-center text-sm font-semibold text-destructive">{error}</p>}
        <Button className="ob-primary" onClick={footer.onPrimary} disabled={busy}>{footer.primary}</Button>
        {footer.secondary && (
          <button type="button" className="ob-secondary" onClick={footer.onSecondary} disabled={busy}>{footer.secondary}</button>
        )}
      </div>
    </section>
  );
};

export default Onboarding;
