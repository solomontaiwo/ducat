import { z } from "zod";
import { MAX_AMOUNT_MINOR } from "../utils/money";
import { currencyCodeSchema } from "./transaction.jsx";
import { isDateKey } from "../utils/dateUtils";
import { SUPPORTED_LANGUAGES } from "../utils/language.js";
import {
  DEFAULT_PREFERENCES,
  DEFAULT_QUICK_AMOUNTS,
  MAX_CATEGORY_RULES,
  MAX_FAVORITES,
  MAX_GOALS,
  MAX_QUICK_AMOUNT,
  normalizePreferences,
} from "../utils/planningDefaults.js";

export { DEFAULT_PREFERENCES, DEFAULT_QUICK_AMOUNTS, MAX_QUICK_AMOUNT, normalizePreferences };

export const recurringDraftSchema = z.object({
  id: z.uuid(),
  frequency: z.enum(["weekly", "monthly", "yearly"]),
  mode: z.enum(["auto", "confirm"]),
});

export const recurringInputSchema = z.object({
  type: z.enum(["income", "expense"]),
  amountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
  currency: currencyCodeSchema,
  description: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60),
  frequency: z.enum(["weekly", "monthly", "yearly"]),
  anchorDateKey: z.string().refine(isDateKey, "Invalid date key"),
  nextIndex: z.number().int().min(0).max(10000),
  mode: z.enum(["auto", "confirm"]),
  paused: z.boolean(),
});

export const recurringPatchSchema = recurringInputSchema
  .pick({
    nextIndex: true,
    paused: true,
    mode: true,
    amountMinor: true,
    description: true,
    category: true,
    frequency: true,
    anchorDateKey: true,
  })
  .partial();

/** Category -> monthly limit in cents. Zero or missing means "no budget". */
export const budgetLimitsSchema = z.record(
  z.string().min(1).max(60),
  z.number().int().positive().max(MAX_AMOUNT_MINOR)
).refine((limits) => Object.keys(limits).length <= 40, "Too many budgets");

const itemIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const amountMinorSchema = z.number().int().positive().max(MAX_AMOUNT_MINOR);

/** A saved movement: one tap fills the form with it. No amount: asked each time. */
export const favoriteSchema = z.object({
  id: itemIdSchema,
  type: z.enum(["income", "expense"]),
  description: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60),
  amountMinor: amountMinorSchema.nullable(),
});

/** When a description contains `match` (any case), the category is proposed. */
export const categoryRuleSchema = z.object({
  id: itemIdSchema,
  type: z.enum(["income", "expense"]),
  match: z.string().trim().min(2).max(60),
  category: z.string().trim().min(1).max(60),
});

/** Money put aside for a purpose; it is not an expense and moves no balance. */
export const goalSchema = z.object({
  id: itemIdSchema,
  name: z.string().trim().min(1).max(60),
  emoji: z.string().min(1).max(16).nullable(),
  targetMinor: amountMinorSchema,
  savedMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
  targetDateKey: z.string().refine(isDateKey, "Invalid date key").nullable(),
  createdAt: z.number().int().nonnegative(),
});

/** Per-user settings synced across devices. */
export const preferencesSchema = z.object({
  monthStartDay: z.number().int().min(1).max(31),
  defaultType: z.enum(["last", "expense", "income"]),
  defaultCategory: z.string().max(60).nullable(),
  quickAmounts: z.array(z.number().int().positive().max(MAX_QUICK_AMOUNT)).min(1).max(6),
  hiddenCategories: z.array(z.string().min(1).max(60)).max(40),
  categoryOrder: z.object({
    expense: z.array(z.string().min(1).max(60)).max(40),
    income: z.array(z.string().min(1).max(60)).max(40),
  }),
  lastBackupAt: z.number().int().nonnegative().nullable(),
  /** Account currency: every amount is in this unit, never converted. */
  currency: currencyCodeSchema,
  /** Dictation language override (`null` follows the interface language). */
  voiceLanguage: z.string().refine((code) => SUPPORTED_LANGUAGES.includes(code), "Unsupported language").nullable(),
  favorites: z.array(favoriteSchema).max(MAX_FAVORITES),
  categoryRules: z.array(categoryRuleSchema).max(MAX_CATEGORY_RULES),
  goals: z.array(goalSchema).max(MAX_GOALS),
});
