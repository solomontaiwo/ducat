import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  hide: vi.fn(() => Promise.resolve()),
  setStyle: vi.fn(() => Promise.resolve()),
  addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })),
}));

vi.mock("@capacitor/splash-screen", () => ({ SplashScreen: { hide: mocks.hide } }));
vi.mock("@capacitor/status-bar", () => ({ StatusBar: { setStyle: mocks.setStyle }, Style: { Dark: "DARK", Light: "LIGHT" } }));
vi.mock("@capacitor/app", () => ({ App: { addListener: mocks.addListener } }));

import { SPLASH_FALLBACK_MS, startNativeShell } from "../src/platform/native.js";

const start = async () => {
  const stop = await startNativeShell();
  await vi.advanceTimersByTimeAsync(0);
  return stop;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("MODE", "mobile");
  delete window.__ducatReady;
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete window.__ducatReady;
});

describe("splash screen", () => {
  it("stays up while the app is still starting, well past the old 1.8 s limit", async () => {
    const stop = await start();
    await vi.advanceTimersByTimeAsync(SPLASH_FALLBACK_MS - 1);
    expect(SPLASH_FALLBACK_MS).toBeGreaterThan(1800);
    expect(mocks.hide).not.toHaveBeenCalled();
    stop();
  });

  it("leaves as soon as the app announces it is ready", async () => {
    const stop = await start();
    await vi.advanceTimersByTimeAsync(2500);
    window.dispatchEvent(new Event("ducat:ready"));
    expect(mocks.hide).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SPLASH_FALLBACK_MS);
    expect(mocks.hide).toHaveBeenCalledTimes(1); // the safety net no longer fires
    stop();
  });

  it("leaves at once when the app was ready before the shell started", async () => {
    window.__ducatReady = true;
    const stop = await start();
    expect(mocks.hide).toHaveBeenCalledTimes(1);
    stop();
  });

  it("still leaves on its own if the ready signal never comes", async () => {
    const stop = await start();
    await vi.advanceTimersByTimeAsync(SPLASH_FALLBACK_MS);
    expect(mocks.hide).toHaveBeenCalledTimes(1);
    stop();
  });

  it("does nothing outside the iOS shell", async () => {
    vi.stubEnv("MODE", "test");
    const stop = await start();
    await vi.advanceTimersByTimeAsync(SPLASH_FALLBACK_MS * 2);
    expect(mocks.hide).not.toHaveBeenCalled();
    stop();
  });
});
