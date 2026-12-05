import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  let release;
  const chunk = new Promise((resolve) => { release = resolve; });
  return {
    chunk,
    release,
    auth: { currentUser: { uid: "u1", emailVerified: true }, loading: false, authStalled: false },
    transactions: { isLocal: false, loading: false },
    homeLoaded: false,
  };
});

vi.mock("react-i18next", () => {
  const value = { t: (key) => key, i18n: { language: "it" } };
  return { useTranslation: () => value };
});
vi.mock("../src/context/AuthProvider", () => ({ useAuth: () => mocks.auth }));
vi.mock("../src/context/UnifiedTransactionProvider", () => ({ useUnifiedTransactions: () => mocks.transactions , useTransactionActions: () => mocks.transactions}));
vi.mock("../src/components/Layout/AppLayout", () => ({ default: ({ children }) => <main>{children}</main> }));
// The page's code arrives later, like a lazy chunk on a cold start.
vi.mock("../src/components/Dashboard/Dashboard", async () => {
  await mocks.chunk;
  return { default: () => <p>Dashboard page</p> };
});

vi.mock("../src/components/Home/Home", () => {
  mocks.homeLoaded = true;
  return { default: () => <p>Home page</p> };
});

import AppRouter from "../src/router/AppRouter.jsx";
import { routeLoaders } from "../src/router/routeLoaders.js";
import { RouterProvider } from "../src/router/RouterProvider.jsx";

const announcements = vi.fn();
const mount = () => render(<RouterProvider><AppRouter /></RouterProvider>);
const frame = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve())); });

beforeEach(() => {
  window.history.replaceState({}, "", "/dashboard");
  delete window.__ducatReady;
  announcements.mockClear();
  window.addEventListener("ducat:ready", announcements);
  // Keep the idle preloading of other pages out of the way.
  Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
  mocks.auth = { currentUser: { uid: "u1", emailVerified: true }, loading: false, authStalled: false };
  mocks.transactions = { isLocal: false, loading: false };
});
afterEach(() => {
  cleanup();
  window.removeEventListener("ducat:ready", announcements);
  delete window.__ducatReady;
  delete navigator.connection;
});

describe("splash screen release", () => {
  it("waits for the first page to be on display, not just for the data", async () => {
    mount();
    // Data is loaded, but the page's code is still on its way: only a spinner shows.
    expect(await screen.findByRole("status")).toBeInTheDocument();
    await frame();
    expect(announcements).not.toHaveBeenCalled();
    expect(window.__ducatReady).toBeUndefined();

    await act(async () => { mocks.release(); });
    expect(await screen.findByText("Dashboard page")).toBeInTheDocument();
    await frame();
    expect(announcements).toHaveBeenCalledTimes(1);
    expect(window.__ducatReady).toBe(true);
  });

  it("does not announce while the account data is still loading", async () => {
    mocks.transactions = { isLocal: false, loading: true };
    mount();
    await frame();
    expect(screen.queryByText("Dashboard page")).toBeNull();
    expect(announcements).not.toHaveBeenCalled();
  });

  it("announces only once, however many pages are shown afterwards", async () => {
    mount();
    expect(await screen.findByText("Dashboard page")).toBeInTheDocument();
    await frame();
    expect(announcements).toHaveBeenCalledTimes(1);
    cleanup();
    mount();
    await screen.findByText("Dashboard page");
    await frame();
    expect(announcements).toHaveBeenCalledTimes(1);
  });

  it("lets the splash leave on the screen shown when the auth client cannot be reached", async () => {
    mocks.auth = { currentUser: null, loading: false, authStalled: true };
    mount();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await frame();
    expect(announcements).toHaveBeenCalledTimes(1);
  });

  it("shows a page whose code was prefetched at once, without the spinner", async () => {
    mocks.release();
    await routeLoaders.dashboard();
    mount();
    // No Suspense fallback: React would otherwise hold it on screen for up to 300 ms.
    expect(screen.getByText("Dashboard page")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    await frame();
    expect(announcements).toHaveBeenCalledTimes(1);
  });

  it("sends a local user from / straight to the dashboard, without loading the landing page", async () => {
    mocks.release();
    mocks.auth = { currentUser: null, loading: false, authStalled: false };
    mocks.transactions = { isLocal: true, loading: false };
    window.history.replaceState({}, "", "/");
    mount();
    expect(await screen.findByText("Dashboard page")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/dashboard");
    expect(mocks.homeLoaded).toBe(false);
  });
});
