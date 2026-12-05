import { useCallback, useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiLock, FiUnlock } from "react-icons/fi";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import { Button } from "../ui/button";
import { trackOpenDialog } from "../ui/dialogStack.js";
import { APP_NAME } from "../../utils/brand.js";
import { hapticSuccess } from "../../platform/haptics.js";

const logo = `${import.meta.env.BASE_URL}icon-192.png`;
// Upper bound for the exit animation, in case `animationend` never arrives
// (tab in the background, animations disabled by the engine).
const EXIT_FALLBACK_MS = 900;

/**
 * Full-screen biometric lock gate shown on iOS when biometric lock is active
 * and the app has just launched or returned from the background.
 *
 * It appears at once (the app must be covered before iOS takes its snapshot),
 * and once Face ID / Touch ID succeeds it stays mounted for one more moment:
 * `held` keeps it on screen until the app is active again, `leaving` plays the
 * exit while the app settles in behind it (see `.app-lock` and
 * `.app-shell-reveal` in src/styles/motion.css), then `onExited` removes it.
 */
const AppLockOverlay = ({ held = false, leaving = false, onExited }) => {
  const { locked, unlocking, unlock, biometricType } = usePrivacy();
  const { t } = useTranslation();
  const autoPromptedRef = useRef(false);
  const exitedRef = useRef(false);

  const labelKey = biometricType === "touchID"
    ? "privacy.biometric.touchId"
    : biometricType === "faceID"
      ? "privacy.biometric.faceId"
      : "privacy.biometric.device";
  const biometricLabel = t(labelKey);
  const reason = t("privacy.biometric.promptReason", { app: APP_NAME });

  useEffect(() => {
    if (!locked) {
      autoPromptedRef.current = false;
      return;
    }
    if (autoPromptedRef.current) return;
    autoPromptedRef.current = true;
    unlock(reason);
  }, [locked, unlock, reason]);

  // Counts as an open dialog: native bars and pull to refresh step aside.
  useEffect(() => (locked ? trackOpenDialog() : undefined), [locked]);

  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;
  const finishExit = useCallback(() => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    onExitedRef.current?.();
  }, []);

  useEffect(() => {
    if (!leaving) {
      exitedRef.current = false;
      return undefined;
    }
    hapticSuccess();
    const timer = window.setTimeout(finishExit, EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, finishExit]);

  if (!locked && !held && !leaving) return null;
  // Unlocked: the icon opens at once, the exit plays once `leaving` is set.
  const unlockedIcon = !locked;
  const opened = leaving && !locked;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-lock-title"
      aria-hidden={opened || undefined}
      className={`app-lock pointer-events-auto fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background pb-[env(safe-area-inset-bottom)] pl-[max(1.5rem,calc(env(safe-area-inset-left)+1rem))] pr-[max(1.5rem,calc(env(safe-area-inset-right)+1rem))] pt-[env(safe-area-inset-top)] text-center${opened ? " is-leaving" : ""}`}
      onAnimationEnd={(event) => {
        if (opened && event.target === event.currentTarget) finishExit();
      }}
    >
      <div className="app-lock-content w-full max-w-xs space-y-6">
        <div className="mx-auto flex flex-col items-center gap-3">
          <img src={logo} alt="" width="56" height="56" className="h-14 w-14 rounded-2xl shadow-md" />
          <h1 id="app-lock-title" className="font-display text-2xl font-extrabold">
            {t("privacy.biometric.lockedTitle", { app: APP_NAME })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("privacy.biometric.lockedSubtitle")}
          </p>
        </div>
        <Button
          size="lg"
          className="w-full gap-2 rounded-2xl"
          disabled={unlocking || unlockedIcon}
          onClick={() => unlock(reason)}
        >
          {unlockedIcon ? (
            <span key="open" className="app-lock-icon"><FiUnlock className="h-4 w-4" aria-hidden="true" /></span>
          ) : (
            <FiLock className="h-4 w-4" aria-hidden="true" />
          )}
          {unlocking
            ? t("privacy.biometric.unlocking")
            : t("privacy.biometric.unlockWith", { method: biometricLabel })}
        </Button>
      </div>
    </div>
  );
};

AppLockOverlay.propTypes = {
  held: PropTypes.bool,
  leaving: PropTypes.bool,
  onExited: PropTypes.func,
};

export default AppLockOverlay;
