import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@capacitor/splash-screen", () => ({ SplashScreen: { hide: vi.fn(() => Promise.resolve()) } }));
vi.mock("@capacitor/status-bar", () => ({ StatusBar: { setStyle: vi.fn(() => Promise.resolve()) }, Style: { Dark: "DARK", Light: "LIGHT" } }));
vi.mock("@capacitor/app", () => ({ App: { addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })) } }));

import { startNativeShell } from "../src/platform/native.js";

const root = document.documentElement;
const inset = () => root.style.getPropertyValue("--keyboard-inset");
const keyboard = (name, keyboardHeight) => {
  const event = new Event(name);
  event.keyboardHeight = keyboardHeight;
  window.dispatchEvent(event);
};
const setHeight = (height) => {
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  window.dispatchEvent(new Event("resize"));
};

const setSize = (width, height) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  window.dispatchEvent(new Event("resize"));
};
const setScreen = (width, height) => {
  Object.defineProperty(window, "screen", { configurable: true, value: { width, height } });
};

let stop;
beforeEach(async () => {
  vi.stubEnv("MODE", "mobile");
  window.__ducatReady = true;
  setScreen(0, 0);
  setSize(466, 678);
  stop = await startNativeShell();
});
afterEach(() => {
  stop?.();
  vi.unstubAllEnvs();
  delete window.__ducatReady;
  root.style.removeProperty("--keyboard-inset");
  delete root.dataset.keyboard;
  delete root.dataset.containerWidth;
  delete root.dataset.containerHeight;
});

describe("keyboard inset", () => {
  it("keeps content clear of a keyboard the web view did not shrink for", () => {
    keyboard("keyboardWillShow", 269);
    expect(root.dataset.keyboard).toBe("open");
    keyboard("keyboardDidShow", 269);
    expect(inset()).toBe("269px");

    keyboard("keyboardWillHide");
    expect(inset()).toBe("0px");
    expect(root.dataset.keyboard).toBeUndefined();
  });

  it("adds nothing when the web view shrank for the keyboard", () => {
    keyboard("keyboardWillShow", 300);
    setHeight(378);
    keyboard("keyboardDidShow", 300);
    expect(inset()).toBe("0px");
  });

  it("does not jump while a shrinking web view is still on its way", () => {
    keyboard("keyboardWillShow", 300);
    setHeight(600);
    expect(inset()).not.toBe("222px");
    setHeight(378);
    keyboard("keyboardDidShow", 300);
    expect(inset()).toBe("0px");
  });

  it("does not double-count when the web view shrinks before keyboardWillShow arrives", () => {
    // Native keyboardLayoutGuide shrinks the WebView and fires resize before
    // Capacitor's async keyboardWillShow event reaches JS (e.g. when a
    // notification-opened sheet auto-focuses an input).
    setHeight(409);
    keyboard("keyboardWillShow", 269);
    keyboard("keyboardDidShow", 269);
    expect(inset()).toBe("0px");
  });

  it("does not double-count on cold launch when the shell starts after the web view already shrank", async () => {
    stop?.();
    setScreen(453, 667);
    // Compact portrait outer screen: shrunk height (403) is smaller than width (453).
    setSize(453, 403);
    stop = await startNativeShell();

    keyboard("keyboardWillShow", 264);
    keyboard("keyboardDidShow", 264);
    expect(inset()).toBe("0px");
  });

  it("does not corrupt fullHeight if the keyboard reopens before resize finishes after keyboardWillHide", () => {
    keyboard("keyboardWillShow", 269);
    setHeight(409);
    keyboard("keyboardDidShow", 269);
    expect(inset()).toBe("0px");

    // keyboardWillHide fires while window.innerHeight is still 409.
    keyboard("keyboardWillHide");
    keyboard("keyboardWillShow", 269);
    keyboard("keyboardDidShow", 269);
    expect(inset()).toBe("0px");
  });

  it("uses native containerHeight when provided and ignores stale values after width changes", async () => {
    stop?.();
    setScreen(834, 1194);
    // Split View / non-screen-matching width where WebView already shrank before shell start.
    root.dataset.containerWidth = "400";
    root.dataset.containerHeight = "700";
    setSize(400, 420);
    stop = await startNativeShell();

    keyboard("keyboardWillShow", 280);
    keyboard("keyboardDidShow", 280);
    expect(inset()).toBe("0px");

    // Fold/rotate to portrait Duo outer screen before native containerWidth updates.
    setScreen(466, 678);
    setSize(466, 409);
    expect(inset()).toBe("0px");
  });
});
