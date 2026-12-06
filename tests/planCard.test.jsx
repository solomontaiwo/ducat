import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, format } from "date-fns";

const mocks = vi.hoisted(() => ({ rules: [], listed: [] }));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key) => key, i18n: { language: "en" } }),
}));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({ recurring: mocks.rules }),
}));
vi.mock("../src/components/Planning/UpcomingList.jsx", () => ({
  default: ({ items }) => {
    mocks.listed = items;
    return <ul data-testid="upcoming">{items.map((item) => <li key={item.key ?? item.dateKey}>{item.rule.description}</li>)}</ul>;
  },
}));

import PlanCard from "../src/components/Dashboard/PlanCard.jsx";
import { RouterProvider } from "../src/router/RouterProvider.jsx";

const today = new Date();
const startDate = addDays(today, -5);
const endDate = addDays(today, 10);
const dayKey = (offset) => format(addDays(today, offset), "yyyy-MM-dd");

const rule = (overrides) => ({
  id: "rule",
  type: "expense",
  amountMinor: 50000,
  currency: "EUR",
  description: "Rent",
  category: "casa",
  frequency: "monthly",
  anchorDateKey: dayKey(3),
  nextIndex: 0,
  mode: "auto",
  paused: false,
  ...overrides,
});

const renderCard = (props) => render(
  <RouterProvider>
    <PlanCard startDate={startDate} endDate={endDate} {...props} />
  </RouterProvider>
);

describe("PlanCard", () => {
  afterEach(() => {
    cleanup();
    mocks.rules = [];
    mocks.listed = [];
  });

  it("says nothing is due and gives the room to the daily margin", () => {
    mocks.rules = [rule({ type: "income", description: "Salary", anchorDateKey: dayKey(20) })];
    renderCard({ balance: 800 });
    expect(screen.getByText("plan.nothingDue")).toBeInTheDocument();
    expect(screen.getByTestId("plan-margin")).toHaveTextContent("plan.perDay");
    expect(screen.queryByText("plan.addRecurring")).not.toBeInTheDocument();
  });

  it("lists the payments still due in the cycle", () => {
    mocks.rules = [rule()];
    renderCard({ balance: 800 });
    expect(screen.getByTestId("upcoming")).toHaveTextContent("Rent");
    expect(screen.queryByText("plan.nothingDue")).not.toBeInTheDocument();
    expect(screen.getByTestId("plan-margin")).toHaveTextContent("plan.perDay");
  });

  it("warns when what is due exceeds what is left", () => {
    mocks.rules = [rule()];
    renderCard({ balance: 100 });
    expect(screen.getByTestId("plan-margin")).toHaveTextContent("plan.noMargin");
  });

  it("does not blame payments due when nothing is due and the balance is spent", () => {
    renderCard({ balance: -42.5 });
    expect(screen.getByTestId("plan-margin")).toHaveTextContent("plan.overspent");
    expect(screen.getByText("plan.addRecurring")).toBeInTheDocument();
  });

  it("uses the projection when there is one", () => {
    mocks.rules = [rule()];
    renderCard({
      balance: 100,
      projection: { remainingRecurringIncome: 2000, remainingRecurringExpense: 500, scheduledIncome: 0, scheduledExpense: 0 },
    });
    expect(screen.getByTestId("plan-margin")).toHaveTextContent("plan.perDay");
  });

  it("never clips the cycle card when vertical room is tight", () => {
    const layoutCss = readFileSync(join(process.cwd(), "src/styles/layout.css"), "utf8");
    const planRule = /\.dashboard-col > \.dashboard-plan \{[^}]+\}/.exec(layoutCss)?.[0] ?? "";
    expect(planRule).toContain("flex: 1 0 auto");
    expect(planRule).not.toContain("overflow: hidden");

    const originalHeight = window.innerHeight;
    try {
      Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 180 });
      const { container } = renderCard({ balance: 800 });
      expect(container.querySelector(".plan-margin-roomy")).toBeNull();
      cleanup();

      Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 768 });
      const roomy = renderCard({ balance: 800 });
      expect(roomy.container.querySelector(".plan-margin-roomy")).not.toBeNull();
    } finally {
      Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: originalHeight });
    }
  });
});
