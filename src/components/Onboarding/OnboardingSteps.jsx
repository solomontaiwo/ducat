import { useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import {
  FiBriefcase, FiCheck, FiCloud, FiCoffee, FiLock, FiRepeat, FiShoppingCart, FiSmartphone, FiUnlock,
} from "react-icons/fi";
import AnimatedNumber from "../ui/AnimatedNumber.jsx";
import { cn } from "../../lib/utils.js";
import { hapticSuccess, hapticTap } from "../../platform/haptics.js";
import { FaceGlyph, Scramble, StepHeading } from "./OnboardingParts.jsx";
import { categoryLabel, contextShape, suggestedAmountMinor } from "./onboardingModel.js";

const logo = `${import.meta.env.BASE_URL}icon-192.png`;

/** The two halves of a step: the illustrative visual and the words with their controls. */
const Step = ({ ctx, vis, copy, visLabel, visClassName }) => (
  <>
    <div className={cn("ob-vis", ctx.enterClass, visClassName)} role={visLabel ? "group" : undefined} aria-label={visLabel}>{vis}</div>
    <div className={cn("ob-copy", ctx.enterClass)}>{copy}</div>
  </>
);

Step.propTypes = {
  ctx: contextShape.isRequired,
  vis: PropTypes.node.isRequired,
  copy: PropTypes.node.isRequired,
  visLabel: PropTypes.string,
  visClassName: PropTypes.string,
};

/* ---------------------------------------------------------------- welcome */

export const WelcomeStep = ({ ctx }) => {
  const { t, money, signed, currency } = ctx;
  const sample = useMemo(() => ({
    income: suggestedAmountMinor(2500, currency),
    expenses: suggestedAmountMinor(75, currency),
    groceries: suggestedAmountMinor(42.3, currency),
    streaming: suggestedAmountMinor(13.99, currency),
  }), [currency]);
  const left = sample.income - sample.expenses;
  // Counts up from zero once the step is on screen.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(left));
    return () => cancelAnimationFrame(frame);
  }, [left]);

  const floats = [
    { key: "salary", icon: FiBriefcase, tone: "income", label: t("welcome.salary"), value: signed(sample.income), positive: true },
    { key: "groceries", icon: FiShoppingCart, label: t("welcome.groceries"), value: signed(-sample.groceries) },
    { key: "streaming", icon: FiRepeat, label: t("welcome.streaming"), value: signed(-sample.streaming) },
    { key: "budget", icon: FiCoffee, label: t("welcome.budget"), value: t("welcome.budgetUsed", { percent: 68 }) },
  ];

  return (
    <Step
      ctx={ctx}
      visLabel={t("welcome.preview")}
      visClassName="ob-welcome-vis"
      vis={(
        <>
          {floats.map(({ key, icon: Icon, tone, label, value, positive }) => (
            <div key={key} className="ob-float" aria-hidden="true">
              <span className="ob-badge" data-tone={tone}><Icon className="h-4 w-4" /></span>
              <span>{label}<b className={positive ? "text-income" : "text-muted-foreground"}>{value}</b></span>
            </div>
          ))}
          <div className="ob-hero">
            <div className="ob-hero-label">{t("welcome.left")}</div>
            <div className="ob-hero-value"><AnimatedNumber value={shown} format={(value) => money(Math.round(value))} /></div>
            <div className="ob-bar" aria-hidden="true"><i style={{ width: "3%" }} /></div>
            <div className="ob-hero-row">
              <div><small>{t("welcome.income")}</small><b>{signed(sample.income)}</b></div>
              <div><small>{t("welcome.expenses")}</small><b>{signed(-sample.expenses)}</b></div>
            </div>
          </div>
        </>
      )}
      copy={(
        <>
          <div className="ob-brand">
            <img src={logo} alt="" width="36" height="36" className="h-9 w-9 rounded-[11px] shadow-sm" />
            {t("appName", { ns: "translation" })}
          </div>
          <StepHeading ctx={ctx}>{t("welcome.title")}</StepHeading>
          <p>{t("welcome.body")}</p>
          <div className="ob-perks">
            {["quickEntry", "paydayCycle", "recurring", "forecast"].map((key) => (
              <span key={key}><FiCheck className="h-4 w-4" aria-hidden="true" />{t(`welcome.highlights.${key}`)}</span>
            ))}
          </div>
        </>
      )}
    />
  );
};

WelcomeStep.propTypes = { ctx: contextShape.isRequired };

/* ---------------------------------------------------------------- privacy */

const HOLD_MS = 900;

export const PrivacyStep = ({ ctx, unlockMethod }) => {
  const { t, signed, reduceMotion, currency } = ctx;
  const [locked, setLocked] = useState(false);
  const [pressing, setPressing] = useState(false);
  const [face, setFace] = useState(null);
  const holdTimer = useRef(null);
  const justLocked = useRef(false);
  const faceTimers = useRef([]);

  useEffect(() => () => {
    clearTimeout(holdTimer.current);
    faceTimers.current.forEach(clearTimeout);
  }, []);

  // Fixed, purely illustrative rows so nothing is collected during onboarding.
  const rows = useMemo(() => [
    {
      key: "groceries",
      title: t("welcome.groceries"),
      detail: categoryLabel(t, "supermercato"),
      amount: signed(-suggestedAmountMinor(42.3, currency)),
      icon: FiShoppingCart,
    },
    {
      key: "streaming",
      title: t("privacy.streaming"),
      detail: t("privacy.recurring"),
      amount: signed(-suggestedAmountMinor(13.99, currency)),
      icon: FiRepeat,
    },
    {
      key: "salary",
      title: t("welcome.salary"),
      detail: t("privacy.income"),
      amount: signed(suggestedAmountMinor(2500, currency)),
      icon: FiBriefcase,
      income: true,
    },
  ], [t, signed, currency]);

  const lock = () => {
    clearTimeout(holdTimer.current);
    setPressing(false);
    setLocked(true);
    justLocked.current = true;
    hapticSuccess();
  };

  const unlock = () => {
    if (face) return;
    hapticTap();
    if (reduceMotion) {
      setLocked(false);
      return;
    }
    setFace("scan");
    faceTimers.current = [
      setTimeout(() => setFace("ok"), 1000),
      setTimeout(() => { setFace(null); setLocked(false); }, 1500),
    ];
  };

  const cancelHold = () => {
    clearTimeout(holdTimer.current);
    setPressing(false);
  };

  const onPointerDown = (event) => {
    if (locked || face) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setPressing(true);
    hapticTap();
    holdTimer.current = setTimeout(lock, reduceMotion ? 0 : HOLD_MS);
  };

  const onClick = (event) => {
    if (justLocked.current) {
      justLocked.current = false;
      return;
    }
    if (locked) {
      unlock();
      return;
    }
    // Keyboard and assistive technologies activate with a click: no hold needed.
    if (event.detail === 0) {
      lock();
      justLocked.current = false;
    }
  };

  const unlockLabel = unlockMethod ? t("privacy.unlock", { method: unlockMethod }) : t("privacy.unlockGeneric");

  return (
    <Step
      ctx={ctx}
      vis={(
        <>
          {/* Tapping the encrypted card unlocks it too; the button below stays the
              way in for the keyboard and assistive technologies. */}
          <div className="ob-card ob-vault" data-locked={locked} onClick={locked ? unlock : undefined}>
            <div className="ob-vault-head">
              <span className="ob-badge">{locked ? <FiLock className="h-4 w-4" aria-hidden="true" /> : <FiUnlock className="h-4 w-4" aria-hidden="true" />}</span>
              <div>
                <b>{locked ? t("privacy.cipherTitle") : t("privacy.plainTitle")}</b>
                <small role="status">{locked ? t("privacy.cipher") : t("privacy.plain")}</small>
              </div>
            </div>
            {rows.map((row) => {
              const Icon = row.icon;
              return (
                <div key={`${row.key}-${row.title}-${row.amount}`} className="ob-row">
                  <span className="ob-badge" data-tone={row.income ? "income" : undefined}><Icon className="h-4 w-4" aria-hidden="true" /></span>
                  <span className="ob-row-text">
                    <b className="ob-cipher"><Scramble text={row.title} locked={locked} reduceMotion={reduceMotion} /></b>
                    <small className="ob-cipher"><Scramble text={row.detail} locked={locked} reduceMotion={reduceMotion} /></small>
                  </span>
                  <span className="ob-row-amount ob-cipher"><Scramble text={row.amount} locked={locked} reduceMotion={reduceMotion} /></span>
                  <span className="sr-only">{locked ? t("privacy.cipher") : `${row.title}, ${row.detail}, ${row.amount}`}</span>
                </div>
              );
            })}
            {locked && !face && (
              <span className="ob-tap" aria-hidden="true">
                <span>
                  <span className="ob-tap-dot"><FiUnlock className="h-3.5 w-3.5" /></span>
                  {unlockMethod ? t("privacy.tapMethod", { method: unlockMethod }) : t("privacy.tap")}
                </span>
              </span>
            )}
          </div>
          {face && (
            <div className="ob-face" data-ok={face === "ok"} aria-hidden="true">
              <div>{unlockMethod === "Face ID" ? <FaceGlyph /> : <FiUnlock className="h-16 w-16 text-primary" />}</div>
            </div>
          )}
        </>
      )}
      copy={(
        <>
          <StepHeading ctx={ctx}>{t("privacy.title")}</StepHeading>
          <p>{t("privacy.body")}</p>
          <button
            type="button"
            className="ob-hold"
            data-pressing={pressing}
            onPointerDown={onPointerDown}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
            onContextMenu={(event) => event.preventDefault()}
            onClick={onClick}
          >
            <span className="ob-hold-ring" aria-hidden="true">
              <svg className="ob-ring" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="none" strokeWidth="4" /><circle cx="24" cy="24" r="21" fill="none" strokeWidth="4" strokeLinecap="round" /></svg>
              {locked ? <FiUnlock className="h-5 w-5" /> : <FiLock className="h-5 w-5" />}
            </span>
            <span>
              {locked ? unlockLabel : t("privacy.hold")}
              <small>{locked ? t("privacy.unlockHint") : t("privacy.holdHint")}</small>
            </span>
          </button>
          <div className="ob-perks">
            {["noAds", "offline", "privacyMode"].map((key) => (
              <span key={key}><FiCheck className="h-4 w-4" aria-hidden="true" />{t(`privacy.${key}`)}</span>
            ))}
          </div>
        </>
      )}
    />
  );
};

PrivacyStep.propTypes = {
  ctx: contextShape.isRequired,
  unlockMethod: PropTypes.string,
};

/* ------------------------------------------------------------------ ready */

export const ReadyStep = ({ ctx }) => {
  const { t } = ctx;
  const modes = [
    {
      key: "cloud",
      featured: true,
      icon: FiCloud,
      title: t("ready.cloudTitle"),
      subtitle: t("ready.cloudSubtitle"),
      points: [t("ready.cloudSync"), t("ready.cloudBackup")],
    },
    {
      key: "local",
      featured: false,
      icon: FiSmartphone,
      title: t("ready.localTitle"),
      subtitle: t("ready.localSubtitle"),
      points: [t("ready.localOnly"), t("ready.localSwitch")],
    },
  ];

  return (
    <Step
      ctx={ctx}
      vis={(
        <div className="ob-modes">
          {modes.map(({ key, featured, icon: Icon, title, subtitle, points }) => (
            <div key={key} className="ob-card ob-mode-card" data-featured={featured || undefined}>
              <div className="ob-mode-head">
                <span className="ob-badge" data-tone={featured ? "primary" : undefined}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <b>{title}</b>
                  <small>{subtitle}</small>
                </div>
              </div>
              <ul className="ob-mode-list">
                {points.map((point) => (
                  <li key={point}>
                    <FiCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      copy={(
        <>
          <StepHeading ctx={ctx}>{t("ready.title")}</StepHeading>
          <p>{t("ready.body")}</p>
          <p className="ob-fine">{t("ready.localNote")}</p>
        </>
      )}
    />
  );
};

ReadyStep.propTypes = { ctx: contextShape.isRequired };
