import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ budgets: {} }));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key, opts) => opts?.defaultValue ?? key, i18n: { language: "en" } }),
}));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({ budgets: mocks.budgets }),
}));

import SpendingCard from "../src/components/Dashboard/SpendingCard.jsx";
import { RouterProvider } from "../src/router/RouterProvider.jsx";

const breakdown = {
  casa: 405,
  ristoranti: 120,
  abbonamenti: 50,
  spesa: 16,
  svago: 12,
};

const renderSpending = (props) => render(
  <RouterProvider>
    <SpendingCard
      breakdown={breakdown}
      totalExpense={603}
      loading={false}
      isCurrentMonth
      startDate={new Date(2026, 11, 1)}
      endDate={new Date(2026, 11, 31)}
      monthParam="2026-12"
      {...props}
    />
  </RouterProvider>
);

describe("iPhone Duo viewport-fit layouts", () => {
  afterEach(() => {
    cleanup();
    mocks.budgets = {};
  });

  it("caps SpendingCard total rows (including Other categories) when capTotal is enabled", () => {
    mocks.budgets = { ristoranti: 20000 };
    const { container } = renderSpending({ maxVisible: 3, capTotal: true });
    expect(container.querySelectorAll("li")).toHaveLength(3);
    expect(screen.getByText("casa")).toBeInTheDocument();
    expect(screen.getByText("ristoranti")).toBeInTheDocument();
    expect(screen.getByText("dashboard.remainingCategories")).toBeInTheDocument();
    expect(screen.queryByText("abbonamenti")).not.toBeInTheDocument();
  });

  it("preserves full row count without capTotal and avoids Other categories when all fit", () => {
    mocks.budgets = { ristoranti: 20000 };
    const { container } = renderSpending({ maxVisible: 3, capTotal: false });
    expect(container.querySelectorAll("li")).toHaveLength(4);
    cleanup();

    const small = renderSpending({
      breakdown: { casa: 405, ristoranti: 120, abbonamenti: 50 },
      totalExpense: 575,
      maxVisible: 3,
      capTotal: true,
    });
    expect(small.container.querySelectorAll("li")).toHaveLength(3);
    expect(screen.queryByText("dashboard.remainingCategories")).not.toBeInTheDocument();
  });

  it("defines viewport-fit workspace rules for Duo inner and outer screens", () => {
    const layoutCss = readFileSync(join(process.cwd(), "src/styles/layout.css"), "utf8");
    expect(layoutCss).toContain(".dashboard-fit .spending-card");
    expect(layoutCss).toContain(".analytics-fit .analytics-content");
    expect(layoutCss).toContain(".analytics-fit .analytics-category-scroll");
    expect(layoutCss).toContain(".plan-top-bar");
    expect(layoutCss).toContain("grid-row: 1;");
    expect(layoutCss).toContain("select.chip");
    expect(layoutCss).toContain(".recurring-fit .recurring-columns");
    expect(layoutCss).toContain(".budgets-fit .budget-categories");
    expect(layoutCss).toContain(".transactions-fit .transactions-sidebar");
    expect(layoutCss).toContain("@media (max-width: 599.98px) and (max-height: 740px)");
  });
});
