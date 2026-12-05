import "../../utils/onboardingTranslations.js";
import "../Onboarding/onboarding.css";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiArrowRight } from "react-icons/fi";
import { useNavigate } from "../../router/RouterProvider";
import { Button } from "../ui/button";
import AnimatedNumber from "../ui/AnimatedNumber.jsx";
import { readOnboardingDraft, saveOnboardingDraft, suggestedAmountMinor } from "../../utils/onboardingSetup.js";
import { ExampleChips, ExpenseForm, TodayCard } from "../Onboarding/FirstExpense.jsx";
import useFirstExpense from "../Onboarding/useFirstExpense.js";
import { onboardingCurrency, prefersReducedMotion, useMoney } from "../Onboarding/onboardingModel.js";

// The onboarding opens on the month step once the first expense is in.
const MONTH_STEP = 2;

const isStoredTransaction = (value) => Boolean(value) && typeof value.id === "string"
  && typeof value.description === "string" && value.description.trim().length > 0
  && Number.isSafeInteger(value.amountMinor) && value.amountMinor > 0 && typeof value.category === "string";

/** The onboarding draft of this device, if it uses the same currency. */
const sameCurrencyDraft = (currency) => {
  const draft = readOnboardingDraft();
  return draft?.currency === currency ? draft : null;
};

/**
 * The first step of the onboarding, on the website's landing page: visitors
 * log an expense where they are, see the month react, then carry on in the
 * onboarding with that expense already saved. It goes into the onboarding
 * draft, never into the local data.
 */
const LandingTry = () => {
  const { t } = useTranslation("onboarding");
  const navigate = useNavigate();
  const currency = useMemo(onboardingCurrency, []);
  const { money, signed, formatInput } = useMoney(currency);
  const reduceMotion = useMemo(prefersReducedMotion, []);
  const [saved, setSaved] = useState(() => {
    const transaction = sameCurrencyDraft(currency)?.transaction;
    return isStoredTransaction(transaction) ? transaction : null;
  });

  const keep = (transaction, step) => {
    const draft = sameCurrencyDraft(currency) || {};
    const current = Number.isInteger(draft.step) ? draft.step : 0;
    saveOnboardingDraft({ ...draft, currency, transaction, step: Math.max(current, step) });
  };

  const entry = useFirstExpense({
    t, currency, formatInput, reduceMotion, saved,
    onSave: (transaction) => {
      setSaved(transaction);
      keep(transaction, 0);
    },
  });

  const income = suggestedAmountMinor(2500, currency);
  const left = income - (saved?.amountMinor || 0);

  const continueHere = () => {
    keep(saved, MONTH_STEP);
    navigate("/welcome");
  };

  return (
    <section id="try" className="ob-embed scroll-mt-24" aria-labelledby="try-title">
      <div className="ob-embed-copy">
        <p className="ob-eyebrow">{t("landing.eyebrow")}</p>
        <h2 id="try-title">{t("landing.title")}</h2>
        <p>{t("landing.body")}</p>
        <ExampleChips entry={entry} t={t} />
        {saved && (
          <div className="ob-embed-next">
            <Button size="lg" className="h-12 gap-2 rounded-full px-6 text-base" onClick={continueHere}>
              {t("landing.continue")}<FiArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <small>{t("landing.continueHint")}</small>
          </div>
        )}
      </div>
      <div className="ob-embed-vis">
        <div className="ob-hero">
          <div className="ob-hero-label">{t("welcome.left")}</div>
          <div className="ob-hero-value"><AnimatedNumber value={left} format={(value) => money(Math.round(value))} /></div>
          <div className="ob-hero-row">
            <div><small>{t("welcome.income")}</small><b>{signed(income)}</b></div>
            <div><small>{t("welcome.expenses")}</small><b>{saved ? signed(-saved.amountMinor) : money(0)}</b></div>
          </div>
          <small className="ob-embed-sample">{t("landing.sample")}</small>
        </div>
        <ExpenseForm entry={entry} t={t} currency={currency} formatInput={formatInput} />
        <TodayCard saved={saved} t={t} money={money} signed={signed} />
      </div>
    </section>
  );
};

export default LandingTry;
