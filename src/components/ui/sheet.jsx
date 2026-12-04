import { useEffect, useRef } from "react";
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
const DISMISS_VELOCITY = 0.45;
const DRAG_IGNORE_SELECTOR = "input, textarea, select, [contenteditable='true'], [data-swipe-ignore='true']";

/**
 * Glass sheet used by every profile edit: slides from the bottom on phones and
 * becomes a centred card from `sm` up. It shares the dialog implementation
 * (overlay, animations, close button, focus trap) instead of duplicating it,
 * and supports dragging downward on phones to dismiss one-handed.
 */
const Sheet = ({ open, onOpenChange, title, description, children, footer, className }) => {
  const contentRef = useRef(null);
  const bodyRef = useRef(null);
  const dragRef = useRef(null);
  const snapTimerRef = useRef(null);

  useEffect(() => () => {
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
  }, []);

  const clearInlineTransform = () => {
    const el = contentRef.current;
    if (!el) return;
    el.style.transition = "";
    el.style.transform = "";
  };

  const handleTouchStart = (event) => {
    if (event.touches.length !== 1 || window.innerWidth >= 640) {
      dragRef.current = null;
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const inBody = Boolean(target && bodyRef.current?.contains(target));
    if (inBody && ((bodyRef.current?.scrollTop ?? 0) > 0 || target.closest(DRAG_IGNORE_SELECTOR))) {
      dragRef.current = null;
      return;
    }
    if (snapTimerRef.current) {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
    const touch = event.touches[0];
    dragRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now(), inBody, dragging: false, offset: 0 };
  };

  const handleTouchMove = (event) => {
    const drag = dragRef.current;
    if (!drag || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - drag.x;
    const dy = touch.clientY - drag.y;
    if (!drag.dragging) {
      if ((Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) || dy < -6) {
        dragRef.current = null;
        return;
      }
      if (dy > 8 && dy > Math.abs(dx) * 1.2 && (!drag.inBody || (bodyRef.current?.scrollTop ?? 0) <= 0)) {
        drag.dragging = true;
      } else {
        return;
      }
    }
    const offset = Math.max(0, dy);
    drag.offset = offset;
    if (contentRef.current) {
      contentRef.current.style.transition = "none";
      contentRef.current.style.transform = `translate3d(0, ${offset}px, 0)`;
    }
  };

  const finishDrag = (cancelled) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag?.dragging) return;
    const velocity = drag.offset / Math.max(1, Date.now() - drag.time);
    const shouldDismiss = !cancelled && (drag.offset >= DISMISS_DISTANCE_PX || (drag.offset >= 40 && velocity >= DISMISS_VELOCITY));
    if (shouldDismiss) {
      clearInlineTransform();
      hapticTap();
      onOpenChange(false);
      return;
    }
    if (contentRef.current) {
      contentRef.current.style.transition = "transform 200ms var(--ease-sheet, ease-out)";
      contentRef.current.style.transform = "translate3d(0, 0, 0)";
      snapTimerRef.current = window.setTimeout(() => {
        snapTimerRef.current = null;
        clearInlineTransform();
      }, 220);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={contentRef}
        variant="bottom"
        className={className}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={() => finishDrag(false)}
        onTouchCancel={() => finishDrag(true)}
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
