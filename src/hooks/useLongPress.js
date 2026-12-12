import { useCallback, useEffect, useRef } from "react";

const HOLD_MS = 450;
const MOVE_TOLERANCE_PX = 10;

/**
 * Tap and long press on the same button: `onClick` for a tap, `onLongPress`
 * after holding still (or on a right click). The click that follows a long
 * press is swallowed, so holding never also triggers the tap.
 */
export const useLongPress = ({ onClick, onLongPress, disabled = false }) => {
  const timerRef = useRef(null);
  const startRef = useRef(null);
  const firedRef = useRef(false);

  const clear = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    startRef.current = null;
  }, []);

  useEffect(() => clear, [clear]);

  const fire = useCallback((event) => {
    clear();
    firedRef.current = true;
    onLongPress?.(event);
  }, [clear, onLongPress]);

  if (!onLongPress || disabled) return { onClick };

  return {
    onPointerDown: (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      firedRef.current = false;
      startRef.current = { x: event.clientX, y: event.clientY };
      timerRef.current = window.setTimeout(() => fire(event), HOLD_MS);
    },
    onPointerMove: (event) => {
      const start = startRef.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_TOLERANCE_PX) clear();
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (event) => {
      event.preventDefault();
      if (!firedRef.current) fire(event);
    },
    onClick: (event) => {
      if (firedRef.current) {
        firedRef.current = false;
        event.preventDefault();
        return;
      }
      onClick?.(event);
    },
  };
};
