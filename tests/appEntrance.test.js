import { afterEach, describe, expect, it, vi } from "vitest";
import {
  READY_TIMEOUT_MS,
  armAppEntrance,
  disarmAppEntrance,
  isAppEntranceRunning,
  resetAppEntranceForTests,
  runAppEntrance,
  signalPageReady,
} from "../src/utils/appEntrance.js";

/** Minimal View Transitions: runs the update and exposes its promise. */
const installViewTransitions = () => {
  const calls = [];
  document.startViewTransition = vi.fn((callback) => {
    const updateCallbackDone = Promise.resolve().then(callback);
    calls.push(updateCallbackDone);
    return { updateCallbackDone, finished: updateCallbackDone };
  });
  return calls;
};

afterEach(() => {
  delete document.startViewTransition;
  resetAppEntranceForTests();
  vi.useRealTimers();
});

describe("app entrance", () => {
  it("applies the update right away when not armed", () => {
    installViewTransitions();
    const update = vi.fn();
    expect(runAppEntrance(update)).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.startViewTransition).not.toHaveBeenCalled();
  });

  it("applies the update right away without View Transitions", () => {
    armAppEntrance();
    const update = vi.fn();
    expect(runAppEntrance(update)).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("cross-fades once the first page is ready, and only once", async () => {
    const calls = installViewTransitions();
    armAppEntrance();
    const update = vi.fn();
    expect(runAppEntrance(update)).toBe(true);
    expect(isAppEntranceRunning()).toBe(true);
    await Promise.resolve();
    expect(update).toHaveBeenCalledTimes(1);

    signalPageReady();
    await calls[0];
    await Promise.resolve();
    expect(isAppEntranceRunning()).toBe(false);

    // Consumed: a later session change (token refresh, other account) is immediate.
    expect(runAppEntrance(vi.fn())).toBe(false);
  });

  it("stops waiting for the app after the timeout", async () => {
    vi.useFakeTimers();
    const calls = installViewTransitions();
    armAppEntrance();
    runAppEntrance(vi.fn());
    let settled = false;
    calls[0]?.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS - 10);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(settled).toBe(true);
  });

  it("does nothing once disarmed (failed sign-in)", () => {
    installViewTransitions();
    armAppEntrance();
    disarmAppEntrance();
    const update = vi.fn();
    expect(runAppEntrance(update)).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
