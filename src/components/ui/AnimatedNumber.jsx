import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";

const DURATION = 520;
const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Counts from the figure on screen to the new one instead of replacing it at
 * once (a saved copy followed by fresh data). The first value is shown as is.
 * Only this small component re-renders on each frame.
 */
const AnimatedNumber = ({ value, format }) => {
  const [display, setDisplay] = useState(value);
  const shown = useRef(value);
  const latestFormat = useRef(format);
  latestFormat.current = format;
  const lastRendered = useRef(format(value));

  useEffect(() => {
    if (value === shown.current) return undefined;
    const hidden = typeof document !== "undefined" && document.hidden;
    if (hidden || prefersReducedMotion() || !Number.isFinite(value) || !Number.isFinite(shown.current)) {
      shown.current = value;
      lastRendered.current = latestFormat.current(value);
      setDisplay(value);
      return undefined;
    }
    const from = shown.current;
    const start = performance.now();
    let frame = 0;
    const step = () => {
      const progress = Math.min(1, Math.max(0, (performance.now() - start) / DURATION));
      const next = progress === 1 ? value : from + (value - from) * (1 - (1 - progress) ** 3);
      shown.current = next;
      const formatted = latestFormat.current(next);
      if (progress === 1 || formatted !== lastRendered.current) {
        lastRendered.current = formatted;
        setDisplay(next);
      }
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  const formatted = format(display);
  lastRendered.current = formatted;
  return formatted;
};

AnimatedNumber.propTypes = {
  value: PropTypes.number.isRequired,
  format: PropTypes.func.isRequired,
};

export default AnimatedNumber;
