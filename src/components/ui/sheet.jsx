import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./dialog";
import { hapticTap } from "../../platform/haptics.js";

const DISMISS_DISTANCE_PX = 90;
const DISMISS_HEIGHT_RATIO = 0.35;
const DISMISS_VELOCITY = 0.45;
const MIN_FLICK_OFFSET_PX = 36;
const UPWARD_CANCEL_VELOCITY = -0.3;
const DRAG_START_PX = 8;
const VELOCITY_WINDOW_MS = 100;
const SNAP_BACK_MS = 280;
const SNAP_BACK_EASE = "var(--ease-sheet, cubic-bezier(0.32, 0.72, 0, 1))";
const DRAG_EXIT_EASE = "cubic-bezier(0.25, 0.46, 0.45, 0.94)";
const DRAG_IGNORE_SELECTOR = "input, textarea, select, [contenteditable='true'], [data-swipe-ignore='true']";

const findTouch = (touchList, id) => {
  if (!touchList?.length) return null;
  if (id == null) return touchList[0];
  for (let i = 0; i < touchList.length; i += 1) {
    if (touchList[i].identifier === id) return touchList[i];
  }
  return null;
};

const readCurrentTranslateY = (el) => {
  if (!el) return 0;
  const transform = window.getComputedStyle(el).transform;
  if (!transform || transform === "none") return 0;
  const match = transform.match(/matrix(?:3d)?\(([^)]+)\)/);
  if (!match) return 0;
  const values = match[1].split(",").map(Number);
  const ty = values.length === 16 ? values[13] : values.length === 6 ? values[5] : 0;
  return Number.isFinite(ty) && ty > 0 ? ty : 0;
};

const computeReleaseVelocity = (samples, now) => {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  if (now - last.time > VELOCITY_WINDOW_MS) return 0;
  const recentDir = Math.sign(last.y - samples[samples.length - 2].y);
  let first = samples[samples.length - 2];
  for (let i = samples.length - 2; i >= 0; i -= 1) {
    if (last.time - samples[i].time > VELOCITY_WINDOW_MS) break;
    if (i < samples.length - 2) {
      const stepDir = Math.sign(samples[i + 1].y - samples[i].y);
      if (recentDir !== 0 && stepDir !== 0 && stepDir !== recentDir) break;
    }
    first = samples[i];
  }
  const dt = last.time - first.time;
  return dt > 0 ? (last.y - first.y) / dt : 0;
};

const computeExitDuration = (offset, sheetHeight, velocity) => {
  if (sheetHeight <= 0) return 200;
  const remaining = Math.max(0, sheetHeight - offset);
  if (remaining <= 0) return 60;
  const baseDuration = 60 + (remaining / sheetHeight) * 200;
  if (velocity > 0.5) {
    const velocityDuration = (remaining / velocity) * 1.4;
    return Math.round(Math.max(80, Math.min(baseDuration, velocityDuration, 260)));
  }
  return Math.round(Math.max(80, Math.min(baseDuration, 260)));
};

/**
 * Glass sheet used by every profile edit: slides from the bottom on phones and
 * becomes a centred card from `sm` up. It shares the dialog implementation
 * (overlay, animations, close button, focus trap) instead of duplicating it,
 * and supports dragging downward on phones to dismiss one-handed.
 */
const Sheet = ({ open, onOpenChange, title, description, children, footer, className }) => {
  const [contentEl, setContentEl] = useState(null);
  const contentRef = useRef(null);
  const overlayRef = useRef(null);
  const bodyRef = useRef(null);
  const dragRef = useRef(null);
  const snapCleanupRef = useRef(null);
  const dismissGuardRef = useRef(null);
  const onOpenChangeRef = useRef(onOpenChange);
  const openRef = useRef(open);
  onOpenChangeRef.current = onOpenChange;
  openRef.current = open;

  const handleContentRef = useCallback((node) => {
    contentRef.current = node;
    setContentEl(node);
  }, []);

  const clearSnapListener = useCallback(() => {
    snapCleanupRef.current?.();
    snapCleanupRef.current = null;
  }, []);

  const clearDragStyles = useCallback(() => {
    clearSnapListener();
    if (dismissGuardRef.current != null) {
      window.cancelAnimationFrame(dismissGuardRef.current);
      dismissGuardRef.current = null;
    }
    const el = contentRef.current;
    if (el) {
      el.style.transition = "";
      el.style.transform = "";
      el.style.willChange = "";
      el.style.removeProperty("--sheet-drag-y");
      el.style.removeProperty("--sheet-exit-duration");
      el.style.removeProperty("--sheet-exit-ease");
    }
    const overlay = overlayRef.current;
    if (overlay) {
      overlay.style.transition = "";
      overlay.style.opacity = "";
      overlay.style.removeProperty("--overlay-drag-opacity");
      overlay.style.removeProperty("--sheet-exit-duration");
      overlay.style.removeProperty("--overlay-exit-ease");
    }
  }, [clearSnapListener]);

  useLayoutEffect(() => {
    if (open) clearDragStyles();
  }, [open, clearDragStyles]);

  const snapBack = useCallback(() => {
    clearSnapListener();
    const el = contentRef.current;
    const overlay = overlayRef.current;
    if (!el) return;

    el.style.removeProperty("--sheet-drag-y");
    el.style.removeProperty("--sheet-exit-duration");
    el.style.removeProperty("--sheet-exit-ease");
    el.style.transition = `transform ${SNAP_BACK_MS}ms ${SNAP_BACK_EASE}`;
    el.style.transform = "translate3d(0, 0, 0)";

    if (overlay) {
      overlay.style.removeProperty("--overlay-drag-opacity");
      overlay.style.removeProperty("--sheet-exit-duration");
      overlay.style.removeProperty("--overlay-exit-ease");
      overlay.style.transition = `opacity ${SNAP_BACK_MS}ms ${SNAP_BACK_EASE}`;
      overlay.style.opacity = "1";
    }

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      el.removeEventListener("transitionend", onEnd);
      window.clearTimeout(timer);
      snapCleanupRef.current = null;
      clearDragStyles();
    };
    const onEnd = (event) => {
      if (event.target === el && event.propertyName === "transform") finish();
    };
    el.addEventListener("transitionend", onEnd);
    const timer = window.setTimeout(finish, SNAP_BACK_MS + 40);
    snapCleanupRef.current = () => {
      finished = true;
      el.removeEventListener("transitionend", onEnd);
      window.clearTimeout(timer);
    };
  }, [clearSnapListener, clearDragStyles]);

  useEffect(() => {
    if (!contentEl) return undefined;

    const finishInProgressOpenAnimation = () => {
      try {
        contentEl.getAnimations?.().forEach((animation) => {
          if (animation.playState === "running") animation.finish();
        });
        overlayRef.current?.getAnimations?.().forEach((animation) => {
          if (animation.playState === "running") animation.finish();
        });
      } catch {
        // Ignore environments without Web Animations support.
      }
    };

    const applyDragPosition = (offset, sheetHeight) => {
      contentEl.style.transition = "none";
      contentEl.style.transform = `translate3d(0, ${offset}px, 0)`;
      const overlay = overlayRef.current;
      if (overlay && sheetHeight > 0) {
        const progress = Math.min(1, Math.max(0, offset / sheetHeight));
        overlay.style.transition = "none";
        overlay.style.opacity = String(Math.max(0, 1 - progress));
      }
    };

    const handleTouchStart = (event) => {
      if (window.innerWidth >= 640) {
        if (dragRef.current?.dragging) {
          dragRef.current = null;
          snapBack();
        } else {
          dragRef.current = null;
        }
        return;
      }
      if (dragRef.current?.dragging) return;
      if (event.touches.length !== 1) {
        dragRef.current = null;
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      const inBody = Boolean(target && bodyRef.current?.contains(target));
      if (target?.closest(DRAG_IGNORE_SELECTOR) || (inBody && (bodyRef.current?.scrollTop ?? 0) > 0)) {
        dragRef.current = null;
        return;
      }

      const touch = event.touches[0];
      const now = Date.now();
      const sheetHeight = contentEl.offsetHeight || contentEl.getBoundingClientRect().height || 0;

      const currentY = snapCleanupRef.current ? readCurrentTranslateY(contentEl) : 0;
      clearSnapListener();

      if (currentY > 0) {
        contentEl.style.willChange = "transform";
        applyDragPosition(currentY, sheetHeight);
        dragRef.current = {
          id: touch.identifier ?? null,
          x: touch.clientX,
          y: touch.clientY,
          startY: touch.clientY,
          baseOffset: currentY,
          sheetHeight,
          inBody,
          dragging: true,
          offset: currentY,
          samples: [{ y: currentY, time: now }],
        };
        return;
      }

      dragRef.current = {
        id: touch.identifier ?? null,
        x: touch.clientX,
        y: touch.clientY,
        startY: touch.clientY + DRAG_START_PX,
        baseOffset: 0,
        sheetHeight,
        inBody,
        dragging: false,
        offset: 0,
        samples: [{ y: 0, time: now }],
      };
    };

    const handleTouchMove = (event) => {
      const drag = dragRef.current;
      if (!drag) return;
      const touch = findTouch(event.touches, drag.id);
      if (!touch) return;
      const dx = touch.clientX - drag.x;
      const dy = touch.clientY - drag.y;
      const now = Date.now();

      if (!drag.dragging) {
        if ((Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) || dy < -6) {
          dragRef.current = null;
          return;
        }
        if (dy > DRAG_START_PX && dy > Math.abs(dx) * 1.2 && (!drag.inBody || (bodyRef.current?.scrollTop ?? 0) <= 0)) {
          drag.dragging = true;
          drag.sheetHeight = contentEl.offsetHeight || contentEl.getBoundingClientRect().height || drag.sheetHeight;
          finishInProgressOpenAnimation();
          contentEl.style.willChange = "transform";
        } else {
          if (dy > 0) drag.samples = [{ y: 0, time: now }];
          return;
        }
      }

      if (event.cancelable) event.preventDefault();

      const offset = Math.max(0, drag.baseOffset + (touch.clientY - drag.startY));
      drag.offset = offset;
      drag.samples.push({ y: offset, time: now });
      const cutoff = now - VELOCITY_WINDOW_MS;
      while (drag.samples.length > 2 && drag.samples[0].time < cutoff) {
        drag.samples.shift();
      }

      applyDragPosition(offset, drag.sheetHeight);
    };

    const finishDrag = (event, cancelled) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.id != null && event.changedTouches?.length && !findTouch(event.changedTouches, drag.id)) {
        return;
      }
      dragRef.current = null;
      if (!drag.dragging) return;

      const now = Date.now();
      const sheetHeight = contentEl.offsetHeight || contentEl.getBoundingClientRect().height || drag.sheetHeight;
      const velocity = computeReleaseVelocity(drag.samples, now);
      const dismissDistance = sheetHeight > 0
        ? Math.min(DISMISS_DISTANCE_PX, sheetHeight * DISMISS_HEIGHT_RATIO)
        : DISMISS_DISTANCE_PX;
      const shouldDismiss = !cancelled && (
        (drag.offset >= dismissDistance && velocity >= UPWARD_CANCEL_VELOCITY)
        || (drag.offset >= MIN_FLICK_OFFSET_PX && velocity >= DISMISS_VELOCITY)
      );

      if (shouldDismiss) {
        const startOffset = sheetHeight > 0 ? Math.min(drag.offset, sheetHeight) : drag.offset;
        const exitDuration = computeExitDuration(startOffset, sheetHeight, velocity);
        const overlayOpacity = sheetHeight > 0 ? Math.max(0, 1 - Math.min(1, startOffset / sheetHeight)) : 1;

        contentEl.style.setProperty("--sheet-drag-y", `${startOffset}px`);
        contentEl.style.setProperty("--sheet-exit-duration", `${exitDuration}ms`);
        contentEl.style.setProperty("--sheet-exit-ease", DRAG_EXIT_EASE);
        contentEl.style.transition = "none";
        contentEl.style.transform = `translate3d(0, ${startOffset}px, 0)`;

        const overlay = overlayRef.current;
        if (overlay) {
          overlay.style.setProperty("--overlay-drag-opacity", String(overlayOpacity));
          overlay.style.setProperty("--sheet-exit-duration", `${exitDuration}ms`);
          overlay.style.setProperty("--overlay-exit-ease", "ease-out");
          overlay.style.transition = "none";
          overlay.style.opacity = String(overlayOpacity);
        }

        hapticTap();
        onOpenChangeRef.current(false);

        dismissGuardRef.current = window.requestAnimationFrame(() => {
          dismissGuardRef.current = null;
          if (openRef.current && contentRef.current === contentEl && contentEl.isConnected && contentEl.dataset.state === "open") {
            snapBack();
          }
        });
        return;
      }

      snapBack();
    };

    const handleTouchEnd = (event) => finishDrag(event, false);
    const handleTouchCancel = (event) => finishDrag(event, true);

    contentEl.addEventListener("touchstart", handleTouchStart, { passive: true });
    contentEl.addEventListener("touchmove", handleTouchMove, { passive: false });
    contentEl.addEventListener("touchend", handleTouchEnd, { passive: true });
    contentEl.addEventListener("touchcancel", handleTouchCancel, { passive: true });

    return () => {
      contentEl.removeEventListener("touchstart", handleTouchStart);
      contentEl.removeEventListener("touchmove", handleTouchMove);
      contentEl.removeEventListener("touchend", handleTouchEnd);
      contentEl.removeEventListener("touchcancel", handleTouchCancel);
      dragRef.current = null;
      clearSnapListener();
      if (dismissGuardRef.current != null) {
        window.cancelAnimationFrame(dismissGuardRef.current);
        dismissGuardRef.current = null;
      }
    };
  }, [contentEl, clearSnapListener, snapBack]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={handleContentRef}
        overlayRef={overlayRef}
        variant="bottom"
        className={className}
      >
        <span aria-hidden="true" className="mx-auto mt-2 h-[5px] w-10 shrink-0 rounded-full bg-foreground/20 touch-none sm:hidden" />
        <DialogHeader className="sheet-header shrink-0 touch-none px-5 pb-2 pt-3 pr-14 sm:touch-auto sm:pt-5 sm:pr-12">
          <DialogTitle className="font-display text-xl font-bold tracking-tight">{title}</DialogTitle>
          {description
            ? <DialogDescription className="text-sm text-muted-foreground">{description}</DialogDescription>
            : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        <div ref={bodyRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pb-4 pt-2">{children}</div>
        {footer && <div className="shrink-0 border-t border-border/60 px-5 pb-5 pt-4">{footer}</div>}
      </DialogContent>
    </Dialog>
  );
};

Sheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  title: PropTypes.string.isRequired,
  description: PropTypes.string,
  children: PropTypes.node,
  footer: PropTypes.node,
  className: PropTypes.string,
};

export default Sheet;
