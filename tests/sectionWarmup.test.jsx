import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: { currentUser: { uid: "u1", emailVerified: true }, loading: false, authStalled: false },
  transactions: { ownerId: "u1", isLocal: false, loading: false },
}));

vi.mock("react-i18next", () => {
  const value = { t: (key) => key, i18n: { language: "it" } };
  return { useTranslation: () => value };
});
vi.mock("../src/context/AuthProvider", () => ({ useAuth: () => mocks.auth }));
vi.mock("../src/context/UnifiedTransactionProvider", () => ({ useUnifiedTransactions: () => mocks.transactions , useTransactionActions: () => mocks.transactions}));
vi.mock("../src/components/Layout/AppLayout", () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock("../src/components/Dashboard/Dashboard", () => ({ default: () => <h1>Dashboard view</h1> }));
vi.mock("../src/components/Transaction/TransactionList", () => ({ default: () => <h1>Transactions view</h1> }));
vi.mock("../src/components/Analytics/TransactionAnalytics", () => ({ default: () => <h1>Analytics view</h1> }));
vi.mock("../src/components/Planning/RecurringPage", () => ({ default: () => <h1>Recurring view</h1> }));
vi.mock("../src/components/Planning/BudgetsPage", () => ({ default: () => <h1>Budgets view</h1> }));
vi.mock("../src/components/Profile/Profile", () => ({ default: () => <h1>Profile view</h1> }));

import AppRouter from "../src/router/AppRouter.jsx";
import { Link, RouterProvider } from "../src/router/RouterProvider.jsx";

const mount = () => render(
  <RouterProvider>
    <nav>
      <Link to="/dashboard">Dashboard</Link>
      <Link to="/recurring">Recurring</Link>
      <Link to="/budgets">Budgets</Link>
      <Link to="/profile">Profile</Link>
    </nav>
    <AppRouter />
  </RouterProvider>
);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("MODE", "desktop");
  window.history.replaceState({}, "", "/dashboard");
  delete window.__ducatReady;
  delete navigator.connection;
  mocks.auth = { currentUser: { uid: "u1", emailVerified: true }, loading: false, authStalled: false };
  mocks.transactions = { ownerId: "u1", isLocal: false, loading: false };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete window.__ducatReady;
  delete navigator.connection;
});

describe("app section warming and keep-alive", () => {
  it("warms Recurring and Monthly Budgets in wave 1, then Insights and Profile in wave 2, and switches immediately", async () => {
    mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(document.querySelector('[data-tab-page="/dashboard"]')).not.toBeNull();

    // Wave 1 mounts lightweight sections promptly so Monthly Budgets & Recurring are ready on first boot.
    await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    expect(document.querySelector('[data-tab-page="/transactions"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/recurring"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/budgets"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/recurring"]')).toHaveAttribute("hidden");
    expect(document.querySelector('[data-tab-page="/budgets"]')).toHaveAttribute("hidden");

    // Wave 2 mounts Analytics and Profile shortly after.
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    expect(document.querySelector('[data-tab-page="/analytics"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/profile"]')).not.toBeNull();

    // Switching to Budgets or Recurring simply reveals the already-mounted workspace (no loader).
    fireEvent.click(screen.getByRole("link", { name: "Budgets" }));
    expect(document.querySelector('[data-tab-page="/budgets"]')).not.toHaveAttribute("hidden");
    expect(document.querySelector('[data-tab-page="/dashboard"]')).toHaveAttribute("hidden");
    expect(screen.queryByRole("status")).toBeNull();

    fireEvent.click(screen.getByRole("link", { name: "Recurring" }));
    expect(document.querySelector('[data-tab-page="/recurring"]')).not.toHaveAttribute("hidden");
    expect(document.querySelector('[data-tab-page="/budgets"]')).toHaveAttribute("hidden");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("warms every section, Profile included, without an account", async () => {
    mocks.auth = { currentUser: null, loading: false, authStalled: false };
    mocks.transactions = { ownerId: "local", isLocal: true, loading: false };
    mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });

    expect(document.querySelector('[data-tab-page="/dashboard"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/transactions"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/recurring"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/budgets"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/analytics"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/profile"]')).not.toBeNull();
  });

  it("respects saveData / slow connections and avoids eager background mounting", async () => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });

    expect(document.querySelector('[data-tab-page="/dashboard"]')).not.toBeNull();
    expect(document.querySelector('[data-tab-page="/budgets"]')).toBeNull();
    expect(document.querySelector('[data-tab-page="/recurring"]')).toBeNull();
  });
});
