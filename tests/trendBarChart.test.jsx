import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TrendBarChart from "../src/components/Analytics/TrendBarChart.jsx";
import { niceTicks } from "../src/utils/chartScale.js";

const data = [
  { label: "set", income: 2000, expense: 800 },
  { label: "ott", income: 1500, expense: 1200 },
  { label: "nov", income: 0, expense: 300 },
];
const series = [
  { key: "income", name: "Entrate", color: "var(--trend-income)" },
  { key: "expense", name: "Uscite", color: "var(--trend-expense)" },
];

const renderChart = (props = {}) => render(
  <TrendBarChart
    data={data}
    series={series}
    label="Andamento mensile"
    formatTick={(value) => `${value} €`}
    formatValue={(value) => `${value},00 €`}
    {...props}
  />
);

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 600, height: 300, top: 0, left: 0, right: 600, bottom: 300, x: 0, y: 0 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("niceTicks", () => {
  it("covers the maximum with round steps from zero", () => {
    expect(niceTicks(1000)).toEqual([0, 250, 500, 750, 1000]);
    expect(niceTicks(2000)).toEqual([0, 500, 1000, 1500, 2000]);
    expect(niceTicks(1100)).toEqual([0, 500, 1000, 1500]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
  });
});

describe("TrendBarChart", () => {
  it("draws one bar per series and period, with the scale and the month labels", () => {
    const { container } = renderChart();
    expect(container.querySelectorAll(".chart-bar-income")).toHaveLength(3);
    expect(container.querySelectorAll(".chart-bar-expense")).toHaveLength(3);
    // A zero value draws nothing.
    expect(container.querySelectorAll(".chart-bar-income")[2].getAttribute("d")).toBe("");
    expect([...container.querySelectorAll(".chart-y-axis text")].map((node) => node.textContent))
      .toEqual(["0 €", "500 €", "1000 €", "1500 €", "2000 €"]);
    expect([...container.querySelectorAll(".chart-x-axis")].map((node) => node.textContent)).toEqual(["set", "ott", "nov"]);
  });

  it("lists every value for screen readers", () => {
    renderChart();
    const table = screen.getByRole("table", { hidden: true });
    expect(table).toHaveTextContent("ott1500,00 €1200,00 €");
  });

  it("shows a period's values on hover and with the arrow keys", () => {
    const { container } = renderChart();
    fireEvent.pointerEnter(container.querySelectorAll(".chart-hit")[1]);
    expect(container.querySelector(".chart-tooltip")).toHaveTextContent("ott");
    expect(container.querySelector(".chart-cursor")).not.toBeNull();

    const chart = screen.getByRole("group", { name: "Andamento mensile" });
    act(() => { chart.focus(); });
    fireEvent.keyDown(chart, { key: "ArrowRight" });
    expect(container.querySelector(".chart-tooltip")).toHaveTextContent("nov");
    fireEvent.keyDown(chart, { key: "ArrowRight" });
    expect(container.querySelector(".chart-tooltip")).toHaveTextContent("set");
    fireEvent.keyDown(chart, { key: "Escape" });
    expect(container.querySelector(".chart-tooltip")).toBeNull();
  });

  it("grows the bars only when asked", () => {
    const { container, rerender } = renderChart({ animate: true });
    expect(container.querySelector(".chart-bar-grow")).not.toBeNull();
    rerender(<TrendBarChart data={data} series={series} label="x" formatTick={String} formatValue={String} />);
    expect(container.querySelector(".chart-bar-grow")).toBeNull();
  });
});
