import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const pluginMocks = vi.hoisted(() => ({
  isAvailable: vi.fn(async () => ({ available: true, biometryType: "faceID" })),
  authenticate: vi.fn(async () => ({ authenticated: true })),
}));
vi.mock("@capacitor/core", () => ({ registerPlugin: () => pluginMocks }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key) => key }) }));

import { APPLE, FLUENT, WEB_MOTION, applyMotionStyle, motionStyle } from "../src/platform/motion.js";
import { setBiometricLockEnabled, resetBiometricsForTests } from "../src/platform/biometrics.js";
import { PrivacyProvider } from "../src/context/PrivacyProvider.jsx";
import AppLockOverlay from "../src/components/Layout/AppLockOverlay.jsx";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  localStorage.clear();
  resetBiometricsForTests();
});

describe("motion style", () => {
  it("follows the platform: Apple on iOS and macOS, Fluent on Windows, web elsewhere", () => {
    vi.stubEnv("MODE", "mobile");
    expect(motionStyle("iPhone")).toBe(APPLE);
    vi.stubEnv("MODE", "desktop");
    expect(motionStyle("MacIntel")).toBe(APPLE);
    expect(motionStyle("Win32")).toBe(FLUENT);
    expect(motionStyle("Linux x86_64")).toBe(WEB_MOTION);
    vi.stubEnv("MODE", "production");
    expect(motionStyle("Win32")).toBe(WEB_MOTION);
  });

  it("writes the style on the root element for the CSS tokens", () => {
    vi.stubEnv("MODE", "mobile");
    const root = document.createElement("html");
    applyMotionStyle(root);
    expect(root.dataset.motion).toBe(APPLE);
  });
});

describe("AppLockOverlay exit", () => {
  const renderLeaving = (onExited) => {
    vi.stubEnv("MODE", "mobile");
    setBiometricLockEnabled(true);
    let resolveAuth;
    pluginMocks.authenticate.mockReturnValueOnce(new Promise((done) => { resolveAuth = done; }));
    const view = render(
      <PrivacyProvider>
        <AppLockOverlay onExited={onExited} />
      </PrivacyProvider>
    );
    return { ...view, unlock: () => act(async () => resolveAuth({ authenticated: true })) };
  };

  it("stays on screen while leaving and reports the end of its exit animation", async () => {
    const onExited = vi.fn();
    const { rerender, unlock } = renderLeaving(onExited);
    await waitFor(() => expect(pluginMocks.authenticate).toHaveBeenCalledTimes(1));
    await unlock();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    rerender(
      <PrivacyProvider>
        <AppLockOverlay leaving onExited={onExited} />
      </PrivacyProvider>
    );
    const overlay = document.querySelector(".app-lock");
    expect(overlay).toHaveClass("is-leaving");
    // Without AnimationEvent (jsdom) React listens to the prefixed event name.
    const animationEnd = (node) => fireEvent(node, new Event("AnimationEvent" in window ? "animationend" : "webkitAnimationEnd", { bubbles: true }));
    animationEnd(overlay.firstChild);
    expect(onExited).not.toHaveBeenCalled();
    animationEnd(overlay);
    expect(onExited).toHaveBeenCalledTimes(1);
  });

  it("finishes on its own when the animation never ends", async () => {
    const onExited = vi.fn();
    const { rerender, unlock } = renderLeaving(onExited);
    await waitFor(() => expect(pluginMocks.authenticate).toHaveBeenCalledTimes(1));
    await unlock();
    vi.useFakeTimers();
    rerender(
      <PrivacyProvider>
        <AppLockOverlay leaving onExited={onExited} />
      </PrivacyProvider>
    );
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onExited).toHaveBeenCalledTimes(1);
  });
});
