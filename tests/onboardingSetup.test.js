import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DRAFT_MAX_AGE_MS, SETUP_MAX_AGE_MS, applyPendingSetup, applyPlanToDemo, buildPlan, clearOnboardingDraft,
  cycleInfo, incomeRange, occurrenceInCycle, readOnboardingDraft, readPendingSetup, saveOnboardingDraft,
  savePendingSetup, suggestedAmountMinor, summarize,
} from "../src/utils/onboardingSetup.js";
import { hasStoredSetup } from "../src/utils/onboardingKeys.js";
import { dateToDateKey } from "../src/utils/dateUtils.js";

const TODAY = new Date(2026, 11, 2, 15, 30);

const setup = (overrides = {}) => ({
  currency: "EUR",
  payday: 27,
  incomeMinor: 200000,
  salaryLabel: "Stipendio",
  fixed: [
    { key: "rent", description: "Affitto", category: "casa", amountMinor: 65000, day: 5 },
    { key: "custom-1", description: "Palestra", category: "salute", amountMinor: 3900, day: 30 },
  ],
  transaction: { id: "tx-1", description: "Esselunga", amountMinor: 4230, category: "supermercato" },
  ...overrides,
});

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe("amounts in the device currency", () => {
  it("keeps euro presets exact and scales others to round figures", () => {
    expect(suggestedAmountMinor(13.99, "EUR")).toBe(1399);
    expect(suggestedAmountMinor(650, "SEK")).toBe(750000);
    expect(suggestedAmountMinor(13.99, "SEK")).toBe(16000);
    // No decimals in yen; stored amounts still use hundredths.
    expect(suggestedAmountMinor(13.99, "JPY")).toBe(230000);
    // Unknown rate: the euro figure, still editable by the person.
    expect(suggestedAmountMinor(85, "XAF")).toBe(8500);
  });

  it("offers an income slider in round steps of the currency", () => {
    expect(incomeRange("EUR")).toEqual({ min: 0, max: 800000, step: 5000, initial: 200000 });
    expect(incomeRange("SEK")).toEqual({ min: 0, max: 9200000, step: 100000, initial: 2300000 });
    expect(incomeRange("JPY").step).toBe(1000000);
  });
});

describe("pay cycle", () => {
  it("runs from payday to the day before the next one", () => {
    const cycle = cycleInfo(TODAY, 27);
    expect(dateToDateKey(cycle.startDate)).toBe("2026-11-27");
    expect(dateToDateKey(cycle.endDate)).toBe("2026-12-26");
    expect(cycle).toMatchObject({ totalDays: 30, elapsedDays: 5, daysLeft: 25 });
    expect(cycleInfo(TODAY, 1)).toMatchObject({ totalDays: 31, elapsedDays: 1, daysLeft: 30 });
  });

  it("places a monthly cost inside the cycle, clamped to short months", () => {
    const cycle = cycleInfo(TODAY, 27);
    expect(dateToDateKey(occurrenceInCycle(5, cycle))).toBe("2026-12-05");
    expect(dateToDateKey(occurrenceInCycle(28, cycle))).toBe("2026-11-28");
    expect(dateToDateKey(occurrenceInCycle(30, cycleInfo(new Date(2027, 1, 10), 1)))).toBe("2027-02-28");
  });

  it("summarizes what is left and the daily allowance", () => {
    const summary = summarize({ ...setup(), fixed: setup().fixed }, TODAY);
    expect(summary).toMatchObject({ leftMinor: 195770, fixedMinor: 68900, freeMinor: 126870, perDayMinor: 5074 });
    expect(summarize({ incomeMinor: 1000, fixed: [{ amountMinor: 5000 }], payday: 1 }, TODAY).perDayMinor).toBe(0);
  });
});

describe("plan", () => {
  it("turns the choices into preferences, rules due from this cycle and the first movement", () => {
    const plan = buildPlan(setup(), TODAY);
    expect(plan.preferences).toEqual({ monthStartDay: 27, currency: "EUR" });
    expect(plan.rules.map(({ key, input }) => [key, input.type, input.anchorDateKey, input.nextIndex, input.mode])).toEqual([
      ["salary", "income", "2026-11-27", 0, "auto"],
      ["rent", "expense", "2026-12-05", 0, "auto"],
      ["custom-1", "expense", "2026-11-30", 0, "auto"],
    ]);
    expect(plan.transaction).toEqual({
      id: "tx-1", type: "expense", amountMinor: 4230, currency: "EUR", description: "Esselunga",
      category: "supermercato", dateKey: "2026-12-02",
    });
  });

  it("leaves out the salary without an income and the movement without one", () => {
    const plan = buildPlan(setup({ incomeMinor: 0, fixed: [], transaction: null }), TODAY);
    expect(plan.rules).toEqual([]);
    expect(plan.transaction).toBeNull();
  });

  it("falls back to euro for an unknown currency", () => {
    expect(buildPlan(setup({ currency: "XYZ" }), TODAY).preferences.currency).toBe("EUR");
  });
});

describe("demo", () => {
  it("writes the plan next to what the demo already holds", () => {
    localStorage.setItem("ducat-demo-preferences", JSON.stringify({ quickAmounts: [5] }));
    localStorage.setItem("ducat-demo-transactions", JSON.stringify([{ id: "old" }]));
    expect(applyPlanToDemo(buildPlan(setup(), TODAY))).toBe(true);
    expect(JSON.parse(localStorage.getItem("ducat-demo-preferences"))).toEqual({ quickAmounts: [5], monthStartDay: 27, currency: "EUR" });
    const rules = JSON.parse(localStorage.getItem("ducat-demo-recurring"));
    expect(rules).toHaveLength(3);
    expect(rules.every((rule) => typeof rule.id === "string" && rule.nextIndex === 0)).toBe(true);
    const transactions = JSON.parse(localStorage.getItem("ducat-demo-transactions"));
    expect(transactions.map((item) => item.id)).toEqual(["tx-1", "old"]);
    expect(transactions[0]).toMatchObject({ isSample: false, dateKey: "2026-12-02" });
  });

  it("reports an empty plan so the demo can add its samples", () => {
    expect(applyPlanToDemo(buildPlan(setup({ incomeMinor: 0, fixed: [], transaction: null }), TODAY))).toBe(false);
  });

  it("refuses corrupted demo storage instead of overwriting it", () => {
    localStorage.setItem("ducat-demo-recurring", JSON.stringify({ broken: true }));
    expect(() => applyPlanToDemo(buildPlan(setup(), TODAY))).toThrow("Invalid demo storage");
  });
});

describe("draft", () => {
  it("is restored while fresh and dropped once stale", () => {
    saveOnboardingDraft({ step: 2, currency: "EUR" }, 1_000);
    expect(readOnboardingDraft(1_000 + DRAFT_MAX_AGE_MS)).toMatchObject({ step: 2, currency: "EUR" });
    expect(readOnboardingDraft(2_000 + DRAFT_MAX_AGE_MS)).toBeNull();
    expect(localStorage.getItem("ducat-onboarding-draft")).toBeNull();
  });

  it("ignores foreign data and can be cleared", () => {
    localStorage.setItem("ducat-onboarding-draft", "{not json");
    expect(readOnboardingDraft()).toBeNull();
    saveOnboardingDraft({ step: 1 });
    clearOnboardingDraft();
    expect(readOnboardingDraft()).toBeNull();
  });
});

describe("pending setup for a new account", () => {
  const account = (overrides = {}) => ({
    recurringCount: 0,
    countTransactions: vi.fn(async () => 0),
    savePreferences: vi.fn(async () => true),
    addRecurring: vi.fn(async () => true),
    addTransaction: vi.fn(async () => true),
    ...overrides,
  });

  it("expires after a month", () => {
    savePendingSetup(setup(), 1_000);
    expect(hasStoredSetup()).toBe(true);
    expect(readPendingSetup(1_000 + SETUP_MAX_AGE_MS)).not.toBeNull();
    expect(readPendingSetup(2_000 + SETUP_MAX_AGE_MS)).toBeNull();
    expect(hasStoredSetup()).toBe(false);
  });

  it("does nothing without a setup", async () => {
    expect(await applyPendingSetup(account(), TODAY)).toBe("none");
  });

  it("applies preferences, rules and the first movement, then forgets the setup", async () => {
    savePendingSetup(setup());
    const target = account();
    expect(await applyPendingSetup(target, TODAY)).toBe("applied");
    expect(target.savePreferences).toHaveBeenCalledWith({ monthStartDay: 27, currency: "EUR" }, { silent: true });
    expect(target.addRecurring.mock.calls.map(([input]) => input.description)).toEqual(["Stipendio", "Affitto", "Palestra"]);
    expect(target.addTransaction).toHaveBeenCalledWith(expect.objectContaining({
      description: "Esselunga", amountMinor: 4230, dateKey: "2026-12-02", clientRequestId: "onboarding-tx-1",
    }), { silent: true });
    expect(target.addTransaction.mock.calls[0][0]).not.toHaveProperty("id");
    expect(hasStoredSetup()).toBe(false);
  });

  it("never touches an account that already has data", async () => {
    savePendingSetup(setup());
    const withRules = account({ recurringCount: 2 });
    expect(await applyPendingSetup(withRules, TODAY)).toBe("skipped");
    expect(withRules.savePreferences).not.toHaveBeenCalled();
    expect(hasStoredSetup()).toBe(false);

    savePendingSetup(setup());
    const withMovements = account({ countTransactions: vi.fn(async () => 4) });
    expect(await applyPendingSetup(withMovements, TODAY)).toBe("skipped");
    expect(withMovements.addRecurring).not.toHaveBeenCalled();
  });

  it("resumes after a failure without repeating what was saved", async () => {
    savePendingSetup(setup());
    const addRecurring = vi.fn(async (input) => input.description !== "Palestra");
    const first = account({ addRecurring });
    expect(await applyPendingSetup(first, TODAY)).toBe("failed");
    expect(readPendingSetup().progress).toEqual({ preferences: true, rules: ["salary", "rent"], transaction: false });

    // Next start: the account now has the two rules, yet the setup continues.
    const second = account({ recurringCount: 2 });
    expect(await applyPendingSetup(second, TODAY)).toBe("applied");
    expect(second.savePreferences).not.toHaveBeenCalled();
    expect(second.addRecurring.mock.calls.map(([input]) => input.description)).toEqual(["Palestra"]);
    expect(second.addTransaction).toHaveBeenCalledOnce();
  });

  it("stops when the preferences cannot be saved", async () => {
    savePendingSetup(setup());
    const target = account({ savePreferences: vi.fn(async () => false) });
    expect(await applyPendingSetup(target, TODAY)).toBe("failed");
    expect(target.addRecurring).not.toHaveBeenCalled();
    expect(hasStoredSetup()).toBe(true);
  });

  it("stops when the first movement cannot be saved", async () => {
    savePendingSetup(setup());
    const target = account({ addTransaction: vi.fn(async () => false) });
    expect(await applyPendingSetup(target, TODAY)).toBe("failed");
    expect(readPendingSetup().progress.transaction).toBe(false);
  });
});
