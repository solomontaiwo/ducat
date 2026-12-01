import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => {
  const value = { t: (key) => key, i18n: { language: "it" } };
  return { useTranslation: () => value };
});

describe("SyncStatusBar", () => {
  let sync;
  let SyncStatusBar;
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    sync = await import("../src/utils/syncActivity.js");
    ({ default: SyncStatusBar } = await import("../src/components/Layout/SyncStatusBar.jsx"));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const advance = (ms) => act(() => { vi.advanceTimersByTime(ms); });

  it("shows nothing for a refresh that ends quickly (no flash)", () => {
    render(<SyncStatusBar />);
    let token;
    act(() => { token = sync.beginSync(); });
    advance(200);
    act(() => sync.endSync(token));
    advance(3000);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the bar, keeps it for a minimum time, confirms and then leaves", () => {
    render(<SyncStatusBar />);
    let token;
    act(() => { token = sync.beginSync(); });
    advance(310);
    expect(screen.getByRole("status").textContent).toContain("syncStatus.syncing");
    advance(100);
    act(() => sync.endSync(token));
    advance(300); // minimum visible time not over yet
    expect(screen.getByRole("status").textContent).toContain("syncStatus.syncing");
    advance(500);
    expect(screen.getByRole("status").textContent).toContain("syncStatus.done");
    advance(1400);
    expect(screen.getByRole("status").className).toContain("is-leaving");
    advance(300);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reports a failed refresh", () => {
    render(<SyncStatusBar />);
    let token;
    act(() => { token = sync.beginSync(); });
    advance(1200);
    act(() => sync.failSync(token));
    advance(10);
    expect(screen.getByRole("status").textContent).toContain("syncStatus.failed");
  });

  it("stays on while one of several refreshes is still running", () => {
    render(<SyncStatusBar />);
    let first;
    let second;
    act(() => { first = sync.beginSync(); second = sync.beginSync(); });
    advance(1200);
    act(() => sync.endSync(first));
    advance(2000);
    expect(screen.getByRole("status").textContent).toContain("syncStatus.syncing");
    act(() => sync.endSync(second));
    advance(10);
    expect(screen.getByRole("status").textContent).toContain("syncStatus.done");
  });
});
