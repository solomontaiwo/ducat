import { describe, expect, it, vi } from "vitest";
import { buildCashFlow, formatShare, layoutCashFlow, limitCashFlow } from "../src/utils/cashFlow.js";
import { IMAGE_FORMATS, WATERMARK, drawFlowImage } from "../src/utils/flowImage.js";
import { OTHER_COLOR, categoryColor } from "../src/utils/categoryColors.js";

const tx = (type, category, amountMinor) => ({ type, category, amountMinor, amount: amountMinor / 100 });
const total = (nodes) => nodes.reduce((sum, node) => sum + node.amountMinor, 0);

const EXPENSES = ["casa", "supermercato", "viaggi", "trasporti", "alimentazione", "shopping", "intrattenimento", "abbonamenti", "salute", "tasse", "tecnologia", "regali", "altro"];
const INCOMES = ["stipendio", "freelance", "bonus", "vendite", "rimborso", "investimenti", "regalo", "altro"];
const crowded = (income) => buildCashFlow([
  ...INCOMES.map((category, index) => tx("income", category, index ? 100 : income)),
  ...EXPENSES.map((category, index) => tx("expense", category, 90000 - index * 6000)),
]);

describe("buildCashFlow", () => {
  it("balances both sides with what is left", () => {
    const flow = buildCashFlow([tx("income", "stipendio", 200000), tx("expense", "casa", 50000), tx("expense", "casa", 25000), tx("expense", "salute", 5000)]);
    expect(flow.destinations.map((node) => [node.key, node.amountMinor])).toEqual([["left", 120000], ["expense:casa", 75000], ["expense:salute", 5000]]);
    expect(total(flow.sources)).toBe(flow.totalMinor);
    expect(total(flow.destinations)).toBe(flow.totalMinor);
  });

  it("adds what was spent beyond the income as a source", () => {
    const flow = buildCashFlow([tx("income", "stipendio", 10000), tx("expense", "casa", 15000)]);
    expect(flow.sources.map((node) => [node.key, node.amountMinor])).toEqual([["income:stipendio", 10000], ["over", 5000]]);
    expect(flow.destinations.map((node) => node.key)).toEqual(["expense:casa"]);
    expect(flow.balanceMinor).toBe(-5000);
  });

  it("works with one side only, a break-even period and no movements", () => {
    expect(buildCashFlow([tx("expense", "casa", 100)]).sources.map((node) => node.key)).toEqual(["over"]);
    expect(buildCashFlow([tx("income", "bonus", 100)]).destinations.map((node) => node.key)).toEqual(["left"]);
    const even = buildCashFlow([tx("income", "bonus", 100), tx("expense", "casa", 100)]);
    expect([...even.sources, ...even.destinations].map((node) => node.key)).toEqual(["income:bonus", "expense:casa"]);
    expect(buildCashFlow([])).toBeNull();
    expect(buildCashFlow(undefined)).toBeNull();
  });

  it("groups the smallest categories without losing any amount", () => {
    const flow = buildCashFlow(Array.from({ length: 15 }, (_, index) => tx("expense", `c${index}`, 1000 - index)));
    expect(flow.destinations).toHaveLength(13);
    expect(flow.destinations.at(-1).kind).toBe("remaining");
    expect(total(flow.destinations)).toBe(flow.expenseMinor);
    // A smaller picture groups further, including what was grouped already.
    const smaller = limitCashFlow(flow, 5);
    expect(smaller.destinations.map((node) => node.kind)).toEqual(["category", "category", "category", "category", "remaining"]);
    expect(total(smaller.destinations)).toBe(flow.expenseMinor);
    expect(smaller.sources).toEqual(flow.sources);
  });

  it("gives every expense category its own flow", () => {
    const flow = crowded(900000);
    expect(flow.destinations.map((node) => node.category)).toEqual([undefined, ...EXPENSES]);
    const smaller = limitCashFlow(flow, 11);
    expect(smaller.destinations[0].kind).toBe("left");
    expect(smaller.destinations).toHaveLength(12);
  });

  it("files a movement without a category under other", () => {
    expect(buildCashFlow([tx("expense", undefined, 100)]).destinations[0].key).toBe("expense:altro");
  });
});

describe("category colours", () => {
  it("gives every expense category its own colour", () => {
    expect(new Set(EXPENSES.map((category) => categoryColor(category))).size).toBe(EXPENSES.length);
    expect(categoryColor("mai-vista")).toBe(OTHER_COLOR);
  });
});

describe("formatShare", () => {
  it("never rounds a real share down to zero", () => {
    expect([formatShare(1, 1000), formatShare(0, 1000), formatShare(230, 1000), formatShare(1, 0)]).toEqual(["<1%", "0%", "23%", "0%"]);
  });
});

describe("layoutCashFlow", () => {
  it.each(Object.keys(IMAGE_FORMATS))("keeps every label of a crowded %s image apart and inside", (format) => {
    const { layout, barWidth, maxCategories } = IMAGE_FORMATS[format];
    for (const income of [200, 60000, 900000]) {
      const placed = layoutCashFlow(limitCashFlow(crowded(income), maxCategories), { ...layout, barWidth });
      for (const side of [placed.sources, placed.destinations]) {
        side.forEach((node, index) => {
          expect(node.slotTop).toBeGreaterThanOrEqual(layout.top - 0.1);
          expect(node.slotTop + node.slotHeight).toBeLessThanOrEqual(layout.top + layout.height + 0.1);
          if (index) expect(node.slotTop).toBeGreaterThanOrEqual(side[index - 1].slotTop + side[index - 1].slotHeight - 0.1);
        });
      }
    }
  });
});

describe("drawFlowImage", () => {
  const paint = (options) => {
    const texts = [];
    const gradient = { addColorStop: () => {} };
    const ctx = new Proxy({
      fillText: (value) => texts.push(value),
      measureText: (value) => ({ width: value.length * 7 }),
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
    }, { get: (target, key) => target[key] ?? (() => {}), set: () => true });
    vi.stubGlobal("Path2D", class {});
    const canvas = { getContext: () => ctx };
    drawFlowImage(canvas, {
      flow: buildCashFlow([tx("income", "stipendio", 200000), tx("expense", "casa", 50000)]),
      title: "Dicembre 2026", subtitle: "Dove vanno i miei soldi", leftLabel: "rimasto", hubLabel: "Entrate",
      labelOf: (node) => node.category || node.kind, formatAmount: (minor) => `€${minor / 100}`, ...options,
    });
    vi.unstubAllGlobals();
    return { canvas, texts };
  };

  it.each(Object.keys(IMAGE_FORMATS))("signs the %s image and hides the amounts unless asked", (format) => {
    const hidden = paint({ format });
    expect(hidden.texts).toContain(WATERMARK);
    expect(hidden.texts).toContain("75%");
    expect(hidden.texts.join(" ")).not.toContain("€");
    expect(paint({ format, showAmounts: true }).texts.join(" ")).toContain("€500");
    expect(hidden.canvas.width).toBe(IMAGE_FORMATS[format].width * IMAGE_FORMATS[format].scale);
  });

  it("leaves the headline share out of an overspent period", () => {
    const { texts } = paint({ flow: buildCashFlow([tx("income", "bonus", 100), tx("expense", "casa", 300)]) });
    expect(texts).not.toContain("rimasto");
  });
});
