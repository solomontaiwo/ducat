import { differenceInCalendarDays, getDaysInMonth, startOfDay } from "date-fns";
import { cycleMonthFor, cycleRange } from "./monthCycle.js";
import { dateToDateKey } from "./dateUtils.js";
import { currencyFractionDigits, isSupportedCurrency, DEFAULT_CURRENCY } from "./currency.js";
import { readLocalValue, removeLocalValue, writeLocalBatch, writeLocalValue } from "./storage.js";
import { DEMO_PREFERENCES_KEY, DEMO_RECURRING_KEY, DEMO_TRANSACTIONS_KEY } from "./demoStorage.js";
import { recurringInputSchema } from "../schemas/planning.js";
import { ONBOARDING_DRAFT_KEY, ONBOARDING_SETUP_KEY } from "./onboardingKeys.js";
import { transactionV2InputSchema } from "../schemas/transaction.jsx";

/**
 * First-run setup. The onboarding lets a visitor try Ducat with their own
 * numbers (first expense, income and payday, fixed costs). What they chose
 * becomes real data: written to the demo right away, or kept on the device
 * and applied to the account on the first verified sign-in.
 */

// The draft (in-progress onboarding, so a relaunch resumes where the person
// left) and the finished setup waiting for a new account.
export { ONBOARDING_DRAFT_KEY, ONBOARDING_SETUP_KEY } from "./onboardingKeys.js";
/** A setup older than this is forgotten instead of applied. */
export const SETUP_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const SETUP_VERSION = 1;

// Rough euro rates (2025), only to suggest believable amounts in the device
// currency. Every suggestion is shown, editable, and confirmed by the person.
const EURO_RATES = {
  EUR: 1, USD: 1.1, GBP: 0.85, CHF: 0.95, SEK: 11.5, NOK: 11.7, DKK: 7.5, ISK: 150,
  PLN: 4.3, CZK: 25, HUF: 400, RON: 5, RSD: 117, BAM: 2, MKD: 61.5, ALL: 100, UAH: 45,
  TRY: 40, CAD: 1.5, AUD: 1.65, NZD: 1.8, JPY: 165, CNY: 8, HKD: 8.5, SGD: 1.45, INR: 95,
  BRL: 6, MXN: 20, ZAR: 20, ILS: 4, AED: 4, SAR: 4.1, MAD: 10.7, KRW: 1500,
};

/** Fixed costs offered as one-tap tiles; amounts in euro, scaled per currency. */
export const FIXED_PRESETS = Object.freeze([
  { key: "rent", category: "casa", amount: 650, day: 5 },
  { key: "utilities", category: "casa", amount: 85, day: 18 },
  { key: "phone", category: "casa", amount: 15, day: 9 },
  { key: "streaming", category: "abbonamenti", amount: 13.99, day: 12 },
  { key: "gym", category: "salute", amount: 39, day: 3 },
]);

export const MAX_CUSTOM_FIXED = 4;
export const DEFAULT_PAYDAY = 27;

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

/** A euro amount expressed as a believable amount (in minor units) of `currency`. */
export const suggestedAmountMinor = (euro, currency = DEFAULT_CURRENCY) => {
  const rate = EURO_RATES[currency] ?? 1;
  const major = rate === 1 ? euro : niceRound(euro * rate);
  return toMinor(major, currency);
};

/** Slider range for the monthly income, in minor units of `currency`. */
export const incomeRange = (currency = DEFAULT_CURRENCY) => {
  const rate = EURO_RATES[currency] ?? 1;
  const rawStep = 50 * rate;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 5, 10].map((unit) => unit * magnitude).find((value) => value >= rawStep) ?? 10 * magnitude;
  return {
    min: 0,
    max: toMinor(niceRound(8000 * rate), currency),
    step: toMinor(step, currency),
    initial: toMinor(niceRound(2000 * rate), currency),
  };
};

/** The pay cycle containing `today` when months start on `startDay`. */
export const cycleInfo = (today, startDay) => {
  const day = startOfDay(today);
  const { startDate, endDate } = cycleRange(cycleMonthFor(day, startDay), startDay);
  const totalDays = differenceInCalendarDays(endDate, startDate) + 1;
  const elapsedDays = differenceInCalendarDays(day, startDate);
  return { startDate, endDate, totalDays, elapsedDays, daysLeft: totalDays - elapsedDays };
};

const dayIn = (year, month, day) => new Date(year, month, Math.min(day, getDaysInMonth(new Date(year, month, 1))));

/** Date of a monthly cost paid on `day` within the cycle. */
export const occurrenceInCycle = (day, cycle) => {
  const start = cycle.startDate;
  const first = dayIn(start.getFullYear(), start.getMonth(), day);
  return first < start ? dayIn(start.getFullYear(), start.getMonth() + 1, day) : first;
};

/** Figures shown while the person sets things up, all in minor units. */
export const summarize = ({ incomeMinor = 0, fixed = [], transaction = null, payday = DEFAULT_PAYDAY }, today = new Date()) => {
  const cycle = cycleInfo(today, payday);
  const fixedMinor = fixed.reduce((sum, item) => sum + item.amountMinor, 0);
  const spentMinor = transaction?.amountMinor || 0;
  const freeMinor = incomeMinor - spentMinor - fixedMinor;
  return {
    cycle,
    incomeMinor,
    spentMinor,
    fixedMinor,
    leftMinor: incomeMinor - spentMinor,
    freeMinor,
    perDayMinor: freeMinor > 0 ? Math.floor(freeMinor / cycle.daysLeft) : 0,
  };
};

/**
 * Turns the choices into records: preferences, recurring rules and the first
 * movement. Rules start at index 0 on their date in the current cycle, so the
 * usual catch-up registers what is already due and the dashboard opens with
 * the same numbers the onboarding showed.
 *
 * @param {object} setup `{ currency, payday, incomeMinor, salaryLabel, fixed: [{ key, description, category, amountMinor, day }], transaction }`
 */
export const buildPlan = (setup, today = new Date()) => {
  const currency = isSupportedCurrency(setup.currency) ? setup.currency : DEFAULT_CURRENCY;
  const cycle = cycleInfo(today, setup.payday);
  const rule = (key, data) => ({
    key,
    input: recurringInputSchema.parse({ currency, frequency: "monthly", nextIndex: 0, mode: "auto", paused: false, ...data }),
  });
  const rules = [];
  if (setup.incomeMinor > 0) {
    rules.push(rule("salary", {
      type: "income",
      amountMinor: setup.incomeMinor,
      description: setup.salaryLabel,
      category: "stipendio",
      anchorDateKey: dateToDateKey(cycle.startDate),
    }));
  }
  for (const item of setup.fixed || []) {
    rules.push(rule(item.key, {
      type: "expense",
      amountMinor: item.amountMinor,
      description: item.description,
      category: item.category,
      anchorDateKey: dateToDateKey(occurrenceInCycle(item.day, cycle)),
    }));
  }
  const transaction = setup.transaction
    ? {
      id: setup.transaction.id,
      ...transactionV2InputSchema.parse({
        type: "expense",
        amountMinor: setup.transaction.amountMinor,
        currency,
        description: setup.transaction.description,
        category: setup.transaction.category,
        dateKey: dateToDateKey(startOfDay(today)),
      }),
    }
    : null;
  return { preferences: { monthStartDay: setup.payday, currency }, rules, transaction };
};

const readJson = (key, fallback) => {
  try {
    const parsed = JSON.parse(readLocalValue(key) || "null");
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

/**
 * Writes a plan into the demo storage in one batch. Returns whether the demo
 * now holds something, so the caller knows if the sample movements are needed.
 */
export const applyPlanToDemo = (plan) => {
  const preferences = readJson(DEMO_PREFERENCES_KEY, {});
  const rules = readJson(DEMO_RECURRING_KEY, []);
  const transactions = readJson(DEMO_TRANSACTIONS_KEY, []);
  if (!Array.isArray(rules) || !Array.isArray(transactions)) throw new Error("Invalid demo storage");
  const nextRules = [...rules, ...plan.rules.map(({ input }) => ({ ...input, id: crypto.randomUUID() }))];
  const nextTransactions = plan.transaction && !transactions.some((item) => item?.id === plan.transaction.id)
    ? [{ ...plan.transaction, createdAt: new Date().toISOString(), isSample: false }, ...transactions]
    : transactions;
  const ok = writeLocalBatch([
    [DEMO_PREFERENCES_KEY, JSON.stringify({ ...(preferences && typeof preferences === "object" ? preferences : {}), ...plan.preferences })],
    [DEMO_RECURRING_KEY, JSON.stringify(nextRules)],
    [DEMO_TRANSACTIONS_KEY, JSON.stringify(nextTransactions)],
  ]);
  if (!ok) throw new Error("Demo storage unavailable");
  return plan.rules.length > 0 || Boolean(plan.transaction);
};

/* ---------- draft and pending setup ---------- */

/** A draft older than this is dropped: the device may have changed hands. */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const readOnboardingDraft = (now = Date.now()) => {
  const draft = readJson(ONBOARDING_DRAFT_KEY, null);
  if (!draft || typeof draft !== "object" || draft.v !== SETUP_VERSION) return null;
  if (!Number.isFinite(draft.updatedAt) || now - draft.updatedAt > DRAFT_MAX_AGE_MS) {
    removeLocalValue(ONBOARDING_DRAFT_KEY);
    return null;
  }
  return draft;
};

export const saveOnboardingDraft = (draft, now = Date.now()) => writeLocalValue(
  ONBOARDING_DRAFT_KEY,
  JSON.stringify({ ...draft, v: SETUP_VERSION, updatedAt: now })
);

export const clearOnboardingDraft = () => removeLocalValue(ONBOARDING_DRAFT_KEY);

/** Keeps a finished setup for the account the person is about to create. */
export const savePendingSetup = (setup, now = Date.now()) => writeLocalValue(
  ONBOARDING_SETUP_KEY,
  JSON.stringify({ ...setup, v: SETUP_VERSION, savedAt: now, progress: { preferences: false, rules: [], transaction: false } })
);

/** The setup waiting for an account, or null when there is none or it expired. */
export const readPendingSetup = (now = Date.now()) => {
  const setup = readJson(ONBOARDING_SETUP_KEY, null);
  if (!setup || typeof setup !== "object" || setup.v !== SETUP_VERSION) return null;
  if (!Number.isFinite(setup.savedAt) || now - setup.savedAt > SETUP_MAX_AGE_MS) {
    removeLocalValue(ONBOARDING_SETUP_KEY);
    return null;
  }
  return setup;
};

export const hasPendingSetup = () => readPendingSetup() !== null;

export const updatePendingProgress = (setup, progress) => {
  const next = { ...setup, progress: { ...setup.progress, ...progress } };
  writeLocalValue(ONBOARDING_SETUP_KEY, JSON.stringify(next));
  return next;
};

export const clearPendingSetup = () => removeLocalValue(ONBOARDING_SETUP_KEY);

/**
 * Applies a pending setup to a verified account, one step at a time. Progress
 * is stored after every write, so a retry after a failure never duplicates a
 * rule. Only a new, empty account receives it: an existing account is never
 * changed behind the person's back.
 *
 * @returns {Promise<"applied"|"skipped"|"failed"|"none">}
 */
export const applyPendingSetup = async ({ recurringCount, countTransactions, savePreferences, addRecurring, addTransaction }, today = new Date()) => {
  let setup = readPendingSetup();
  if (!setup) return "none";
  const started = setup.progress.preferences || setup.progress.rules.length > 0 || setup.progress.transaction;
  if (!started && (recurringCount > 0 || (await countTransactions()) > 0)) {
    clearPendingSetup();
    return "skipped";
  }
  const plan = buildPlan(setup, today);
  if (!setup.progress.preferences) {
    if (!(await savePreferences(plan.preferences, { silent: true }))) return "failed";
    setup = updatePendingProgress(setup, { preferences: true });
  }
  for (const { key, input } of plan.rules) {
    if (setup.progress.rules.includes(key)) continue;
    if (!(await addRecurring(input))) return "failed";
    setup = updatePendingProgress(setup, { rules: [...setup.progress.rules, key] });
  }
  if (plan.transaction && !setup.progress.transaction) {
    const { id, ...transaction } = plan.transaction;
    if (!(await addTransaction({ ...transaction, clientRequestId: `onboarding-${id}` }, { silent: true }))) return "failed";
    setup = updatePendingProgress(setup, { transaction: true });
  }
  clearPendingSetup();
  return "applied";
};
