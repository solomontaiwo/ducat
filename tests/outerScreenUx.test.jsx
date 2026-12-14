import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HeaderPrivacyButton from "../src/components/Layout/HeaderPrivacyButton.jsx";
import { PrivacyProvider } from "../src/context/PrivacyProvider.jsx";
import BackButton from "../src/components/Planning/BackButton.jsx";
import Sheet from "../src/components/ui/sheet.jsx";
import { closeTopDialog, trackOpenDialog } from "../src/components/ui/dialogStack.js";
import { RouterProvider } from "../src/router/RouterProvider.jsx";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key) => key, i18n: { language: "en" } }),
}));

const setViewportWidth = (width) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
};

const touchEvent = (clientX, clientY) => {
  const list = [{ clientX, clientY }];
  return { touches: list, changedTouches: list };
};

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("privacy-masked");
  document.documentElement.dir = "ltr";
  setViewportWidth(390);
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.keyboard;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("HeaderPrivacyButton", () => {
  it("toggles privacy mode and updates its accessible label and state", () => {
    render(
      <PrivacyProvider>
        <HeaderPrivacyButton />
      </PrivacyProvider>
    );
    const button = screen.getByRole("button", { name: "privacy.hideAmounts" });
    expect(button).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(button);
    expect(document.documentElement.classList.contains("privacy-masked")).toBe(true);
    expect(screen.getByRole("button", { name: "privacy.showAmounts" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "privacy.showAmounts" }));
    expect(document.documentElement.classList.contains("privacy-masked")).toBe(false);
    expect(screen.getByRole("button", { name: "privacy.hideAmounts" })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("BackButton edge-swipe navigation", () => {
  it("navigates back on a leading-edge swipe on narrow screens, and ignores non-edge or blocked swipes", () => {
    window.history.pushState({ ducatState: null }, "", "/budgets");
    const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});

    render(
      <RouterProvider>
        <BackButton />
      </RouterProvider>
    );

    // Mid-screen horizontal swipe must not trigger back.
    fireEvent.touchStart(window, touchEvent(140, 200));
    fireEvent.touchEnd(window, touchEvent(260, 205));
    expect(backSpy).not.toHaveBeenCalled();

    // Blocked while any dialog is open.
    let releaseDialog;
    act(() => { releaseDialog = trackOpenDialog(); });
    fireEvent.touchStart(window, touchEvent(12, 200));
    fireEvent.touchEnd(window, touchEvent(120, 205));
    expect(backSpy).not.toHaveBeenCalled();
    act(() => { releaseDialog(); });

    // Blocked on wide desktop viewports.
    setViewportWidth(1024);
    fireEvent.touchStart(window, touchEvent(12, 200));
    fireEvent.touchEnd(window, touchEvent(120, 205));
    expect(backSpy).not.toHaveBeenCalled();

    // Valid leading-edge swipe on narrow screen navigates back.
    setViewportWidth(390);
    fireEvent.touchStart(window, touchEvent(14, 220));
    fireEvent.touchEnd(window, touchEvent(110, 228));
    expect(backSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Sheet drag-to-dismiss", () => {
  it("dismisses when dragged down past threshold on narrow screens, and ignores short drags or scrolled bodies", () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Edit profile">
        <p>Sheet content</p>
      </Sheet>
    );
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    const body = screen.getByText("Sheet content").parentElement;

    // Short drag snaps back without dismissing.
    fireEvent.touchStart(dialog, touchEvent(150, 100));
    fireEvent.touchMove(dialog, touchEvent(150, 125));
    fireEvent.touchEnd(dialog, touchEvent(150, 125));
    expect(onOpenChange).not.toHaveBeenCalled();

    // Scrolled body does not dismiss when dragging down inside it.
    Object.defineProperty(body, "scrollTop", { configurable: true, value: 40 });
    fireEvent.touchStart(body, touchEvent(150, 200));
    fireEvent.touchMove(body, touchEvent(150, 340));
    fireEvent.touchEnd(body, touchEvent(150, 340));
    expect(onOpenChange).not.toHaveBeenCalled();

    // Desktop (`>= 640px`) does not drag-dismiss.
    setViewportWidth(800);
    fireEvent.touchStart(dialog, touchEvent(150, 100));
    fireEvent.touchMove(dialog, touchEvent(150, 260));
    fireEvent.touchEnd(dialog, touchEvent(150, 260));
    expect(onOpenChange).not.toHaveBeenCalled();

    // Mobile downward drag past threshold dismisses the sheet from the dragged offset (no jump back to 0).
    setViewportWidth(390);
    fireEvent.touchStart(dialog, touchEvent(150, 100));
    fireEvent.touchMove(dialog, touchEvent(150, 220));
    fireEvent.touchEnd(dialog, touchEvent(150, 220));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(dialog.style.getPropertyValue("--sheet-drag-y")).toBe("112px");
    expect(dialog.style.transform).toBe("translate3d(0, 112px, 0)");
    expect(dialog.style.getPropertyValue("--sheet-exit-duration")).toMatch(/^\d+ms$/);
    expect(dialog.style.getPropertyValue("--sheet-exit-ease")).toBeTruthy();
  });

  it("fades the overlay while dragging, hands off smoothly on dismiss, and cancels on upward flick", () => {
    let now = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Export and backup">
        <p>Sheet content</p>
      </Sheet>
    );
    const dialog = screen.getByRole("dialog", { name: "Export and backup" });
    const overlay = document.querySelector(".dialog-overlay");
    Object.defineProperty(dialog, "offsetHeight", { configurable: true, value: 400 });

    // Drag down past threshold then flick back upward: stays open and snaps back.
    fireEvent.touchStart(dialog, touchEvent(150, 100));
    now += 40;
    fireEvent.touchMove(dialog, touchEvent(150, 260));
    expect(Number(overlay.style.opacity)).toBeLessThan(1);
    now += 30;
    fireEvent.touchMove(dialog, touchEvent(150, 220));
    now += 10;
    fireEvent.touchEnd(dialog, touchEvent(150, 220));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(dialog.style.transform).toBe("translate3d(0, 0, 0)");
    expect(overlay.style.opacity).toBe("1");

    // Hold briefly, then flick down quickly: dismisses from exact offset with synced overlay handoff.
    now += 500;
    fireEvent.touchStart(dialog, touchEvent(150, 100));
    now += 400;
    fireEvent.touchMove(dialog, touchEvent(150, 104));
    now += 20;
    const moveEvent = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(moveEvent, "touches", { value: [{ clientX: 150, clientY: 168 }] });
    dialog.dispatchEvent(moveEvent);
    expect(moveEvent.defaultPrevented).toBe(true);
    now += 10;
    fireEvent.touchEnd(dialog, touchEvent(150, 168));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(dialog.style.getPropertyValue("--sheet-drag-y")).toBe("60px");
    expect(dialog.style.transform).toBe("translate3d(0, 60px, 0)");
    expect(overlay.style.getPropertyValue("--overlay-drag-opacity")).toBe("0.85");
    expect(overlay.style.getPropertyValue("--sheet-exit-duration")).toBe(dialog.style.getPropertyValue("--sheet-exit-duration"));
  });

  it("dismisses an open sheet via closeTopDialog even when the in-modal close button is hidden on the outer screen", () => {
    document.documentElement.dataset.nativeModalClose = "true";
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Edit profile">
        <p>Sheet content</p>
      </Sheet>
    );
    expect(closeTopDialog()).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    delete document.documentElement.dataset.nativeModalClose;
  });
});

const pointerOutsideSequence = (target, { pointerType = "touch", onBeforeClick } = {}) => {
  const pointerDown = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(pointerDown, "pointerType", { value: pointerType });
  target.dispatchEvent(pointerDown);
  onBeforeClick?.();
  fireEvent.click(target);
};

describe("Dialog outside tap while keyboard is open", () => {
  it("blurs the focused input on the first touch outside without closing the modal, then closes on the second tap", async () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Confirm amount">
        <input aria-label="Amount" defaultValue="42" />
      </Sheet>
    );
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    const dialog = screen.getByRole("dialog", { name: "Confirm amount" });
    const input = screen.getByLabelText("Amount");
    const overlay = document.querySelector(".dialog-overlay");
    input.focus();
    expect(input).toHaveFocus();

    // First tap outside (simulating WebKit blurring the field on mousedown before click):
    // keeps the modal open and moves focus off the input.
    pointerOutsideSequence(overlay, {
      pointerType: "touch",
      onBeforeClick: () => input.blur(),
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(input).not.toHaveFocus();
    expect(dialog).toHaveFocus();

    // Second tap outside with no active input closes the modal.
    pointerOutsideSequence(overlay, { pointerType: "touch" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("keeps the modal open when the native software keyboard is open and hides during the tap", async () => {
    vi.stubEnv("MODE", "mobile");
    document.documentElement.dataset.keyboard = "open";
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Edit transaction">
        <input aria-label="Description" defaultValue="Coffee" />
      </Sheet>
    );
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    const input = screen.getByLabelText("Description");
    const overlay = document.querySelector(".dialog-overlay");
    input.focus();

    pointerOutsideSequence(overlay, {
      pointerType: "touch",
      onBeforeClick: () => {
        delete document.documentElement.dataset.keyboard;
      },
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(input).not.toHaveFocus();

    pointerOutsideSequence(overlay, { pointerType: "touch" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("still closes in one mouse click on desktop even when an input inside the modal has initial focus", async () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Desktop modal">
        <input aria-label="Amount" defaultValue="10" />
      </Sheet>
    );
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    const input = screen.getByLabelText("Amount");
    const overlay = document.querySelector(".dialog-overlay");
    input.focus();

    pointerOutsideSequence(overlay, { pointerType: "mouse" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
