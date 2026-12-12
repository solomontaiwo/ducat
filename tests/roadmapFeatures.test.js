import { describe, expect, it } from "vitest";
import { buildInsights } from "../src/utils/insights.js";
import { findLikelyDuplicate } from "../src/utils/duplicates.js";
import { addFavorite, favoriteToDraft, lastMovement, removeFavorite, sameFavorite } from "../src/utils/favorites.js";
import { contributeToGoal, createGoal, deleteGoal, goalProgress } from "../src/utils/goals.js";
import { buildSubscriptions } from "../src/utils/subscriptions.js";
import { buildBalanceLine } from "../src/utils/balanceLine.js";
import { suggestCategory } from "../src/utils/categorySuggest.js";
import { computeDailyAllowance } from "../src/utils/projection.js";
import { MAX_FAVORITES, normalizePreferences } from "../src/utils/planningDefaults.js";
import { buildWidgetSnapshot } from "../src/platform/widget.js";

const expense = (date, category, amountMinor, description = "") => ({ id: `${date}-${category}-${amountMinor}`, type: "expense", date, category, amountMinor, description });

describe("buildInsights", () => {
  const current = { startDate: new Date(2026, 9, 1), endDate: new Date(2026, 9, 15, 23, 59) };
  const comparison = { startDate: new Date(2026, 8, 1), endDate: new Date(2026, 8, 15, 23, 59) };
  const now = new Date(2026, 9, 15, 12);

  it("warns about the budget closest to its limit in the current month", () => {
    const insights = buildInsights({
      transactions: [expense("2026-10-03", "cibo", 9000)],
      current, comparison: null, budgets: { cibo: 10000, casa: 50000 }, isCurrentMonth: true, now,
    });
    expect(insights[0]).toMatchObject({ key: "insights.budgetNear", category: "cibo", values: { percent: 90 } });
  });

  it("names the categories that grew and shrank against the same days before", () => {
    const insights = buildInsights({
      transactions: [
        expense("2026-09-05", "svago", 4000), expense("2026-10-05", "svago", 10000),
        expense("2026-09-06", "trasporti", 8000), expense("2026-10-06", "trasporti", 1000),
        expense("2026-10-07", "casa", 500),
      ],
      current, comparison, now,
    });
    expect(insights).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "insights.categoryUp", category: "svago", amountMinor: 6000 }),
      expect.objectContaining({ key: "insights.categoryDown", category: "trasporti", amountMinor: 7000 }),
    ]));
  });

  it("spots a category rising for three complete months", () => {
    const insights = buildInsights({
      transactions: [expense("2026-07-10", "cibo", 10000), expense("2026-08-10", "cibo", 15000), expense("2026-09-10", "cibo", 20000)],
      current, comparison: null, now,
    });
    expect(insights).toEqual([expect.objectContaining({ key: "insights.rising", category: "cibo", amountMinor: 10000 })]);
  });

  it("stays quiet without movements", () => {
    expect(buildInsights({ transactions: [], current, comparison, now })).toEqual([]);
  });
});

describe("findLikelyDuplicate", () => {
  const history = [{ ...expense("2026-10-05", "cibo", 1250, "Esselunga"), dateKey: "2026-10-05" }];

  it("matches the same amount, day and description, ignoring case", () => {
    expect(findLikelyDuplicate({ type: "expense", amountMinor: 1250, dateKey: "2026-10-05", description: "esselunga" }, history)).toBe(history[0]);
  });

  it("ignores another day, amount or type", () => {
    expect(findLikelyDuplicate({ type: "expense", amountMinor: 1250, dateKey: "2026-10-06", description: "Esselunga" }, history)).toBeNull();
    expect(findLikelyDuplicate({ type: "expense", amountMinor: 1300, dateKey: "2026-10-05", description: "Esselunga" }, history)).toBeNull();
    expect(findLikelyDuplicate({ type: "income", amountMinor: 1250, dateKey: "2026-10-05", description: "Esselunga" }, history)).toBeNull();
  });

  it("falls back to the category when no description is typed", () => {
    expect(findLikelyDuplicate({ type: "expense", amountMinor: 1250, dateKey: "2026-10-05", description: "", category: "cibo" }, [
      { ...history[0], description: "" },
    ])).not.toBeNull();
  });
});

describe("favorites", () => {
  it("adds at the top, moves a repeat up and keeps the limit", () => {
    let list = [];
    for (let index = 0; index < MAX_FAVORITES + 2; index += 1) {
      list = addFavorite(list, { type: "expense", description: `Item ${index}`, category: "cibo", amountMinor: 100 });
    }
    expect(list).toHaveLength(MAX_FAVORITES);
    expect(list[0].description).toBe(`Item ${MAX_FAVORITES + 1}`);
    const repeated = addFavorite(list, { type: "expense", description: "item 5", category: "cibo", amountMinor: 100 });
    expect(repeated).toHaveLength(MAX_FAVORITES);
    expect(repeated[0].description).toBe("item 5");
    expect(removeFavorite(repeated, repeated[0].id)).toHaveLength(MAX_FAVORITES - 1);
  });

  it("opens a filled draft and compares favorites by content", () => {
    const [favorite] = addFavorite([], { type: "income", description: "Stipendio", category: "stipendio", amountMinor: 150000 });
    expect(favoriteToDraft(favorite)).toEqual({ type: "income", description: "Stipendio", category: "stipendio", amount: "1500" });
    expect(sameFavorite(favorite, { ...favorite, description: "STIPENDIO", id: "other" })).toBe(true);
  });

  it("finds the latest real movement", () => {
    const latest = lastMovement([
      { id: "a", date: "2026-10-01", createdAt: "2026-10-01T10:00:00Z" },
      { id: "b", date: "2026-10-02", createdAt: "2026-10-02T10:00:00Z" },
      { id: "s", date: "2026-10-09", isSample: true },
    ]);
    expect(latest.id).toBe("b");
  });
});

describe("goals", () => {
  it("tracks progress and the monthly amount to reach the target in time", () => {
    const [goal] = createGoal([], { name: " Vacanza ", targetMinor: 120000, savedMinor: 20000, targetDateKey: "2027-04-01" });
    expect(goal.name).toBe("Vacanza");
    const progress = goalProgress(goal, "2026-12-12");
    expect(progress).toMatchObject({ remainingMinor: 100000, monthsLeft: 4, monthlyMinor: 25000, reached: false, overdue: false });
    expect(progress.ratio).toBeCloseTo(1 / 6);
  });

  it("never goes below zero and deletes", () => {
    const list = createGoal([], { name: "Auto", targetMinor: 1000 });
    const withdrawn = contributeToGoal(list, list[0].id, -500);
    expect(withdrawn[0].savedMinor).toBe(0);
    const reached = contributeToGoal(list, list[0].id, 1500);
    expect(goalProgress(reached[0]).reached).toBe(true);
    expect(deleteGoal(list, list[0].id)).toEqual([]);
  });
});

describe("buildSubscriptions", () => {
  it("totals active expenses per month and year, leaving paused ones out", () => {
    const rules = [
      { id: "n", type: "expense", category: "abbonamenti", amountMinor: 1299, frequency: "monthly", anchorDateKey: "2026-01-05" },
      { id: "y", type: "expense", category: "abbonamenti", amountMinor: 12000, frequency: "yearly", anchorDateKey: "2026-03-01" },
      { id: "p", type: "expense", category: "abbonamenti", amountMinor: 999, frequency: "monthly", anchorDateKey: "2026-01-05", paused: true },
      { id: "i", type: "income", category: "stipendio", amountMinor: 200000, frequency: "monthly", anchorDateKey: "2026-01-27" },
    ];
    const result = buildSubscriptions(rules);
    expect(result.items.map((item) => item.rule.id)).toEqual(["n", "y", "p"]);
    expect(result.yearlyMinor).toBe(1299 * 12 + 12000);
    expect(result.monthlyMinor).toBe(1299 + 1000);
  });
});

describe("buildBalanceLine", () => {
  const start = new Date(2026, 9, 1);
  const end = new Date(2026, 9, 31);

  it("needs at least two days with movements", () => {
    expect(buildBalanceLine({ incomeTrend: [{ x: new Date(2026, 9, 2), y: 100 }] }, start, end)).toBe("");
  });

  it("places points on a real time scale and stops at the given day", () => {
    const points = buildBalanceLine({
      incomeTrend: [{ x: new Date(2026, 9, 1), y: 100 }],
      expenseTrend: [{ x: new Date(2026, 9, 21), y: 50 }],
    }, start, end, new Date(2026, 9, 25)).split(" ");
    // Day 0 opens the line, then one point at the end of each day up to the 25th.
    expect(points).toHaveLength(26);
  });
});

describe("category rules", () => {
  it("wins over the history when the description contains the rule text", () => {
    const suggestion = suggestCategory("Pagamento Netflix ottobre", {
      type: "expense",
      categories: ["abbonamenti", "svago", "altro"],
      history: [{ type: "expense", description: "Pagamento Netflix ottobre", category: "svago" }],
      rules: [{ id: "r", type: "expense", match: "netflix", category: "abbonamenti" }],
    });
    expect(suggestion).toMatchObject({ category: "abbonamenti", source: "rule" });
  });

  it("are kept by the preferences only when valid", () => {
    const preferences = normalizePreferences({
      categoryRules: [{ id: "ok", type: "expense", match: "bar", category: "cibo" }, { id: "bad", match: "" }],
    });
    expect(preferences.categoryRules.map((rule) => rule.id)).toEqual(["ok"]);
    expect(preferences.favorites).toEqual([]);
    expect(preferences.goals).toEqual([]);
  });
});

describe("computeDailyAllowance", () => {
  it("splits what is left after the expenses still due over the remaining days", () => {
    const allowance = computeDailyAllowance({
      balance: 1000,
      due: [{ rule: { type: "expense", amountMinor: 40000 } }],
      startDate: new Date(2026, 9, 1),
      endDate: new Date(2026, 9, 31),
      today: new Date(2026, 9, 22),
    });
    expect(allowance).toMatchObject({ daysLeft: 10, spendable: 600, perDay: 60, upcomingExpense: 400 });
  });
});

describe("buildWidgetSnapshot", () => {
  const t = (key, options) => (options?.count !== undefined ? `${key}:${options.count}` : key);
  const format = (value) => `€${value.toFixed(2)}`;
  const base = { balance: 300, spent: 120, endDate: new Date(2026, 9, 31), today: new Date(2026, 9, 29, 15), monthLabel: "October", format, t };

  it("splits what can be spent over each remaining day, today included", () => {
    const snapshot = buildWidgetSnapshot({ ...base, spendable: 90 });
    expect(snapshot).toMatchObject({ v: 1, endDate: "2026-10-31", hidden: false, balance: "€300.00", spent: "€120.00", negative: false });
    expect(snapshot.days).toEqual([
      { date: "2026-10-29", perDay: "€30.00", caption: "widget.daysLeft:3" },
      { date: "2026-10-30", perDay: "€45.00", caption: "widget.daysLeft:2" },
      { date: "2026-10-31", perDay: "€90.00", caption: "widget.daysLeft:1" },
    ]);
  });

  it("has no daily figure once nothing is left to spend", () => {
    const snapshot = buildWidgetSnapshot({ ...base, balance: -20, spendable: -20 });
    expect(snapshot.negative).toBe(true);
    expect(snapshot.days.every((day) => day.perDay === null)).toBe(true);
  });

  it("carries no amounts when they are hidden in the app", () => {
    const snapshot = buildWidgetSnapshot({ ...base, spendable: 90, hidden: true });
    expect(snapshot.hidden).toBe(true);
    expect(JSON.stringify(snapshot)).not.toMatch(/€/);
    expect(snapshot).not.toHaveProperty("days");
    expect(snapshot.labels.hidden).toBe("widget.hidden");
  });
});
