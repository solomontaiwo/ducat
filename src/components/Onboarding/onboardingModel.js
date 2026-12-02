import { useMemo } from "react";
import PropTypes from "prop-types";
import { FiActivity, FiHome, FiSmartphone, FiTv, FiZap } from "react-icons/fi";
import { getCategoryIcon } from "../../utils/categoryIcons.jsx";
import { currencyFractionDigits, isSupportedCurrency } from "../../utils/currency.js";
import { deviceCurrency } from "../../utils/currencyRegions.js";
import formatCurrency, { moneyLocale } from "../../utils/formatCurrency.jsx";
import { minorToMajor } from "../../utils/money.js";

/** Shape shared by every step: what the onboarding shell hands down. */
export const contextShape = PropTypes.shape({
  t: PropTypes.func.isRequired,
  state: PropTypes.object.isRequired,
  update: PropTypes.func.isRequired,
  money: PropTypes.func.isRequired,
  signed: PropTypes.func.isRequired,
  shortDate: PropTypes.func.isRequired,
  formatInput: PropTypes.func.isRequired,
  currency: PropTypes.string.isRequired,
  today: PropTypes.instanceOf(Date).isRequired,
  reduceMotion: PropTypes.bool.isRequired,
  headingRef: PropTypes.object.isRequired,
  enterClass: PropTypes.string.isRequired,
});

/** Expense categories offered for the first movement ("altro" last). */
export const EXPENSE_CATEGORIES = [
  "supermercato", "alimentazione", "trasporti", "casa", "abbonamenti", "shopping", "salute",
  "intrattenimento", "viaggi", "tasse", "altro",
];

export const PRESET_ICONS = { rent: FiHome, utilities: FiZap, phone: FiSmartphone, streaming: FiTv, gym: FiActivity };

export const fixedIcon = (item) => PRESET_ICONS[item.preset] || getCategoryIcon(item.category, "expense");

/** Display name of a fixed cost: the one typed by the person, or the preset's. */
export const fixedName = (item, t) => item.name || t(`fixed.presets.${item.preset}`);

/** Name of a category in the main namespace, from a component using "onboarding". */
export const categoryLabel = (t, category) => t(`categories.${category}`, { ns: "translation" });

/** The currency of this device, if Ducat supports it; euro otherwise. */
export const onboardingCurrency = () => {
  const code = deviceCurrency();
  return isSupportedCurrency(code) ? code : "EUR";
};

/** Formatters for amounts in minor units of `currency`. */
export const useMoney = (currency) => useMemo(() => {
  const money = (minor) => formatCurrency(minorToMajor(minor), undefined, currency);
  const digits = currencyFractionDigits(currency);
  return {
    money,
    signed: (minor) => `${minor < 0 ? "−" : "+"}${money(Math.abs(minor))}`,
    shortDate: (date) => new Intl.DateTimeFormat(moneyLocale(), { day: "numeric", month: "short" }).format(date),
    formatInput: (minor) => new Intl.NumberFormat(moneyLocale(), {
      minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false,
    }).format(minorToMajor(minor)),
  };
}, [currency]);

/** Whether the person asked the system for less motion. */
export const prefersReducedMotion = () => typeof window !== "undefined"
  && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
