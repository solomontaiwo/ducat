import { useMemo } from "react";
import PropTypes from "prop-types";
import { DEFAULT_CURRENCY, currencyFractionDigits, isSupportedCurrency } from "../../utils/currency.js";
import { deviceCurrency } from "../../utils/currencyRegions.js";
import formatCurrency from "../../utils/formatCurrency.jsx";
import { minorToMajor } from "../../utils/money.js";

// Rough euro rates used only to show realistic illustrative preview figures in
// the visitor's currency. Nothing from the onboarding is ever saved.
const EURO_RATES = {
  EUR: 1, USD: 1.1, GBP: 0.85, CHF: 0.95, SEK: 11.5, NOK: 11.7, DKK: 7.5, ISK: 150,
  PLN: 4.3, CZK: 25, HUF: 400, RON: 5, RSD: 117, BAM: 2, MKD: 61.5, ALL: 100, UAH: 45,
  TRY: 40, CAD: 1.5, AUD: 1.65, NZD: 1.8, JPY: 165, CNY: 8, HKD: 8.5, SGD: 1.45, INR: 95,
  BRL: 6, MXN: 20, ZAR: 20, ILS: 4, AED: 4, SAR: 4.1, MAD: 10.7, KRW: 1500,
};

/** Rounds to two significant figures: 7_475 → 7_500, 160.9 → 160. */
const niceRound = (value) => {
  if (value <= 0) return 0;
  const magnitude = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / magnitude) * magnitude;
};

const toMinor = (major, currency) => {
  const digits = currencyFractionDigits(currency);
  const factor = 10 ** digits;
  // Stored amounts always use hundredths, whatever the currency's own digits.
  return Math.round(Math.round(major * factor) / factor * 100);
};

/** A euro amount expressed as an illustrative amount (in minor units) of `currency`. */
export const suggestedAmountMinor = (euro, currency = DEFAULT_CURRENCY) => {
  const rate = EURO_RATES[currency] ?? 1;
  const major = rate === 1 ? euro : niceRound(euro * rate);
  return toMinor(major, currency);
};

/** Shape shared by every step: what the onboarding shell hands down. */
export const contextShape = PropTypes.shape({
  t: PropTypes.func.isRequired,
  money: PropTypes.func.isRequired,
  signed: PropTypes.func.isRequired,
  currency: PropTypes.string.isRequired,
  reduceMotion: PropTypes.bool.isRequired,
  headingRef: PropTypes.object.isRequired,
  enterClass: PropTypes.string.isRequired,
});

/** Name of a category in the main namespace, from a component using "onboarding". */
export const categoryLabel = (t, category) => t(`categories.${category}`, { ns: "translation" });

/** The currency of this device, if Ducat supports it; euro otherwise. */
export const onboardingCurrency = () => {
  const code = deviceCurrency();
  return isSupportedCurrency(code) ? code : "EUR";
};

/** Formatters for illustrative amounts in minor units of `currency`. */
export const useMoney = (currency) => useMemo(() => {
  const money = (minor) => formatCurrency(minorToMajor(minor), undefined, currency);
  return {
    money,
    signed: (minor) => `${minor < 0 ? "−" : "+"}${money(Math.abs(minor))}`,
  };
}, [currency]);

/** Whether the person asked the system for less motion. */
export const prefersReducedMotion = () => typeof window !== "undefined"
  && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
