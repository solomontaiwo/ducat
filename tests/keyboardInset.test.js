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

let stop;
beforeEach(async () => {
  vi.stubEnv("MODE", "mobile");
  window.__ducatReady = true;
  setHeight(678);
  stop = await startNativeShell();
});
afterEach(() => {
  stop?.();
  vi.unstubAllEnvs();
  delete window.__ducatReady;
  root.style.removeProperty("--keyboard-inset");
  delete root.dataset.keyboard;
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
});
