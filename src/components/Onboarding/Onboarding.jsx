import "../../utils/onboardingTranslations.js";
import "./onboarding.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiChevronLeft } from "react-icons/fi";
import { useNavigate } from "../../router/RouterProvider";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { Button } from "../ui/button";
import { MOBILE, DESKTOP, runtime } from "../../platform/index.js";
import { hapticTap } from "../../platform/haptics.js";
import { PrivacyStep, ReadyStep, WelcomeStep } from "./OnboardingSteps.jsx";
import { onboardingCurrency, prefersReducedMotion, useMoney } from "./onboardingModel.js";

const STEPS = [WelcomeStep, PrivacyStep, ReadyStep];
const LAST = STEPS.length - 1;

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
 * First-run experience: three short, purely illustrative steps introducing
 * Ducat, its on-device encryption, and the choice between a cloud account and
 * starting cleanly on this device without an account.
 */
const Onboarding = () => {
  const { t } = useTranslation("onboarding");
  const navigate = useNavigate();
  const { startLocal } = useTransactionActions();
  const currency = useMemo(onboardingCurrency, []);
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState("next");
  const headingRef = useRef(null);
  const rootRef = useRef(null);
  const swipeRef = useRef(null);
  const arrivedRef = useRef(false);
  const unlockMethod = useUnlockMethod();
  const reduceMotion = useMemo(prefersReducedMotion, []);

  const goTo = useCallback((index) => {
    const next = Math.max(0, Math.min(LAST, index));
    if (next === step) return;
    setDirection(next > step ? "next" : "prev");
    setStep(next);
    hapticTap();
  }, [step]);

  // A new step starts at the top, with its title announced.
  useEffect(() => {
    if (!arrivedRef.current) {
      arrivedRef.current = true;
      return;
    }
    window.scrollTo?.(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  // Arrow keys move between steps, unless the person is typing or in a sheet.
  useEffect(() => {
    const onKey = (event) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
      if (isEditable(event.target) || document.querySelector('[role="dialog"]')) return;
      if (event.key === "ArrowRight") goTo(step + 1);
      if (event.key === "ArrowLeft") goTo(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, step]);

  // The onboarding is one screen: the page never scrolls or bounces on touch,
  // while a step taller than a small phone scrolls inside its own stage.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const scrollsItself = (element) => {
      for (let node = element; node && node !== root; node = node.parentElement) {
        const { overflowY } = getComputedStyle(node);
        if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight + 1) return true;
      }
      return false;
    };
    const preventScroll = (event) => {
      if (event.touches.length !== 1) return;
      if (!scrollsItself(event.target)) event.preventDefault();
    };
    root.addEventListener("touchmove", preventScroll, { passive: false });
    return () => root.removeEventListener("touchmove", preventScroll);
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
    goTo(step + (dx < 0 ? 1 : -1));
  };

  const { money, signed } = useMoney(currency);

  const createAccount = () => {
    hapticTap("medium");
    navigate("/register");
  };

  const continueWithoutAccount = () => {
    hapticTap("medium");
    startLocal();
    navigate("/dashboard");
  };

  const ctx = {
    t,
    money,
    signed,
    currency,
    reduceMotion,
    headingRef,
    enterClass: direction === "next" ? "ob-enter-next" : "ob-enter-prev",
  };
  const StepComponent = STEPS[step];

  const footer = {
    0: { primary: t("welcome.start"), onPrimary: () => goTo(1), secondary: t("welcome.login"), onSecondary: () => { hapticTap(); navigate("/login"); } },
    [LAST]: { primary: t("ready.create"), onPrimary: createAccount, secondary: t("ready.local"), onSecondary: continueWithoutAccount },
  }[step] || { primary: t("continue"), onPrimary: () => goTo(step + 1) };

  return (
    <section ref={rootRef} className="ob" aria-label={t("label")}>
      <div className="ob-aurora" aria-hidden="true"><i /><i /><i /></div>
      <div className="ob-top">
        <button
          type="button"
          className="ob-icon-button"
          onClick={() => goTo(step - 1)}
          aria-label={t("back")}
          data-hidden={step === 0}
          tabIndex={step === 0 ? -1 : undefined}
          aria-hidden={step === 0 ? true : undefined}
        >
          <FiChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <div
          className="ob-progress"
          role="progressbar"
          aria-label={t("label")}
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={step + 1}
          aria-valuetext={t("progress", { current: step + 1, total: STEPS.length })}
        >
          {STEPS.map((_, index) => <span key={index} data-done={index <= step} />)}
        </div>
        <button
          type="button"
          className="ob-skip"
          onClick={() => goTo(LAST)}
          data-hidden={step === LAST}
          tabIndex={step === LAST ? -1 : undefined}
          aria-hidden={step === LAST ? true : undefined}
        >
          {t("skip")}
        </button>
      </div>

      <div className="ob-stage" key={step} onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd} onTouchCancel={() => { swipeRef.current = null; }}>
        <StepComponent ctx={ctx} unlockMethod={unlockMethod} />
      </div>

      <div className="ob-foot">
        <Button className="ob-primary" onClick={footer.onPrimary}>{footer.primary}</Button>
        {footer.secondary && (
          <button type="button" className="ob-secondary" onClick={footer.onSecondary}>{footer.secondary}</button>
        )}
      </div>
    </section>
  );
};

export default Onboarding;
