/**
 * One-time bootstrap for the native shells.
 *
 * Only the mobile shell needs work here: the status bar has to follow the app
 * theme, the splash screen has to stay up until React has rendered, and the
 * auth timer has to pause while the app is in the background (iOS suspends
 * timers, so a token refresh would otherwise fire late and fail).
 *
 * The function is a no-op on the web and on the desktop.
 */

import { MOBILE, runtime } from "./index.js";

/**
 * Safety net for the splash screen: it normally leaves when the app announces
 * `ducat:ready`, but must never stay up for good if that signal is missed.
 * It is long enough for a slow cold start to finish behind the logo, so the
 * logo is not followed by a bare spinner.
 */
export const SPLASH_FALLBACK_MS = 4000;

const darkMode = () => document.documentElement.classList.contains("dark");

export const dismissKeyboardOnEnter = (event) => {
  if (
    runtime() !== MOBILE || document.documentElement.dataset.host === "macos"
    || event.key !== "Enter" || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing
  ) return;

  event.preventDefault();
  event.currentTarget.blur();
};

/**
 * @param {object} [options]
 * @param {() => void} [options.onActive]   app came back to the foreground
 * @param {() => void} [options.onInactive] app went to the background
 */
export const startNativeShell = async ({ onActive, onInactive } = {}) => {
  if (runtime() !== MOBILE) return () => {};

  const cleanups = [];
  if (document.documentElement.dataset.host !== "macos") {
    let frame;
    const revealFocusedField = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field?.isContentEditable)) return;

        // Use the scrollable form's own edges so a pinned footer cannot cover the field.
        for (let parent = field.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
          const { overflowY } = getComputedStyle(parent);
          if (overflowY !== "auto" && overflowY !== "scroll") continue;
          if (parent.scrollHeight <= parent.clientHeight) continue;

          const fieldRect = field.getBoundingClientRect();
          const top = parent.getBoundingClientRect().top + parent.clientTop;
          const bottom = top + parent.clientHeight;
          if (fieldRect.bottom > bottom) parent.scrollTop += fieldRect.bottom - bottom + 8;
          else if (fieldRect.top < top) parent.scrollTop += fieldRect.top - top - 8;
        }
        const fieldRect = field.getBoundingClientRect();
        if (fieldRect.top < 0 || fieldRect.bottom > window.innerHeight) {
          field.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      });
    };
    window.addEventListener("resize", revealFocusedField);
    cleanups.push(() => {
      window.removeEventListener("resize", revealFocusedField);
      cancelAnimationFrame(frame);
    });

    // The web view shrinks for the keyboard on most screens, but not on the
    // iPhone Duo's outer one. The keyboard plugin still reports its height:
    // whatever the web view did not give up is kept clear through
    // `--keyboard-inset`, which dialogs and the onboarding subtract.
    // `data-keyboard` tells the rest of the app the keyboard is up.
    const root = document.documentElement;
    let keyboardHeight = 0;
    let settled = false;
    let fullHeight = window.innerHeight;
    let lastWidth = window.innerWidth;
    const applyInset = () => {
      const shrunk = Math.max(0, fullHeight - window.innerHeight);
      const inset = keyboardHeight > 0 ? Math.max(0, keyboardHeight - shrunk) : 0;
      // A web view that shrank by most of the keyboard needs no help.
      root.style.setProperty("--keyboard-inset", `${shrunk > keyboardHeight / 2 ? 0 : Math.round(inset)}px`);
      revealFocusedField();
    };
    const onWillShow = (event) => {
      if (!keyboardHeight) {
        fullHeight = window.innerHeight;
        lastWidth = window.innerWidth;
      }
      keyboardHeight = Number(event?.keyboardHeight) || keyboardHeight;
      root.dataset.keyboard = "open";
    };
    // Judged once the keyboard is up: while it rises, a web view that does
    // shrink is only part of the way there.
    const onDidShow = (event) => {
      onWillShow(event);
      settled = true;
      applyInset();
    };
    const onHide = () => {
      keyboardHeight = 0;
      settled = false;
      fullHeight = window.innerHeight;
      lastWidth = window.innerWidth;
      delete root.dataset.keyboard;
      root.style.setProperty("--keyboard-inset", "0px");
    };
    const onResize = () => {
      // Width change while keyboard is open means rotation or Duo fold/unfold:
      // the pre-transition fullHeight is no longer valid, and the new
      // window.innerHeight may already be shrunk by the keyboard.
      if (!keyboardHeight) {
        fullHeight = window.innerHeight;
        lastWidth = window.innerWidth;
      } else if (window.innerWidth !== lastWidth) {
        const expectedFull = window.innerWidth > window.innerHeight
          ? Math.min(window.screen.width, window.screen.height)
          : Math.max(window.screen.width, window.screen.height);
        fullHeight = Math.max(window.innerHeight, expectedFull || 0);
        lastWidth = window.innerWidth;
        root.style.setProperty("--keyboard-inset", "0px");
      } else if (settled) {
        applyInset();
      }
    };
    window.addEventListener("keyboardWillShow", onWillShow);
    window.addEventListener("keyboardDidShow", onDidShow);
    window.addEventListener("keyboardWillHide", onHide);
    window.addEventListener("resize", onResize);
    cleanups.push(() => {
      window.removeEventListener("keyboardWillShow", onWillShow);
      window.removeEventListener("keyboardDidShow", onDidShow);
      window.removeEventListener("keyboardWillHide", onHide);
      window.removeEventListener("resize", onResize);
    });
  }

  try {
    const [{ StatusBar, Style }, { SplashScreen }, { App }] = await Promise.all([
      import("@capacitor/status-bar"),
      import("@capacitor/splash-screen"),
      import("@capacitor/app"),
    ]);

    const applyStyle = () => {
      StatusBar.setStyle({ style: darkMode() ? Style.Dark : Style.Light }).catch(() => {});
    };
    applyStyle();

    // The theme provider toggles the `dark` class on <html>; keep the system
    // status bar in sync with it.
    const observer = new MutationObserver(applyStyle);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    cleanups.push(() => observer.disconnect());

    const listener = await App.addListener("appStateChange", ({ isActive }) => {
      try {
        (isActive ? onActive : onInactive)?.();
      } catch {
        // A listener error must never break the shell.
      }
    });
    cleanups.push(() => listener.remove());

    let hidden = false;
    const hideSplash = () => {
      if (hidden) return;
      hidden = true;
      SplashScreen.hide({ fadeDuration: 150 }).catch(() => {});
    };
    if (window.__ducatReady) {
      hideSplash();
    } else {
      const fallback = window.setTimeout(hideSplash, SPLASH_FALLBACK_MS);
      const onReady = () => {
        window.clearTimeout(fallback);
        hideSplash();
      };
      window.addEventListener("ducat:ready", onReady, { once: true });
      cleanups.push(() => {
        window.clearTimeout(fallback);
        window.removeEventListener("ducat:ready", onReady);
      });
    }
  } catch {
    // A missing plugin must never break the app: the UI is already mounted.
  }

  return () => cleanups.forEach((cleanup) => cleanup());
};
