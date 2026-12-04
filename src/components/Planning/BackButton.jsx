import { useCallback, useEffect, useRef } from "react";
import { FiChevronLeft } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { useNavigate, useRouteActive } from "../../router/RouterProvider";
import { useAnyDialogOpen } from "../ui/dialogStack.js";
import { hapticTap } from "../../platform/haptics.js";

const EDGE_ZONE_PX = 36;
const SWIPE_THRESHOLD_PX = 72;
const MAX_SWIPE_DURATION_MS = 600;
const INTERACTIVE_SELECTOR = "input, textarea, select, [contenteditable='true'], [data-swipe-ignore='true'], [role='dialog']";

/**
 * Goes back when there is history inside the app, otherwise to the overview.
 * On narrow touch screens, also listens for a leading-edge swipe so returning
 * from sub-pages (Recurring, Monthly budgets) stays one-handed.
 */
const BackButton = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const routeActive = useRouteActive();
  const anyDialogOpen = useAnyDialogOpen();
  const swipeRef = useRef(null);

  const goBack = useCallback(() => {
    if (window.history.state && window.history.length > 1) window.history.back();
    else navigate("/dashboard");
  }, [navigate]);

  useEffect(() => {
    if (!routeActive || anyDialogOpen) return undefined;

    const onTouchStart = (event) => {
      if (
        event.touches.length !== 1
        || document.documentElement.dataset.nativePlanningNavigation === "true"
        || (window.innerWidth >= 768 && document.documentElement.dataset.nativeNavigation !== "true")
      ) {
        swipeRef.current = null;
        return;
      }
      if (event.target instanceof Element && event.target.closest(INTERACTIVE_SELECTOR)) {
        swipeRef.current = null;
        return;
      }
      const touch = event.touches[0];
      const rtl = document.documentElement.dir === "rtl";
      const fromEdge = rtl ? window.innerWidth - touch.clientX : touch.clientX;
      if (fromEdge > EDGE_ZONE_PX) {
        swipeRef.current = null;
        return;
      }
      swipeRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now(), rtl };
    };

    const onTouchEnd = (event) => {
      const start = swipeRef.current;
      swipeRef.current = null;
      if (!start || event.changedTouches.length !== 1) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const forward = start.rtl ? -dx : dx;
      const elapsed = Date.now() - start.time;
      if (forward >= SWIPE_THRESHOLD_PX && forward > Math.abs(dy) * 1.5 && elapsed <= MAX_SWIPE_DURATION_MS) {
        hapticTap();
        goBack();
      }
    };

    const onTouchCancel = () => { swipeRef.current = null; };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [routeActive, anyDialogOpen, goBack]);

  return (
    <button
      type="button"
      onClick={goBack}
      aria-label={t("recurring.back")}
      className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-foreground transition hover:bg-muted"
    >
      <FiChevronLeft className="h-6 w-6" aria-hidden="true" />
    </button>
  );
};

export default BackButton;
